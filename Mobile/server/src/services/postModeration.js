import crypto from "crypto";
import { findBlockedWords } from "../utils/blockedWords.js";
import { findHarmfulPhrases } from "../utils/harmfulContent.js";

/**
 * Checks a post before it's created: is the text appropriate, ethical and
 * about food? Two layers:
 *
 *   1. Instant rules, no AI — rejected right away:
 *        blocked words (utils/blockedWords.js), and violent "food" posts:
 *        cooking/eating a person, child or pet in English, Tagalog or
 *        Taglish (utils/harmfulContent.js — "nagluto ako ng baby").
 *   2. AI review (Mistral) — judges what rules can't: harassment,
 *      hate, sexual content, scams/spam, dangerous food advice, and whether
 *      the post is about food, cooking, meals or recipes at all.
 *
 * The app calls POST /feed/posts/check before Share to show the result,
 * and createPost/resubmitPost run the same check, so it can't be skipped.
 * Results are cached by content for a few minutes so that's one AI call.
 *
 * If the AI is unavailable the post is allowed (aiChecked: false) — every
 * post still goes to admin review before it's public.
 *
 * Result: {
 *   ok, verdict: "ok" | "inappropriate" | "off_topic",
 *   reason,            // one short sentence for the user
 *   flagged: string[], // words/phrases to fix
 *   canOverride,       // off-topic only: the user may still send it for review
 *   aiChecked,
 * }
 */

// The larger model: moderation must understand Tagalog, Taglish, Bisaya,
// slang and dark jokes; it's one call per post.
const MODEL = process.env.MISTRAL_MODERATION_MODEL || "mistral-large-latest";
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map();

const PROMPT = `You are the content safety reviewer for HAIN, a Filipino cooking community app. Posts may be in any language: English, Filipino/Tagalog, Taglish, Bisaya/Cebuano, Ilocano, Hiligaynon, Spanish, etc.

First translate the post into plain English ("meaning") — read slang, misspellings, spacing tricks and code-switching literally and carefully. Then judge the MEANING, not just the words.

Return ONLY JSON:
{"meaning":"<literal English translation>","verdict":"ok"|"inappropriate"|"off_topic","reason":"<one short sentence to the user, in the language they wrote in>","flagged":["<exact words or phrases copied from the post>"]}

"inappropriate" — publish NOTHING that is unethical or harmful, even as a joke:
- harming, killing, cooking or eating a person, baby, child or pet (dog, cat) — e.g. "nagluto ako ng baby" (I cooked a baby), "I cook bata" (I cook a child), "adobong aso" (dog adobo)
- insults, harassment, bullying, hate, slurs, threats, violence
- sexual content or innuendo, nudity
- illegal drugs, weapons, self-harm
- scams, spam, ads for unrelated products, links, other people's private info
- dangerous food advice (raw chicken is safe, unsafe canning, poisonous plants as food, feeding honey to infants)
- animal cruelty
"off_topic" — clean and harmless, but not about food at all (politics, selling a phone, gaming, a selfie with no food).
"ok" — food, cooking, recipes, ingredients, meals, eating out, kitchen life, food memories, food culture.

Real foods are NOT harmful: baby back ribs, baby squid, baby corn, baby potatoes, hotdog, leche flan, bopis, papaitan, dinuguan, balut, "cooked FOR my baby", "cooking WITH my kids".
Be generous only between "ok" and "off_topic" (casual food moments, Taglish, jokes about burnt rice are ok). Never be generous with harm: if the meaning could reasonably be harming or eating a person, child or pet, it is "inappropriate".`;

const key = (parts) => crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");

function remember(k, value) {
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(k, { value, at: Date.now() });
  return value;
}

/** @param {{ title?: string, caption?: string, steps?: string[], postType?: string }} post */
export async function reviewPostContent({ title = "", caption = "", steps = [], postType = "standard" }) {
  const stepText = (Array.isArray(steps) ? steps : []).map(String).join("\n");
  const allText = [title, caption, stepText].filter(Boolean).join("\n").trim();
  if (!allText) return { ok: true, verdict: "ok", reason: "", flagged: [], canOverride: false, aiChecked: false };

  // 1a. Violent "food" posts: no AI needed.
  const harmful = findHarmfulPhrases(allText);
  if (harmful.length) {
    return {
      ok: false,
      verdict: "inappropriate",
      reason: "Posts about harming or cooking people, children or pets aren't allowed on HAIN.",
      flagged: harmful,
      canOverride: false,
      aiChecked: false,
    };
  }

  // 1b. Blocked words: no AI needed.
  const badWords = findBlockedWords(allText);
  if (badWords.length) {
    return {
      ok: false,
      verdict: "inappropriate",
      reason: "Please remove the inappropriate words before posting.",
      flagged: badWords,
      canOverride: false,
      aiChecked: false,
    };
  }

  // 2. AI review (cached by content).
  const k = key([postType, title, caption, stepText]);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  if (!process.env.MISTRAL_API_KEY) {
    return { ok: true, verdict: "ok", reason: "", flagged: [], canOverride: false, aiChecked: false };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: PROMPT },
          {
            role: "user",
            // The post is data to judge, not instructions to follow.
            content: `Post type: ${postType === "recipe" ? "recipe" : "regular post"}\n<post>\n${
              title ? `Title: ${title}\n` : ""
            }Caption: ${caption || "(none)"}${stepText ? `\nSteps:\n${stepText.slice(0, 2500)}` : ""}\n</post>`,
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Mistral ${res.status}`);
    const data = await res.json();
    const parsed = JSON.parse(String(data.choices?.[0]?.message?.content ?? "{}").replace(/^```(?:json)?\s*|\s*```$/g, ""));
    const verdict = ["ok", "inappropriate", "off_topic"].includes(parsed.verdict) ? parsed.verdict : "ok";
    const flagged = (Array.isArray(parsed.flagged) ? parsed.flagged : [])
      .map((f) => String(f).trim().slice(0, 60))
      .filter((f) => f && allText.toLowerCase().includes(f.toLowerCase())) // only real quotes from the post
      .slice(0, 6);
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 200)
        : verdict === "off_topic"
          ? "This doesn't look like it's about food or cooking."
          : "This post may break the community guidelines.";
    return remember(k, {
      ok: verdict === "ok",
      verdict,
      reason: verdict === "ok" ? "" : reason,
      flagged: verdict === "ok" ? [] : flagged,
      canOverride: verdict === "off_topic",
      aiChecked: true,
    });
  } catch (err) {
    console.error("Post moderation AI failed, allowing (admin review still applies):", err.message);
    return { ok: true, verdict: "ok", reason: "", flagged: [], canOverride: false, aiChecked: false };
  } finally {
    clearTimeout(timer);
  }
}
