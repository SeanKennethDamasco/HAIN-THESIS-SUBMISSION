/**
 * HAIN Meals API - Using Fine-tuned Model + RAG (pgvector)
 *
 * This replaces the Mistral API calls with:
 * 1. Your fine-tuned HAIN model on Hugging Face
 * 2. Sentence Transformers embeddings (same as training)
 * 3. pgvector for similarity search (Neon PostgreSQL)
 *
 * Environment Variables Required:
 * - HF_TOKEN: Your Hugging Face API token
 * - HF_MODEL: Your model name (e.g., "your-username/hain-recipe-model")
 * - HF_EMBEDDING_MODEL: Embedding model (default: sentence-transformers/all-MiniLM-L6-v2)
 */

import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

const router = Router();

router.use(authMiddleware);

// ─── Configuration ───
const HF_TOKEN = process.env.HF_TOKEN;
const HF_MODEL = process.env.HF_MODEL || "your-username/hain-recipe-model";
const HF_EMBEDDING_MODEL = process.env.HF_EMBEDDING_MODEL || "sentence-transformers/all-MiniLM-L6-v2";

// ─── Helpers ───

/**
 * Generate embedding using Hugging Face Inference API
 * Uses the same model as training (all-MiniLM-L6-v2)
 */
async function getEmbedding(text) {
  const res = await fetch(
    `https://api-inference.huggingface.co/pipeline/feature-extraction/${HF_EMBEDDING_MODEL}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${HF_TOKEN}`,
      },
      body: JSON.stringify({
        inputs: text,
        options: {
          wait_for_model: true,
        },
      }),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`HuggingFace embeddings error ${res.status}: ${err}`);
  }

  const data = await res.json();

  // The response is a 2D array, we need the first (and only) embedding
  // Shape: [[...384 floats...]]
  if (Array.isArray(data) && Array.isArray(data[0])) {
    return data[0];
  }

  // If it returns a single array directly
  return data;
}

/**
 * Search recipes using pgvector similarity
 * Note: This uses the recipe_embeddings table we created for HAIN
 */
async function searchRecipes(embedding, limit = 15) {
  const embeddingStr = `[${embedding.join(",")}]`;

  const result = await query(
    `SELECT
       recipe_id,
       title,
       cuisine,
       region,
       search_text,
       full_recipe,
       1 - (embedding <=> $1::vector) AS similarity
     FROM recipe_embeddings
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [embeddingStr, limit]
  );

  return result.rows;
}

/**
 * Search in the original recipes table (if you still have it)
 * This is a fallback using the Mistral embeddings table
 */
async function searchRecipesLegacy(embedding, limit = 15) {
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
    [embeddingStr, limit]
  );

  return result.rows;
}

/**
 * Call your fine-tuned HAIN model on Hugging Face
 */
async function callHainModel(prompt, maxTokens = 1024) {
  const systemPrompt = `You are Hain, a Filipino meal planning assistant. When the user asks for a specific recipe, you answer with a single JSON object that contains all the recipe details.`;

  // Format prompt for Mistral-style instruction following
  const formattedPrompt = `<s>[INST] <<SYS>>
${systemPrompt}
<</SYS>>

${prompt} [/INST]`;

  const res = await fetch(
    `https://api-inference.huggingface.co/models/${HF_MODEL}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${HF_TOKEN}`,
      },
      body: JSON.stringify({
        inputs: formattedPrompt,
        parameters: {
          max_new_tokens: maxTokens,
          temperature: 0.7,
          top_p: 0.9,
          return_full_text: false,
          do_sample: true,
        },
        options: {
          wait_for_model: true,
        },
      }),
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`HuggingFace model error ${res.status}: ${err}`);
  }

  const data = await res.json();

  // Extract generated text
  if (Array.isArray(data) && data.length > 0) {
    return data[0].generated_text || "";
  }

  return data.generated_text || "";
}

/**
 * Call HAIN model for meal suggestions based on context
 */
async function suggestMealsWithHain(pantryIngredients, recipeContext) {
  const prompt = `
Based on the user's pantry ingredients and similar recipes from our database, suggest the best meal options.

USER'S PANTRY INGREDIENTS (${pantryIngredients.length} items):
${pantryIngredients.map((ing, i) => `${i + 1}. ${ing}`).join("\n")}

SIMILAR RECIPES FROM DATABASE:
${recipeContext}

YOUR TASK:
1. Analyze which recipes can be made with the available ingredients
2. Prioritize recipes that use MORE of the pantry ingredients
3. List missing ingredients for each recipe

Return a JSON array with the best matching recipes:
[
  {
    "name": "recipe title",
    "description": "brief description",
    "matched_ingredients": ["ingredients from pantry that are used"],
    "missing_ingredients": ["ingredients needed but not in pantry"],
    "difficulty": "Easy/Medium/Hard",
    "cooking_time": "estimated time",
    "region": "Filipino region"
  }
]

Return ONLY the JSON array, no additional text.
`;

  return await callHainModel(prompt);
}

/**
 * Get a specific recipe by name using HAIN model
 */
async function getRecipeByName(recipeName) {
  const prompt = `Give me the full JSON recipe for: ${recipeName} (Filipino).`;
  return await callHainModel(prompt, 1500);
}

// ─── Routes ───

/**
 * POST /meals/suggest
 * RAG-powered meal suggestions using HAIN fine-tuned model
 */
router.post("/suggest", async (req, res) => {
  try {
    // 1. Fetch the user's pantry ingredients
    const pantryResult = await query(
      `SELECT i.name_en
       FROM user_pantry up
       JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.user_id = $1`,
      [req.user.user_id]
    );

    const ingredientNames = pantryResult.rows.map((r) => r.name_en);

    if (ingredientNames.length === 0) {
      return res.status(400).json({
        error: "Your pantry is empty. Add some ingredients first.",
      });
    }

    console.log("User pantry ingredients:", ingredientNames);

    // 2. Create search query and generate embedding
    const pantryText = `Filipino recipe with these main ingredients: ${ingredientNames.join(" and ")}`;

    let pantryEmbedding;
    let matchedRecipes;

    try {
      // Try using Hugging Face embedding (sentence-transformers)
      pantryEmbedding = await getEmbedding(pantryText);

      // 3. Vector search using pgvector (recipe_embeddings table)
      matchedRecipes = await searchRecipes(pantryEmbedding, 15);

      // If no results from new table, try legacy table
      if (matchedRecipes.length === 0) {
        console.log("No results from recipe_embeddings, trying legacy recipes table...");
        matchedRecipes = await searchRecipesLegacy(pantryEmbedding, 15);
      }
    } catch (embeddingError) {
      console.error("Embedding error, falling back to text search:", embeddingError);

      // Fallback: simple text search if embedding fails
      const searchTerms = ingredientNames.map((ing) => `%${ing}%`);
      const searchQuery = searchTerms.map((_, i) => `search_text ILIKE $${i + 1}`).join(" OR ");

      const fallbackResult = await query(
        `SELECT recipe_id, title, cuisine, region, search_text, full_recipe, 0.5 as similarity
         FROM recipe_embeddings
         WHERE ${searchQuery}
         LIMIT 15`,
        searchTerms
      );

      matchedRecipes = fallbackResult.rows;
    }

    console.log(`Found ${matchedRecipes.length} matching recipes`);

    // 4. Build context for HAIN model
    const recipeContext = matchedRecipes
      .map((r, i) => {
        const recipe = r.full_recipe || {};
        const ingNames = recipe.ingredients
          ? recipe.ingredients.map((ing) => ing.name || ing).join(", ")
          : "N/A";
        const simPct = ((r.similarity || 0) * 100).toFixed(1);

        return `${i + 1}. ${r.title} (${simPct}% match)
   Region: ${r.region || recipe.region || "Filipino"}
   Ingredients: ${ingNames}
   Difficulty: ${recipe.difficulty || "N/A"}
   Cooking time: ${recipe.cooking_time || "N/A"}`;
      })
      .join("\n\n");

    // 5. Call HAIN model for intelligent suggestions
    let suggestions = [];

    try {
      const hainResponse = await suggestMealsWithHain(ingredientNames, recipeContext);
      console.log("HAIN model raw response:", hainResponse);

      // Parse JSON response
      let jsonStr = hainResponse;
      const jsonMatch = hainResponse.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        jsonStr = jsonMatch[0];
      }

      suggestions = JSON.parse(jsonStr);

      // Validate matched ingredients
      const pantryLower = ingredientNames.map((n) => n.toLowerCase());

      suggestions = suggestions.map((s) => {
        const validMatched = (s.matched_ingredients || []).filter((ing) => {
          const ingLower = ing.toLowerCase();
          return pantryLower.some(
            (p) => p.includes(ingLower) || ingLower.includes(p)
          );
        });

        return {
          ...s,
          matched_ingredients: validMatched,
          match_count: validMatched.length,
        };
      });

      // Sort by match count
      suggestions.sort((a, b) => (b.match_count || 0) - (a.match_count || 0));

    } catch (parseErr) {
      console.error("Failed to parse HAIN response:", parseErr);

      // Fallback: build suggestions from DB results
      suggestions = matchedRecipes.map((r) => {
        const recipe = r.full_recipe || {};
        const recipeIngNames = recipe.ingredients
          ? recipe.ingredients.map((ing) => (ing.name || ing).toLowerCase())
          : [];
        const pantryLower = ingredientNames.map((n) => n.toLowerCase());

        const matched = ingredientNames.filter((p) =>
          recipeIngNames.some(
            (ri) => ri.includes(p.toLowerCase()) || p.toLowerCase().includes(ri)
          )
        );

        const missing = recipe.ingredients
          ? recipe.ingredients
              .map((ing) => ing.name || ing)
              .filter(
                (ri) =>
                  !pantryLower.some(
                    (p) =>
                      ri.toLowerCase().includes(p) || p.includes(ri.toLowerCase())
                  )
              )
          : [];

        return {
          name: r.title,
          description: `A ${recipe.difficulty || "classic"} ${r.region || "Filipino"} dish.`,
          matched_ingredients: matched,
          missing_ingredients: missing.slice(0, 5),
          difficulty: recipe.difficulty || "Medium",
          cooking_time: recipe.cooking_time || "30-45 minutes",
          region: r.region || recipe.region || "Filipino",
          match_count: matched.length,
        };
      });

      suggestions.sort((a, b) => b.match_count - a.match_count);
      suggestions = suggestions.slice(0, 6);
    }

    // 6. Enrich with full recipe data
    const enriched = suggestions.map((s) => {
      const dbRecipe = matchedRecipes.find(
        (r) => r.title.toLowerCase() === s.name.toLowerCase()
      );

      return {
        ...s,
        full_recipe: dbRecipe?.full_recipe || null,
        similarity_score: dbRecipe
          ? parseFloat(((dbRecipe.similarity || 0) * 100).toFixed(1))
          : null,
      };
    });

    // 7. Final sort and limit
    enriched.sort(
      (a, b) =>
        (b.matched_ingredients?.length || 0) - (a.matched_ingredients?.length || 0)
    );

    const finalSuggestions = enriched.slice(0, 6);

    console.log(
      "Final suggestions:",
      finalSuggestions.map((s) => ({
        name: s.name,
        matched: s.matched_ingredients,
        count: s.matched_ingredients?.length,
      }))
    );

    res.json({ suggestions: finalSuggestions });

  } catch (err) {
    console.error("POST /meals/suggest error:", err);
    res.status(500).json({ error: "Failed to generate meal suggestions." });
  }
});

/**
 * POST /meals/recipe
 * Get a specific recipe using HAIN model
 */
router.post("/recipe", async (req, res) => {
  try {
    const { recipeName } = req.body;

    if (!recipeName) {
      return res.status(400).json({ error: "Recipe name is required." });
    }

    // First, try to find in database
    const dbResult = await query(
      `SELECT title, full_recipe, region, cuisine
       FROM recipe_embeddings
       WHERE LOWER(title) = LOWER($1)
       LIMIT 1`,
      [recipeName]
    );

    if (dbResult.rows.length > 0) {
      // Found in database
      return res.json({
        source: "database",
        recipe: dbResult.rows[0].full_recipe,
      });
    }

    // Not in database, generate using HAIN model
    const hainResponse = await getRecipeByName(recipeName);

    try {
      const recipe = JSON.parse(hainResponse);
      return res.json({
        source: "hain_model",
        recipe: recipe,
      });
    } catch {
      return res.json({
        source: "hain_model",
        raw_response: hainResponse,
      });
    }

  } catch (err) {
    console.error("POST /meals/recipe error:", err);
    res.status(500).json({ error: "Failed to get recipe." });
  }
});

/**
 * POST /meals/search
 * Search recipes using RAG
 */
router.post("/search", async (req, res) => {
  try {
    const { searchQuery, limit = 10 } = req.body;

    if (!searchQuery) {
      return res.status(400).json({ error: "Search query is required." });
    }

    // Generate embedding for search query
    const queryEmbedding = await getEmbedding(searchQuery);

    // Vector search
    const results = await searchRecipes(queryEmbedding, limit);

    const formattedResults = results.map((r) => ({
      title: r.title,
      region: r.region,
      cuisine: r.cuisine,
      similarity: parseFloat(((r.similarity || 0) * 100).toFixed(1)),
      recipe: r.full_recipe,
    }));

    res.json({ results: formattedResults });

  } catch (err) {
    console.error("POST /meals/search error:", err);
    res.status(500).json({ error: "Search failed." });
  }
});

/**
 * POST /meals/ask
 * Ask HAIN model any cooking-related question
 */
router.post("/ask", async (req, res) => {
  try {
    const { question } = req.body;

    if (!question) {
      return res.status(400).json({ error: "Question is required." });
    }

    const response = await callHainModel(question, 800);

    res.json({
      question: question,
      answer: response,
    });

  } catch (err) {
    console.error("POST /meals/ask error:", err);
    res.status(500).json({ error: "Failed to get answer." });
  }
});

/**
 * GET /meals/health
 * Check if HAIN model and embeddings are working
 */
router.get("/health", async (req, res) => {
  const status = {
    hain_model: false,
    embeddings: false,
    database: false,
  };

  try {
    // Test HAIN model
    await callHainModel("Hello", 10);
    status.hain_model = true;
  } catch (err) {
    status.hain_model_error = err.message;
  }

  try {
    // Test embeddings
    await getEmbedding("test");
    status.embeddings = true;
  } catch (err) {
    status.embeddings_error = err.message;
  }

  try {
    // Test database
    await query("SELECT 1");
    status.database = true;
  } catch (err) {
    status.database_error = err.message;
  }

  const allHealthy = status.hain_model && status.embeddings && status.database;

  res.status(allHealthy ? 200 : 503).json({
    healthy: allHealthy,
    ...status,
  });
});

export default router;
