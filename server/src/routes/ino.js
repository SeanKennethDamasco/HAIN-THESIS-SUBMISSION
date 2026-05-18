import { Router } from "express";
import multer from "multer";
import { authMiddleware } from "../middleware/auth.js";
import {
  getUserTier,
  checkWeeklyLimit,
  trackUsage,
} from "../utils/subscriptionLimits.js";

const router = Router();
router.use(authMiddleware);

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

async function callMistral(messages) {
  const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      agent_id: process.env.MISTRAL_AGENT_ID,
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

// POST /ino/chat — Ino cooking assistant chat
router.post("/chat", async (req, res) => {
  try {
    const { message, history = [], context = {} } = req.body;
    if (!message?.trim()) {
      return res.status(400).json({ error: "message is required" });
    }

    // Subscription limit check
    const tier = await getUserTier(req.user.user_id);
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

    // Detect language from user message (simple heuristic)
    const tagalogWords = ["ano", "paano", "bakit", "saan", "kanino", "kailan", "magkano", "pwede", "pede", "kailangan", "mayroon", "meron", "hindi", "oo", "yung", "yun", "yan", "ito", "ako", "ikaw", "siya", "kami", "tayo", "sila", "namin", "nila", "niya", "po", "ho", "nga", "ba", "na", "lang", "naman", "talaga", "dito", "diyan", "doon", "baka", "siguro", "pala", "kasi", "dahil", "pero", "at", "ng", "sa", "mga", "musta", "kamusta", "kumusta", "sige", "ayos", "grabe", "nandito", "gawa", "luto"];
    const msgLower = message.toLowerCase();
    const tagalogCount = tagalogWords.filter(w => msgLower.split(/\s+/).includes(w)).length;
    const isTagalog = tagalogCount >= 1;

    const languageInstruction = isTagalog
      ? "Reply in Taglish (natural mix of Tagalog and English). Keep it casual and short."
      : "Reply in English. Keep it casual and short.";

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

    const systemContext = recipeName
      ? `You are Ino, a fun and friendly Filipino cooking assistant in the Hain app. The user is cooking "${recipeName}" (${servings ?? 4} servings), currently on Step ${(currentStep ?? 0) + 1} of ${totalSteps ?? "?"}.${ingredientContext}
Current step: "${stepText ?? ""}".

RULES — follow strictly:
- Keep every reply to 1-3 sentences MAX. Never more.
- Be casual and warm like a friend in the kitchen, not a formal assistant.
- If the user says hi, greets you, or asks how you are — just reply naturally and briefly. Do NOT recap the recipe step unprompted.
- Only talk about the recipe/step when the user asks a cooking question.
- If the user asks what ingredients they have or are missing, use the lists above — do NOT guess.
- NEVER return JSON, code blocks, or any structured data. Plain conversational sentences ONLY.
- Never use bullet points, dashes, markdown, backticks, or formatting of any kind.
- ${languageInstruction}`
      : `You are Ino, a fun and friendly Filipino cooking assistant in the Hain app. RULES: 1-3 sentences MAX per reply. Casual and warm like a friend. No bullet points or lists. ${languageInstruction}`;

    // Build message list
    const mistralMessages = [
      { role: "user", content: systemContext },
      ...history.slice(-10).map((m) => ({ role: m.role, content: m.text })),
      { role: "user", content: message.trim() },
    ];

    let reply = await callMistral(mistralMessages);

    // Strip any JSON/code blocks the agent might return
    reply = reply
      .replace(/```[\s\S]*?```/g, "")
      .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
      .trim();

    // If reply is empty after stripping, give a fallback
    if (!reply) reply = "Sure! Ask me anything about the recipe and I'll help you out.";

    await trackUsage(req.user.user_id, "cooking_assistant").catch(() => {});

    return res.json({ reply });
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
    const { text } = req.body;
    if (!text?.trim()) {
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

// POST /ino/transcribe — Voice to text via Groq Whisper (base64 JSON body)
router.post("/transcribe", async (req, res) => {
  try {
    const { audio, mimeType = "audio/m4a" } = req.body;
    if (!audio) {
      return res.status(400).json({ error: "No audio provided" });
    }

    console.log(`[STT] Received base64 audio, length: ${audio.length}`);

    const buffer = Buffer.from(audio, "base64");
    console.log(`[STT] Buffer size: ${buffer.byteLength} bytes, mimeType: ${mimeType}`);

    const blob = new Blob([buffer], { type: mimeType });
    const formData = new FormData();
    formData.append("file", blob, "recording.m4a");
    formData.append("model", "whisper-large-v3-turbo");
    formData.append("response_format", "json");
    formData.append("language", "en");
    formData.append("prompt", "Filipino cooking recipe. User speaks English and Tagalog. Example: hello, ingredients, lutuin, kailangan, ano yan, paano, recipe step.");

    const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("[STT] Groq error:", data);
      return res.status(500).json({ error: data?.error?.message || "Groq STT failed" });
    }

    console.log("[STT] Transcription:", data.text);
    return res.json({ text: data.text || "" });
  } catch (err) {
    console.error("[STT] transcribe error:", err?.message);
    return res.status(500).json({ error: err?.message || "Transcription failed" });
  }
});

export default router;
