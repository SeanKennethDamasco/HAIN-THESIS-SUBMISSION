/**
 * HAIN Backend Integration Example
 *
 * This shows how to integrate the fine-tuned model and RAG
 * with your existing Express backend.
 *
 * Add these routes to your server/src/routes/
 */

import express from "express";
import fetch from "node-fetch";

const router = express.Router();

// Configuration - Add these to your .env file
const HF_TOKEN = process.env.HF_TOKEN;
const HF_MODEL = process.env.HF_MODEL || "your-username/hain-recipe-model";
const PYTHON_RAG_SERVICE = process.env.RAG_SERVICE_URL || "http://localhost:5000";

/**
 * Generate recipe using fine-tuned model
 * POST /ai/generate
 *
 * Body: { prompt: "Give me a recipe for adobo" }
 */
router.post("/generate", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!prompt) {
      return res.status(400).json({ error: "Prompt is required" });
    }

    // Format prompt for Mistral
    const formattedPrompt = `<s>[INST] <<SYS>>
You are Hain, a Filipino meal planning assistant. When the user asks for a specific recipe, you answer with a single JSON object that contains all the recipe details.
<</SYS>>

${prompt} [/INST]`;

    // Call Hugging Face Inference API
    const response = await fetch(
      `https://api-inference.huggingface.co/models/${HF_MODEL}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${HF_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inputs: formattedPrompt,
          parameters: {
            max_new_tokens: 1024,
            temperature: 0.7,
            top_p: 0.9,
            return_full_text: false,
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error("HF API error:", error);
      return res.status(500).json({ error: "Model inference failed" });
    }

    const result = await response.json();
    let generatedText = "";

    if (Array.isArray(result) && result.length > 0) {
      generatedText = result[0].generated_text || "";
    }

    // Try to parse as JSON
    try {
      const recipe = JSON.parse(generatedText);
      return res.json({ success: true, recipe });
    } catch {
      // Return raw text if not valid JSON
      return res.json({ success: true, raw: generatedText });
    }
  } catch (err) {
    console.error("Generate error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * Search recipes using RAG (requires Python microservice)
 * POST /ai/search
 *
 * Body: { query: "chicken with soy sauce", topK: 5 }
 */
router.post("/search", async (req, res) => {
  try {
    const { query, topK = 5 } = req.body;

    if (!query) {
      return res.status(400).json({ error: "Query is required" });
    }

    // Call Python RAG service
    const response = await fetch(`${PYTHON_RAG_SERVICE}/api/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, top_k: topK }),
    });

    if (!response.ok) {
      throw new Error("RAG service error");
    }

    const results = await response.json();
    return res.json({ success: true, results });
  } catch (err) {
    console.error("Search error:", err);
    return res.status(500).json({ error: "Search failed" });
  }
});

/**
 * Search by ingredients
 * POST /ai/ingredients-search
 *
 * Body: { ingredients: ["pork", "vinegar", "soy sauce"] }
 */
router.post("/ingredients-search", async (req, res) => {
  try {
    const { ingredients } = req.body;

    if (!ingredients || !Array.isArray(ingredients)) {
      return res.status(400).json({ error: "Ingredients array is required" });
    }

    const response = await fetch(`${PYTHON_RAG_SERVICE}/api/ingredients-search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ingredients }),
    });

    if (!response.ok) {
      throw new Error("RAG service error");
    }

    const results = await response.json();
    return res.json({ success: true, results });
  } catch (err) {
    console.error("Ingredients search error:", err);
    return res.status(500).json({ error: "Search failed" });
  }
});

/**
 * Combined: RAG + Model generation
 * POST /ai/recipe
 *
 * Body: { query: "I want to cook something with pork and vinegar" }
 */
router.post("/recipe", async (req, res) => {
  try {
    const { query } = req.body;

    if (!query) {
      return res.status(400).json({ error: "Query is required" });
    }

    // Step 1: Search for similar recipes using RAG
    let ragResults = [];
    try {
      const ragResponse = await fetch(`${PYTHON_RAG_SERVICE}/api/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, top_k: 3 }),
      });
      if (ragResponse.ok) {
        ragResults = await ragResponse.json();
      }
    } catch (ragError) {
      console.log("RAG service unavailable, using model only");
    }

    // Step 2: Check if we have a high-confidence match
    if (ragResults.length > 0 && ragResults[0].similarity > 0.85) {
      return res.json({
        success: true,
        source: "rag",
        confidence: ragResults[0].similarity,
        recipe: ragResults[0].recipe,
      });
    }

    // Step 3: Build context from RAG results
    let context = "";
    if (ragResults.length > 0) {
      const contextParts = ragResults.map(
        (r) =>
          `Recipe: ${r.title}\nRegion: ${r.recipe?.region || "Filipino"}\nCooking Time: ${r.recipe?.cooking_time || "N/A"}`
      );
      context = `Based on similar recipes:\n${contextParts.join("\n---\n")}\n\n`;
    }

    // Step 4: Generate with model
    const formattedPrompt = `<s>[INST] <<SYS>>
You are Hain, a Filipino meal planning assistant. When the user asks for a specific recipe, you answer with a single JSON object that contains all the recipe details.
<</SYS>>

${context}${query} [/INST]`;

    const response = await fetch(
      `https://api-inference.huggingface.co/models/${HF_MODEL}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${HF_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inputs: formattedPrompt,
          parameters: {
            max_new_tokens: 1024,
            temperature: 0.7,
            top_p: 0.9,
            return_full_text: false,
          },
        }),
      }
    );

    if (!response.ok) {
      throw new Error("Model inference failed");
    }

    const result = await response.json();
    let generatedText = "";

    if (Array.isArray(result) && result.length > 0) {
      generatedText = result[0].generated_text || "";
    }

    // Try to parse as JSON
    try {
      const recipe = JSON.parse(generatedText);
      return res.json({
        success: true,
        source: "model+rag",
        confidence: ragResults.length > 0 ? ragResults[0].similarity : 0,
        recipe,
      });
    } catch {
      return res.json({
        success: true,
        source: "model",
        raw: generatedText,
      });
    }
  } catch (err) {
    console.error("Recipe generation error:", err);
    return res.status(500).json({ error: "Recipe generation failed" });
  }
});

export default router;

/**
 * USAGE:
 *
 * 1. Add to your server.js:
 *    import aiRoutes from "./routes/ai.js";
 *    app.use("/ai", aiRoutes);
 *
 * 2. Add to your .env:
 *    HF_TOKEN=hf_your_token_here
 *    HF_MODEL=your-username/hain-recipe-model
 *    RAG_SERVICE_URL=http://localhost:5000  # Optional
 *
 * 3. Test endpoints:
 *    curl -X POST http://localhost:4000/ai/generate \
 *      -H "Content-Type: application/json" \
 *      -d '{"prompt": "Give me the recipe for Chicken Adobo"}'
 */
