import { Router } from "express";
import multer from "multer";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { KNOWLEDGE_TAG, findRecipesForIno } from "../services/inoRecipeContext.js";
import {
  getUserTier,
  checkWeeklyLimit,
  checkDailyLimit,
  trackUsage,
} from "../utils/subscriptionLimits.js";

const router = Router();
router.use(authMiddleware);

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

// Strips emoji/pictographs so TTS doesn't read them aloud (e.g. "check mark
// heavy" or literally spelling out unicode names for some voices/engines).
const EMOJI_REGEX = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FEFF}]/gu;
function stripEmojiForSpeech(text) {
  return text.replace(EMOJI_REGEX, "").replace(/\s{2,}/g, " ").trim();
}

// Ino runs on its own agent in Mistral AI Studio (chat + step tips). Falls
// back to the older shared MISTRAL_AGENT_ID if MISTRAL_INO_AGENT_ID isn't set.
const INO_AGENT_ID = process.env.MISTRAL_INO_AGENT_ID || process.env.MISTRAL_AGENT_ID;

async function callMistral(messages) {
  const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      agent_id: INO_AGENT_ID,
      messages,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Mistral error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

// Saved chats: one thread per user per recipe ("general" when Ino is opened
// without a recipe) — see migrations/0001_ino_chat_messages.sql.
function chatThreadKey(recipeName) {
  const name = String(recipeName || "").trim().toLowerCase();
  return name ? name.slice(0, 200) : "general";
}

const asList = (value) => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);

// What Ino should know about the user from their profile: name, allergies,
// diet and dislikes.
async function getUserProfileContext(userId) {
  const { rows } = await query(
    `SELECT first_name, display_name, username, allergen_profile, dietary_restrictions,
            disliked_foods, food_preferences
     FROM users WHERE user_id = $1`,
    [userId],
  );
  const user = rows[0];
  if (!user) return "";

  const name = user.first_name?.trim() || user.display_name?.trim().split(" ")[0] || user.username || "";
  const allergens = asList(user.allergen_profile);
  const diet = asList(user.dietary_restrictions);
  const dislikes = asList(user.disliked_foods).length > 0 ? asList(user.disliked_foods) : asList(user.food_preferences);

  const facts = [];
  if (name) facts.push(`You are talking to ${name} (that is the user's name; yours is Ino).`);
  if (allergens.length > 0) {
    facts.push(`They are ALLERGIC to: ${allergens.join(", ")}. Never suggest these, and warn them if an ingredient or step contains one.`);
  }
  if (diet.length > 0) facts.push(`Their diet: ${diet.join(", ")}. Keep suggestions within it.`);
  if (dislikes.length > 0) facts.push(`They don't like: ${dislikes.join(", ")}. Avoid suggesting these.`);
  return facts.length > 0 ? `\nAbout the user: ${facts.join(" ")}` : "";
}

// Ino gave a wrong soft-boiled egg time in testing — cooking facts must come
// from the recipe when possible and never be made up.
const ACCURACY_RULE =
  "For cooking times, temperatures and amounts, follow the recipe's steps when they cover it. Otherwise give the usual range and say it can vary (by size, heat or stove). If you're not sure, say so — never make up exact numbers.";

// GET /ino/history?recipe=<recipe name> — this user's saved chat for the
// recipe (latest 40 messages, oldest first), so the app can continue it.
router.get("/history", async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT role, text FROM (
         SELECT id, role, text FROM ino_chat_messages
         WHERE user_id = $1 AND recipe_key = $2
         ORDER BY id DESC LIMIT 40
       ) recent ORDER BY id ASC`,
      [req.user.user_id, chatThreadKey(req.query.recipe)],
    );
    return res.json({ messages: rows });
  } catch (err) {
    console.error("GET /ino/history error:", err);
    return res.status(500).json({ error: "Failed to load your chat with Ino." });
  }
});

// POST /ino/chat — Ino cooking assistant chat
router.post("/chat", async (req, res) => {
  try {
    const { message, history = [], context = {} } = req.body;
    if (!message?.trim()) {
      return res.status(400).json({ error: "message is required" });
    }

    // Subscription limits: Freemium 5 prompts a day (typed or spoken),
    // Basic 100 a week, Pro unlimited.
    const tier = await getUserTier(req.user.user_id);
    const dailyCheck = await checkDailyLimit(
      req.user.user_id,
      tier,
      "cooking_assistant",
      "cooking_assistant_per_day",
    );
    if (!dailyCheck.allowed) {
      return res.status(403).json({
        error: `You've used today's ${dailyCheck.cap} Ino prompts. They reset at midnight. Upgrade for more.`,
        limit_reached: true,
        limit: dailyCheck.cap,
        used: dailyCheck.used,
        feature: "cooking_assistant_per_day",
      });
    }
    const limitCheck = await checkWeeklyLimit(
      req.user.user_id,
      tier,
      "cooking_assistant",
      "cooking_assistant_per_week",
    );
    if (!limitCheck.allowed) {
      return res.status(403).json({
        error: `Weekly cooking assistant limit reached (${limitCheck.cap}/week). Upgrade for more.`,
        limit_reached: true,
        limit: limitCheck.cap,
        used: limitCheck.used,
        feature: "cooking_assistant",
      });
    }

    // Ino answers in whatever language the user is using right now.
    const languageInstruction = "Reply in the same language as the user's latest message: English → reply in English; Tagalog/Filipino → reply in natural, everyday Filipino; Taglish (mixed) → reply in Taglish, mixing the way they do. If the latest message is too short to tell (e.g. \"ok\", \"yes\"), use the language of their earlier messages. Keep ingredient and dish names as Filipinos normally say them (toyo, suka, sinigang). Keep it casual and short.";

    // Build system context from recipe state
    const { recipeName, currentStep, totalSteps, stepText, ingredients, haveIngredients, needIngredients, servings } = context;

    const haveList = Array.isArray(haveIngredients) && haveIngredients.length > 0
      ? haveIngredients.join(", ")
      : null;
    const needList = Array.isArray(needIngredients) && needIngredients.length > 0
      ? needIngredients.join(", ")
      : null;
    const ingredientContext = (haveList || needList)
      ? `\nIngredients the user HAS in their pantry: ${haveList || "none"}.\nIngredients the user is MISSING: ${needList || "none"}.`
      : ingredients ? `\nIngredients: ${ingredients}.` : "";

    const profileContext = await getUserProfileContext(req.user.user_id).catch((err) => {
      console.error("Ino profile context failed:", err.message);
      return "";
    });

    // RAG: questions about what to cook (or a dish) are answered from HAIN's
    // recipe library. While cooking a recipe, only when they ask for OTHER
    // dishes — "how long do I simmer this?" stays about the current recipe.
    const asksForOtherDishes = /\b(else|other|another|instead|iba|ibang|suggest|recommend|ulam)\b/i.test(message);
    const library = !recipeName || asksForOtherDishes
      ? await findRecipesForIno({ userId: req.user.user_id, message: message.trim() }).catch((err) => {
          console.error("Ino recipe retrieval failed:", err.message);
          return null;
        })
      : null;
    const libraryContext = library?.contextText ?? "";

    const systemContext = recipeName
      ? `You are Ino, a fun and friendly Filipino cooking assistant in the Hain app. The user is cooking "${recipeName}" (${servings ?? 4} servings), currently on Step ${(currentStep ?? 0) + 1} of ${totalSteps ?? "?"}.${ingredientContext}
Current step: "${stepText ?? ""}".${profileContext}${libraryContext}

RULES — follow strictly:
- Keep every reply to 1-3 sentences MAX. Never more.
- Be casual and warm like a friend in the kitchen, not a formal assistant.
- If the user says hi, greets you, or asks how you are — just reply naturally and briefly. Do NOT recap the recipe step unprompted.
- Only talk about the recipe/step when the user asks a cooking question.
- If the user asks what ingredients they have or are missing, use the lists above — do NOT guess.
- NEVER return JSON, code blocks, or any structured data. Plain conversational sentences ONLY.
- Never use bullet points, dashes, markdown, backticks, or formatting of any kind.
- ${ACCURACY_RULE}
- ${languageInstruction}`
      : `You are Ino, a fun and friendly Filipino cooking assistant in the Hain app.${profileContext}${libraryContext}
RULES: 1-3 sentences MAX per reply. Casual and warm like a friend. No bullet points or lists. ${ACCURACY_RULE} ${languageInstruction}`;

    // Build message list — the last 20 chat turns (typed and spoken) are
    // Ino's memory of this session.
    const pastTurns = (Array.isArray(history) ? history : [])
      .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.text === "string" && m.text.trim())
      .slice(-20)
      .map((m) => ({ role: m.role, content: m.text }));
    // Instructions go in a system message — sent as a user message, the model
    // could take "You are Ino" as something the user said about themselves.
    const mistralMessages = [
      { role: "system", content: systemContext },
      ...pastTurns,
      { role: "user", content: message.trim() },
    ];

    let reply = await callMistral(mistralMessages);

    // Strip any JSON/code blocks the agent might return
    reply = reply
      .replace(/```[\s\S]*?```/g, "")
      .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
      .trim();

    // Answered from Ino's own knowledge (HAIN had nothing that fit): drop
    // the tag and the HAIN recipe cards, and tell the app.
    const fromKnowledge = reply.includes(KNOWLEDGE_TAG);
    reply = reply.split(KNOWLEDGE_TAG).join("").trim();

    // If reply is empty after stripping, give a fallback
    if (!reply) reply = "Sure! Ask me anything about the recipe and I'll help you out.";

    await trackUsage(req.user.user_id, "cooking_assistant").catch(() => {});

    // Save this exchange so the chat continues when the recipe is reopened.
    await query(
      `INSERT INTO ino_chat_messages (user_id, recipe_key, role, text)
       VALUES ($1, $2, 'user', $3), ($1, $2, 'assistant', $4)`,
      [req.user.user_id, chatThreadKey(recipeName), message.trim(), reply],
    ).catch((err) => console.error("Saving Ino chat failed:", err.message));

    // recipes: the HAIN dishes Ino was given (shown as cards in the app).
    return res.json({ reply, recipes: fromKnowledge ? [] : library?.recipes ?? [], fromKnowledge });
  } catch (err) {
    console.error("POST /ino/chat error:", err);
    return res.status(500).json({ error: "Failed to get response from Ino." });
  }
});

// POST /ino/tip — Get a cooking tip for a specific recipe step
router.post("/tip", async (req, res) => {
  try {
    const { recipeName, stepText, ingredients = [] } = req.body;
    if (!recipeName || !stepText) {
      return res.status(400).json({ error: "recipeName and stepText are required" });
    }

    const prompt = `Recipe: "${recipeName}". Available ingredients: ${ingredients.join(", ") || "standard pantry items"}.

Cooking step from the recipe: "${stepText}"

Take this cooking step and rewrite it as a more detailed, practical, and helpful version. Expand on the original by adding sensory cues (what to look, smell, hear, or feel for), specific technique tips that make it easier, Filipino cooking context or ingredient-specific advice, and a common mistake to avoid. Write 3-4 natural sentences of plain text. Do not use bullet points, headers, or markdown. Do not repeat the original instruction word-for-word — add real value and detail. Be warm and encouraging.`;

    const tip = await callMistral([{ role: "user", content: prompt }]);

    return res.json({ tip: tip || "" });
  } catch (err) {
    console.error("POST /ino/tip error:", err);
    return res.status(500).json({ tip: "" });
  }
});

// POST /ino/speak — Humanized TTS via ElevenLabs
router.post("/speak", async (req, res) => {
  try {
    const { text: rawText } = req.body;
    if (!rawText?.trim()) {
      return res.status(400).json({ error: "text is required" });
    }
    const text = stripEmojiForSpeech(rawText);
    if (!text) {
      return res.status(400).json({ error: "text is required" });
    }

    const voiceId = process.env.ELEVENLABS_VOICE_ID || "EXAVITQu4vr4xnSDxMaL";
    console.log(`[TTS] ElevenLabs voice=${voiceId} text="${text.slice(0, 40)}..."`);

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": process.env.ELEVENLABS_API_KEY,
        },
        body: JSON.stringify({
          text: text.trim(),
          model_id: "eleven_turbo_v2_5",
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.80,
            style: 0.3,
            use_speaker_boost: true,
          },
        }),
      }
    );

    if (!response.ok) {
      const err = await response.text();
      console.error(`[TTS] ElevenLabs error ${response.status}:`, err);
      throw new Error(`ElevenLabs error ${response.status}: ${err}`);
    }

    const audioBuffer = await response.arrayBuffer();
    const base64 = Buffer.from(audioBuffer).toString("base64");
    console.log(`[TTS] ElevenLabs success, audio size: ${audioBuffer.byteLength} bytes`);
    return res.json({ audio: base64 });
  } catch (err) {
    console.error("POST /ino/speak error:", err);
    return res.status(500).json({ error: "TTS failed" });
  }
});

// POST /ino/transcribe — Voice to text via ElevenLabs Scribe v2 (base64 JSON body)
router.post("/transcribe", async (req, res) => {
  try {
    const { audio, mimeType = "audio/m4a" } = req.body;
    if (!audio) {
      return res.status(400).json({ error: "No audio provided" });
    }

    console.log(`[STT] Received base64 audio, length: ${audio.length}`);

    const buffer = Buffer.from(audio, "base64");
    const ext = mimeType.includes("3gpp") ? "3gp" : mimeType.includes("webm") ? "webm" : "m4a";
    console.log(`[STT] Buffer size: ${buffer.byteLength} bytes, mimeType: ${mimeType}`);

    const blob = new Blob([buffer], { type: mimeType });
    const formData = new FormData();
    formData.append("file", blob, `recording.${ext}`);
    formData.append("model_id", "scribe_v2");
    formData.append("tag_audio_events", "false");

    const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY },
      body: formData,
    });

    const data = await response.json();
    console.log("[STT] Scribe full response:", JSON.stringify(data).slice(0, 500));

    if (!response.ok) {
      console.error("[STT] ElevenLabs Scribe error:", data);
      return res.status(500).json({ error: data?.detail || "Scribe STT failed" });
    }

    console.log("[STT] Transcription:", data.text);
    return res.json({ text: data.text || "" });
  } catch (err) {
    console.error("[STT] transcribe error:", err?.message);
    return res.status(500).json({ error: err?.message || "Transcription failed" });
  }
});

export default router;
