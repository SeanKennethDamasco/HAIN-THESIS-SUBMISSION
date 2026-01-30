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

// ─── Route ───

// POST /meals/suggest — RAG-powered meal suggestions
router.post("/suggest", async (req, res) => {
  try {
    //  Fetch the user's pantry ingredients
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

    //  Embed the user's pantry ingredients
    const pantryText = `ingredients: ${ingredientNames.join(", ")}`;
    const pantryEmbedding = await getEmbedding(pantryText);

    //  Vector search for the closest recipes
    const matchedRecipes = await searchRecipes(pantryEmbedding, 15);

    //  Build context for the Mistral Agent
    const recipeContext = matchedRecipes
      .map((r, i) => {
        const ingNames = r.ingredients.map((ing) => ing.name).join(", ");
        const simPct = (r.similarity * 100).toFixed(1);
        return `${i + 1}. ${r.title} (${simPct}% match)\n   Ingredients: ${ingNames}\n   Difficulty: ${r.difficulty || "N/A"}\n Region: ${r.region || "N/A"}\n  Cooking time: ${r.cooking_time || "N/A"}`;
      })
      .join("\n\n");

    const agentMessage = `
The user has these pantry ingredients: ${ingredientNames.join(", ")}

Here are the top matching recipes from our database (ranked by ingredient similarity):

${recipeContext}

Your tasks:
1. Determine which of the user's pantry ingredients match each recipe's ingredients.
2. Determine which recipe ingredients are missing from the user's pantry.
3.Make sure the first 3 meals have the 3 ingredients that the user have!
4.always prioritize filipino foods to return


Return ONLY a JSON array following this exact structure:

[
  {
    "name": "recipe title",
    "description": "1–2 sentence description of the dish",
    "matched_ingredients": ["ingredient1", "ingredient2",],
    "missing_ingredients": ["ingredient3"],
    "difficulty": "Easy/Medium/Hard",
    "cooking_time": "45 minutes",
    "region": "Tagalog Dish",
  }
]

Return valid JSON only, no markdown, comments, or extra text.
`;

    // 5. Call the Mistral Agent
    const agentResponse = await callMistralAgent(agentMessage);

    console.log("Agent raw response:", agentResponse);

    // 6. Parse the agent's response
    let suggestions = [];
    try {
      let jsonStr = agentResponse;
      const jsonMatch = agentResponse.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        jsonStr = jsonMatch[0];
      }
      suggestions = JSON.parse(jsonStr);
    } catch (parseErr) {
      console.error("Failed to parse agent response:", parseErr);
      console.error("Raw response:", agentResponse);
      // Fallback: build suggestions directly from DB results
      suggestions = matchedRecipes.map((r) => {
        const recipeIngNames = r.ingredients.map((ing) =>
          ing.name.toLowerCase(),
        );
        const pantryLower = ingredientNames.map((n) => n.toLowerCase());

        const matched = pantryLower.filter((p) =>
          recipeIngNames.some((ri) => ri.includes(p) || p.includes(ri)),
        );
        const missing = recipeIngNames.filter(
          (ri) => !pantryLower.some((p) => ri.includes(p) || p.includes(ri)),
        );

        return {
          name: r.title,
          description: `A ${r.difficulty || "classic"} Filipino dish (${r.cooking_time || "varies"}).`,
          matched_ingredients: matched,
          missing_ingredients: missing,
          difficulty: r.difficulty || "N/A",
          cooking_time: r.cooking_time || "N/A",
          region: r.region || "N/A",
          image_query: `Filipino dish ${r.title} on a plate, food photography`,
        };
      });
    }

    // 8. Enrich with full recipe data from DB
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

    res.json({ suggestions: enriched });
  } catch (err) {
    console.error("POST /meals/suggest error:", err);
    res.status(500).json({ error: "Failed to generate meal suggestions." });
  }
});

export default router;
