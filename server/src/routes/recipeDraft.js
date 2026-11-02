import { Router } from "express";
import { authMiddleware } from "../middleware/auth.js";
import { getUserTier, checkWeeklyLimit, trackUsage, hasTrackedMeta } from "../utils/subscriptionLimits.js";
import { containsBlockedWord } from "../utils/blockedWords.js";
import { RECIPE_OPTIONS } from "../utils/recipeOptions.js";
import { removeContradictedTags } from "../utils/dietTags.js";

/**
 * POST /recipe-draft — AI recipe writer for the Create Post → Recipe form.
 *
 * The user types or says their recipe the way they'd tell a friend
 * ("Boil ½ kilo pork belly with onion and tomato, add sampalok…"). The
 * HAIN recipe-writer agent (Mistral AI Studio, MISTRAL_RECIPE_AGENT_ID)
 * turns it into a structured recipe; this route checks every field against
 * what the form accepts and returns a draft. The app fills the form with it
 * for the user to review — nothing is posted automatically.
 */

const router = Router();
router.use(authMiddleware);

const recipeAgentId = () => process.env.MISTRAL_RECIPE_AGENT_ID;
const MIN_TEXT = 15;
const MAX_TEXT = 4000;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keeps only values that are in the allowed list (matched case-insensitively). */
function pickAllowed(values, allowed, max = allowed.length) {
  if (!Array.isArray(values)) return [];
  const byLower = new Map(allowed.map((a) => [a.toLowerCase(), a]));
  const out = [];
  for (const v of values) {
    const hit = byLower.get(String(v ?? "").trim().toLowerCase());
    if (hit && !out.includes(hit)) out.push(hit);
    if (out.length >= max) break;
  }
  return out;
}

function positiveInt(v, max) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

/** "0.5", "1 1/2", 2 → a clean amount string; anything else → "". */
function cleanAmount(v) {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? String(+v.toFixed(3)) : "";
  const text = str(v, 12);
  return /^\d+([./]\d+)?( \d+\/\d+)?$/.test(text) ? text : "";
}

/** Turns the agent's JSON into a safe draft for the form. */
function sanitizeDraft(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const unitByLower = new Map(RECIPE_OPTIONS.units.map((u) => [u.toLowerCase(), u]));

  const ingredients = (Array.isArray(o.ingredients) ? o.ingredients : [])
    .map((ing) => {
      const name = str(ing?.name, 60);
      if (!name || containsBlockedWord(name)) return null;
      return {
        name,
        amount: cleanAmount(ing?.amount),
        unit: unitByLower.get(str(ing?.unit, 12).toLowerCase()) ?? "",
        substitutions: (Array.isArray(ing?.substitutions) ? ing.substitutions : [])
          .map((s) => str(s, 60))
          .filter(Boolean)
          .slice(0, 2),
      };
    })
    .filter(Boolean)
    .slice(0, 40);

  const steps = (Array.isArray(o.steps) ? o.steps : [])
    .map((s) => str(s, 500))
    .filter((s) => s && !containsBlockedWord(s))
    .slice(0, 30);

  return {
    title: str(o.title, 80),
    caption: str(o.caption, 300),
    cuisine: pickAllowed([o.cuisine], RECIPE_OPTIONS.cuisines, 1)[0] ?? "",
    servings: positiveInt(o.servings, 50),
    cooking_time_minutes: positiveInt(o.cooking_time_minutes, 24 * 60),
    meal_types: pickAllowed(o.meal_types, RECIPE_OPTIONS.mealTypes, 3),
    courses: pickAllowed(o.courses, RECIPE_OPTIONS.courses, 2),
    food_categories: pickAllowed(o.food_categories, RECIPE_OPTIONS.foodCategories, 4),
    // Only "Contains …" warnings — the AI never claims a dish is allergen-free.
    allergens: pickAllowed(
      o.allergens,
      RECIPE_OPTIONS.allergens.filter((a) => a.startsWith("Contains")),
    ),
    dietary_tags: pickAllowed(o.dietary_tags, RECIPE_OPTIONS.dietaryTags, 4),
    ingredients,
    steps,
  };
}

/**
 * What to ask the agent for each step of the recipe journey. "full" is the
 * one-shot writer; the others fill just one part of the form.
 */
const SECTION_PROMPTS = {
  full: "Turn this into a structured recipe.",
  general:
    "The user is describing their dish: its name, a short story about it, and maybe the cuisine. Fill ONLY title, caption and cuisine. Leave every other field empty. " +
    "Write the caption AS the user, in first person, like a real post they wrote themselves (\"I\", \"my\", \"ko\", \"namin\") — never describe them from the outside: no \"the user\", \"he\", \"she\", \"they\" or \"this person\". " +
    "Keep their tone, story and feelings, don't invent new details, and keep it to 1–2 short, warm sentences. " +
    "The title is just the dish name as they call it (e.g. \"Adobong Manok\", \"Japchae\").",
  ingredients:
    "The user is listing the ingredients they use. Fill ONLY ingredients (name, amount, unit, substitutions). Leave every other field empty.",
  steps:
    "The user is describing how they cook the dish. Fill ONLY steps: clear steps in order, one main action each, in simple words. Leave every other field empty.",
  // The user builds the method one step at a time: whatever they said is ONE step.
  step:
    "The user is describing ONE cooking step of their recipe. Rewrite what they said as exactly ONE clear step in simple words. Keep all their details (amounts, times, heat) and do not add anything they didn't say. Never split it into several steps and never add extra steps. Put it as the only item in steps. Leave every other field empty.",
  details:
    "Here is the user's complete recipe as JSON. Based ONLY on it, fill: servings (use the stated number, otherwise a realistic estimate for the amounts listed), cooking_time_minutes (use the stated time, otherwise a realistic estimate from the steps), meal_types, courses, food_categories, allergens (only \"Contains …\" values that clearly apply to the ingredients) and dietary_tags (only tags that are clearly true from the ingredients, for example \"High-Protein\" or \"Vegetarian\"; use [] if unsure). Leave title, caption, cuisine, ingredients and steps empty.",
};

/**
 * The language the user picked for what the AI writes (caption, steps).
 * They can talk in English, Tagalog or Taglish either way.
 */
const LANGUAGE_RULES = {
  en:
    "LANGUAGE: Write the caption and steps in natural, simple English, even if the user spoke Tagalog or Taglish (translate it). ",
  tl:
    "LANGUAGE: Write the caption and steps in natural, everyday Tagalog, the way Filipinos really talk at home, even if the user spoke English (translate it). Common English cooking words Filipinos use (e.g. \"minutes\", \"medium heat\", \"pan\") are fine. ",
};
const NAME_RULE =
  "Ingredient names stay as common names (English or the usual Filipino name, e.g. \"garlic\", \"kangkong\"). The title stays the dish name as the user calls it. ";

const MIN_TEXT_BY_SECTION = { full: 15, general: 3, ingredients: 3, steps: 10, step: 3 };

async function callRecipeAgent(text, section = "full", language = null) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 40000);
  try {
    const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        agent_id: recipeAgentId(),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content:
              (LANGUAGE_RULES[language] && section !== "details" ? LANGUAGE_RULES[language] + NAME_RULE : "") +
              SECTION_PROMPTS[section] +
              " Allowed values (JSON):\n" +
              JSON.stringify({
                units: RECIPE_OPTIONS.units,
                cuisines: RECIPE_OPTIONS.cuisines,
                meal_types: RECIPE_OPTIONS.mealTypes,
                courses: RECIPE_OPTIONS.courses,
                food_categories: RECIPE_OPTIONS.foodCategories,
                allergens: RECIPE_OPTIONS.allergens.filter((a) => a.startsWith("Contains")),
                dietary_tags: RECIPE_OPTIONS.dietaryTags,
              }) +
              (section === "details" ? "\n\nThe recipe:\n" : "\n\nThe user's recipe:\n") +
              text,
          },
        ],
      }),
    });
    if (!res.ok) {
      console.error("Recipe agent error:", res.status, await res.text().catch(() => ""));
      return null;
    }
    const data = await res.json();
    const content = String(data.choices?.[0]?.message?.content ?? "");
    return JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch (err) {
    console.error("Recipe agent failed:", err.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/** The recipe the user has built so far, as compact text for the "details" step. */
function recipeForDetails(recipe) {
  const r = recipe && typeof recipe === "object" ? recipe : {};
  return JSON.stringify({
    title: str(r.title, 80),
    story: str(r.caption, 300),
    cuisine: str(r.cuisine, 40),
    ingredients: (Array.isArray(r.ingredients) ? r.ingredients : [])
      .slice(0, 40)
      .map((i) => [str(i?.amount, 12), str(i?.unit, 12), str(i?.name, 60)].filter(Boolean).join(" ")),
    steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 30).map((s) => str(s, 500)),
  });
}

/**
 * POST /recipe-draft
 * Body: { section?: "full" | "general" | "ingredients" | "steps" | "step" | "details",
 *         text?: string,          // what the user said/typed (not for "details")
 *         recipe?: {...},         // "details": the recipe built so far
 *         sessionId?: string,     // one recipe being written = one use of the weekly allowance
 *         language?: "en" | "tl" } // what the AI writes in (caption, steps)
 */
router.post("/", async (req, res) => {
  try {
    const section = SECTION_PROMPTS[req.body?.section] ? req.body.section : "full";
    const sessionId = String(req.body?.sessionId ?? "").slice(0, 80) || null;

    let input;
    if (section === "details") {
      input = recipeForDetails(req.body?.recipe);
      const parsed = JSON.parse(input);
      if (!parsed.title && parsed.ingredients.length === 0) {
        return res.status(400).json({ error: "Add the dish and its ingredients first." });
      }
    } else {
      input = String(req.body?.text ?? "").trim();
      if (input.length < MIN_TEXT_BY_SECTION[section]) {
        return res.status(400).json({
          error:
            section === "full"
              ? "Tell us a bit more: the ingredients you use and how you cook it."
              : "Tell us a bit more.",
        });
      }
      if (input.length > MAX_TEXT) {
        return res.status(400).json({ error: `Please keep it under ${MAX_TEXT} characters.` });
      }
    }
    // Foul words: rejected here and never logged or sent to the AI.
    if (containsBlockedWord(input)) {
      return res.status(400).json({ error: "Please remove inappropriate language." });
    }
    if (!recipeAgentId() || !process.env.MISTRAL_API_KEY) {
      return res.status(503).json({ error: "The recipe writer isn't set up yet." });
    }

    const userId = req.user.user_id;
    // One recipe being written (sessionId) counts once, however many steps use AI.
    const alreadyCounted = sessionId
      ? await hasTrackedMeta(userId, "recipe_draft", sessionId).catch(() => false)
      : false;
    if (!alreadyCounted) {
      const tier = await getUserTier(userId);
      const limit = await checkWeeklyLimit(userId, tier, "recipe_draft", "recipe_drafts_per_week");
      if (!limit.allowed) {
        return res.status(403).json({
          error: `Weekly AI recipe writer limit reached (${limit.cap}/week). Upgrade for more.`,
          limit_reached: true,
          limit: limit.cap,
          used: limit.used,
          feature: "recipe_draft",
        });
      }
    }

    const language = LANGUAGE_RULES[req.body?.language] ? req.body.language : null;
    const raw = await callRecipeAgent(input, section, language);
    if (!raw) {
      return res.status(502).json({ error: "The recipe writer is busy right now. Please try again." });
    }

    const draft = sanitizeDraft(raw);
    // Diet tags must agree with the ingredients: the agent sometimes tags a
    // dish with eggs "Egg-Free" or one with cheese "Dairy-Free".
    const given = req.body?.recipe ?? {};
    draft.dietary_tags = removeContradictedTags(draft.dietary_tags, [
      given.title,
      draft.title,
      ...(Array.isArray(given.ingredients) ? given.ingredients : []).map((i) => i?.name),
      ...draft.ingredients.map((i) => i.name),
      ...draft.allergens,
    ].filter(Boolean));
    // One talk = one step, even if the agent split it anyway.
    if (section === "step" && draft.steps.length > 1) draft.steps = [draft.steps.join(" ").slice(0, 500)];
    const missing =
      (section === "full" && (draft.ingredients.length === 0 || draft.steps.length === 0)) ||
      (section === "general" && !draft.title) ||
      (section === "ingredients" && draft.ingredients.length === 0) ||
      ((section === "steps" || section === "step") && draft.steps.length === 0);
    if (missing) {
      const messages = {
        full: "We couldn't find a recipe in that. Mention the ingredients and the cooking steps.",
        general: "We couldn't find the dish name in that. Try saying what you're cooking.",
        ingredients: "We couldn't find any ingredients in that. Try listing what you use.",
        steps: "We couldn't find the cooking steps in that. Try describing how you cook it.",
        step: "We couldn't find a cooking step in that. Try saying what you do in this step.",
      };
      return res.status(422).json({ error: messages[section] });
    }

    if (!alreadyCounted) await trackUsage(userId, "recipe_draft", sessionId).catch(() => {});
    return res.json({ draft });
  } catch (err) {
    console.error("POST /recipe-draft error:", err);
    return res.status(500).json({ error: "Failed to create the recipe draft." });
  }
});

export default router;
