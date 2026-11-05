/**
 * The HAIN meal agent's dish selection, and saving each suggestion run to
 * ai_requests / ai_suggestions. Moved out of routes/meals.js unchanged.
 */
import { query } from "../../db.js";
import { formatInstructions, parseMinutes } from "../utils/recipeFormat.js";

// Meal selection runs on the HAIN meal-suggestion agent built in Mistral AI
// Studio — the agent's Instructions there define how it chooses dishes and
// the JSON it returns. MISTRAL_MEAL_AGENT_ID lets meal suggestions use their
// own agent; otherwise the existing MISTRAL_AGENT_ID is used.
const MEAL_AGENT_ID = process.env.MISTRAL_MEAL_AGENT_ID || process.env.MISTRAL_AGENT_ID;

/**
 * Sends the pantry + ranked candidate recipes to the HAIN meal agent and
 * returns its picks as [{ recipe_id, description }] in the agent's order, or
 * null if the call fails or returns nothing usable — the caller then uses
 * the code ranking, so suggestions never depend on the AI.
 */
export async function selectSuggestionsWithAi({ candidates, pantryNames, mealType, interests = [] }) {
  if (!process.env.MISTRAL_API_KEY || !MEAL_AGENT_ID || candidates.length === 0) return null;

  const context = {
    pantry: pantryNames,
    meal_type: mealType || null,
    // The user's Interests — prefer candidates whose `fits_interests` is set.
    user_interests: interests,
    candidates: candidates.map((s) => ({
      recipe_id: s.recipe_id,
      name: s.name,
      cuisine: s.cuisine,
      region: s.region,
      meal_type: s.meal_type,
      cooking_time: s.cooking_time,
      matched_ingredients: s.matched_ingredients,
      missing_ingredients: s.missing_ingredients.slice(0, 8),
      match_count: s.match_count,
      fits_interests: s.interest_matches || [],
      // How close the dish is to the pantry in the Pinecone vector search (0-100).
      vector_similarity: s.similarity_score,
    })),
  };

  const controller = new AbortController();
  // A bigger model choosing from up to 60 candidates can take a while.
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
      },
      body: JSON.stringify({
        agent_id: MEAL_AGENT_ID,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content:
              `Choose meals for this user. Pantry, meal type and context recipes (JSON):\n` +
              JSON.stringify(context),
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error("Meal agent error:", res.status, await res.text().catch(() => ""));
      return null;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;

    // Expected: {"dishes":[...]}. A bare array is accepted too, in case the
    // agent's instructions still describe the older array format.
    const parsed = JSON.parse(String(content).replace(/^```(?:json)?\s*|\s*```$/g, ""));
    const dishes = Array.isArray(parsed) ? parsed : parsed?.dishes;
    if (!Array.isArray(dishes)) return null;

    // Keep only real candidates (matched by recipe_id, or by exact name for
    // the older format), each once, with a usable description.
    const byId = new Map(candidates.map((s) => [String(s.recipe_id), s]));
    const byName = new Map(candidates.map((s) => [s.name.trim().toLowerCase(), s]));
    const seen = new Set();
    const picks = [];
    for (const item of dishes) {
      if (!item || typeof item !== "object") continue;
      const candidate =
        byId.get(String(item.recipe_id)) ||
        byName.get(String(item.name || "").trim().toLowerCase());
      if (!candidate || seen.has(candidate.recipe_id)) continue;
      const description = typeof item.description === "string" ? item.description.trim() : "";
      seen.add(candidate.recipe_id);
      picks.push({
        recipe_id: candidate.recipe_id,
        description: description && description.length < 400 ? description : null,
      });
    }

    return picks.length > 0 ? picks : null;
  } catch (err) {
    console.error("AI meal selection failed, using ranked fallback:", err.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function persistMealSuggestions({
  userId,
  requestPayload,
  aiPrompt,
  suggestions,
  responseTimeMs,
}) {
  const requestResult = await query(
    `INSERT INTO ai_requests (
       user_id,
       request_type,
       request_payload,
       ai_prompt,
       ai_response,
       model_version,
       response_time_ms,
       is_successful
     )
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, true)
     RETURNING request_id`,
    [
      userId,
      "meal_suggestion",
      JSON.stringify(requestPayload),
      aiPrompt,
      JSON.stringify({ suggestions }),
      "mistral-embed+pinecone-rag",
      responseTimeMs,
    ],
  );

  const requestId = requestResult.rows[0]?.request_id;
  if (!requestId || suggestions.length === 0) return { requestId, suggestionIds: [] };

  const insertResults = await Promise.all(
    suggestions.map((suggestion, index) =>
      query(
        `INSERT INTO ai_suggestions (
           request_id,
           user_id,
           recipe_title,
           recipe_description,
           ingredients_list,
           missing_ingredients,
           available_ingredients,
           cooking_instructions,
           cook_time_minutes,
           servings,
           cuisine_type,
           confidence_score,
           display_order
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13)
         RETURNING suggestion_id`,
        [
          requestId,
          userId,
          suggestion.name,
          suggestion.description || null,
          JSON.stringify(suggestion.ingredients || []),
          JSON.stringify(suggestion.missing_ingredients || []),
          JSON.stringify(suggestion.matched_ingredients || []),
          formatInstructions(suggestion.instructions, suggestion.description),
          parseMinutes(suggestion.cooking_time),
          suggestion.servings || 1,
          suggestion.region || "Filipino",
          typeof suggestion.similarity_score === "number"
            ? suggestion.similarity_score / 100
            : null,
          index + 1,
        ],
      ),
    ),
  );

  return {
    requestId,
    suggestionIds: insertResults.map((r) => r.rows[0]?.suggestion_id || null),
  };
}
