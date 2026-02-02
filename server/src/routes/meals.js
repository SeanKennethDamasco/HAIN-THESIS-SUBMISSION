import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

const router = Router();

router.use(authMiddleware);

// ─── Helpers ───

async function getEmbedding(text) {
  const res = await fetch("https://api.mistral.ai/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      model: "mistral-embed",
      input: [text],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Mistral embeddings error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.data[0].embedding;
}

async function searchRecipes(embedding, limit = 15) {
  const embeddingStr = `[${embedding.join(",")}]`;
  const result = await query(
    `SELECT
       recipe_id, title, cuisine, region, ingredients, instructions,
       cooking_time, servings, allergens, dietary_tags,
       difficulty, meal_type, substitution, recipe_json,
       1 - (embedding <=> $1::vector) AS similarity
     FROM recipes
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [embeddingStr, limit],
  );
  return result.rows;
}

async function callMistralAgent(message) {
  const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.MISTRAL_API_KEY}`,
    },
    body: JSON.stringify({
      agent_id: process.env.MISTRAL_AGENT_ID,
      messages: [
        {
          role: "user",
          content: message,
        },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Mistral Agent error ${res.status}: ${err}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || "";
}

// ─── Route ───ok this is route ok ok ok ahahahaha

// POST /meals/suggest — RAG-powered meal suggestions with Mistral Agent
router.post("/suggest", async (req, res) => {
  try {
    // 1. Fetch the user's pantry ingredients
    const pantryResult = await query(
      `SELECT i.name_en
       FROM user_pantry up
       JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.user_id = $1`,
      [req.user.user_id],
    );

    const ingredientNames = pantryResult.rows.map((r) => r.name_en);

    if (ingredientNames.length === 0) {
      return res.status(400).json({
        error: "Your pantry is empty. Add some ingredients first.",
      });
    }

    console.log("User pantry ingredients:", ingredientNames);

    // 2. Embed the user's pantry ingredients (improved query for better RAG)
    const pantryText = `Filipino recipe with these main ingredients: ${ingredientNames.join(" and ")}`;
    const pantryEmbedding = await getEmbedding(pantryText);

    // 3. Vector search for the closest recipes
    const matchedRecipes = await searchRecipes(pantryEmbedding, 15);

    // 4. Build context for the Mistral Agent
    const recipeContext = matchedRecipes
      .map((r, i) => {
        const ingNames = r.ingredients.map((ing) => ing.name).join(", ");
        const simPct = (r.similarity * 100).toFixed(1);
        return `${i + 1}. ${r.title} (${simPct}% match)\n   Ingredients: ${ingNames}\n   Difficulty: ${r.difficulty || "N/A"}\n   Region: ${r.region || "N/A"}\n   Cooking time: ${r.cooking_time || "N/A"}`;
      })
      .join("\n\n");

    // 5. Create strict prompt to prevent hallucination and maximize matches
    const agentMessage = `
IMPORTANT: The user has EXACTLY ${ingredientNames.length} ingredient(s) in their pantry:
${ingredientNames.map((ing, i) => `${i + 1}. ${ing}`).join("\n")}

Here are recipes from the database:

${recipeContext}

YOUR TASK:
1. Find recipes that use AS MANY of the user's ${ingredientNames.length} pantry ingredients as possible
2. PRIORITIZE recipes that match ${Math.min(ingredientNames.length, 3)} or more pantry ingredients
3. Sort your response by number of matched ingredients (MOST MATCHES FIRST)

STRICT RULES:
- "matched_ingredients" can ONLY contain items from this exact list: [${ingredientNames.join(", ")}]
- Do NOT invent or add ingredients the user doesn't have
- Check each recipe's ingredients against the pantry list carefully
- A match counts if the pantry item is used in the recipe (e.g., "Pork" matches "pork belly", "pork tenderloin")
-dont suggest a meal that the user dont have the ingredients

Return ONLY a JSON array sorted by match count (highest first):

[
  {
    "name": "recipe title",
    "description": "1-2 sentence description",
    "matched_ingredients": ["ONLY from: ${ingredientNames.join(", ")}"],
    "missing_ingredients": ["ingredients1","ingredients2","ingredients3","ingredients4"],
    "difficulty": "Easy/Medium/Hard",
    "cooking_time": "time",
    "region": "region"
  }
]

IMPORTANT: Return recipes with the MOST matches first. If user has 2 ingredients, try to find recipes using BOTH.
`;

    // 6. Call the Mistral Agent
    const agentResponse = await callMistralAgent(agentMessage);
    console.log("Agent raw response:", agentResponse);

    // 7. Parse the agent's response
    let suggestions = [];
    try {
      let jsonStr = agentResponse;
      const jsonMatch = agentResponse.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        jsonStr = jsonMatch[0];
      }
      suggestions = JSON.parse(jsonStr);

      // 8. VALIDATE & ENHANCE: Check matched ingredients against actual pantry
      const pantryLower = ingredientNames.map((n) => n.toLowerCase());

      suggestions = suggestions.map((s) => {
        // Filter matched_ingredients to only include actual pantry items
        const validMatched = (s.matched_ingredients || []).filter((ing) => {
          const ingLower = ing.toLowerCase();
          return pantryLower.some(
            (p) => p.includes(ingLower) || ingLower.includes(p),
          );
        });

        // Also check if any pantry items match missing_ingredients (AI might have missed them)
        const missingLower = (s.missing_ingredients || [])
          .map((m) => (typeof m === "string" ? m.toLowerCase() : m))
          .join(" ");

        const additionalMatches = ingredientNames
          .filter((pantryItem) => {
            const pLower = pantryItem.toLowerCase();
            // Check if this pantry item appears in missing ingredients (means AI missed it)
            if (missingLower.includes(pLower)) {
              return true;
            }
            return false;
          })
          .filter(
            (item) =>
              !validMatched
                .map((v) => v.toLowerCase())
                .includes(item.toLowerCase()),
          );

        const allMatched = [...validMatched, ...additionalMatches];

        return {
          ...s,
          matched_ingredients: allMatched,
          match_count: allMatched.length,
        };
      });

      // Sort by match count (most matches first)
      suggestions.sort((a, b) => (b.match_count || 0) - (a.match_count || 0));
    } catch (parseErr) {
      console.error("Failed to parse agent response:", parseErr);
      console.error("Raw response:", agentResponse);

      // Fallback: build suggestions directly from DB results
      suggestions = matchedRecipes.map((r) => {
        const recipeIngNames = r.ingredients.map((ing) =>
          ing.name.toLowerCase(),
        );
        const pantryLower = ingredientNames.map((n) => n.toLowerCase());

        const matched = ingredientNames.filter((p) =>
          recipeIngNames.some(
            (ri) =>
              ri.includes(p.toLowerCase()) || p.toLowerCase().includes(ri),
          ),
        );
        const missing = r.ingredients
          .map((ing) => ing.name)
          .filter(
            (ri) =>
              !pantryLower.some(
                (p) =>
                  ri.toLowerCase().includes(p) || p.includes(ri.toLowerCase()),
              ),
          );

        return {
          name: r.title,
          description: `A ${r.difficulty || "classic"} ${r.region || "Filipino"} dish (${r.cooking_time || "varies"}).`,
          matched_ingredients: matched,
          missing_ingredients: missing,
          difficulty: r.difficulty || "Medium",
          cooking_time: r.cooking_time || "30-45 minutes",
          region: r.region || "Filipino",
          match_count: matched.length,
        };
      });

      // Sort by match count and take top 6
      suggestions.sort((a, b) => b.match_count - a.match_count);
      suggestions = suggestions.slice(0, 6);
    }

    // 9. Enrich with full recipe data from DB
    const enriched = suggestions.map((s) => {
      const dbRecipe = matchedRecipes.find(
        (r) => r.title.toLowerCase() === s.name.toLowerCase(),
      );
      return {
        ...s,
        full_recipe: dbRecipe?.recipe_json || null,
        similarity_score: dbRecipe
          ? parseFloat((dbRecipe.similarity * 100).toFixed(1))
          : null,
      };
    });

    // 10. Sort by number of matched ingredients (most matches first), take top 6
    enriched.sort(
      (a, b) =>
        (b.matched_ingredients?.length || 0) -
        (a.matched_ingredients?.length || 0),
    );
    const finalSuggestions = enriched.slice(0, 6);

    console.log(
      "Final suggestions:",
      finalSuggestions.map((s) => ({
        name: s.name,
        matched: s.matched_ingredients,
        count: s.matched_ingredients?.length,
      })),
    );

    res.json({ suggestions: finalSuggestions });
  } catch (err) {
    console.error("POST /meals/suggest error:", err);
    res.status(500).json({ error: "Failed to generate meal suggestions." });
  }
});

export default router;
