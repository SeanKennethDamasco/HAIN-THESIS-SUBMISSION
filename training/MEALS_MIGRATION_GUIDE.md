# Meals API Migration Guide

## From Mistral API → HAIN Fine-tuned Model + pgvector RAG

---

## What Changed

| Component | Before (Mistral) | After (HAIN Model) |
|-----------|------------------|-------------------|
| **Embeddings** | Mistral Embed API | Hugging Face (sentence-transformers) |
| **AI Model** | Mistral Agent API | Your fine-tuned HAIN model |
| **Vector DB** | `recipes` table | `recipe_embeddings` table |
| **Cost** | Pay per API call | Free (HF Inference API) |
| **Control** | Mistral's model | Your specialized model |

---

## Architecture Comparison

### Before (Mistral)
```
User Request
     ↓
Mistral Embed API ($)  →  pgvector search  →  Mistral Agent API ($)
     ↓                                              ↓
  Embedding                                    AI Response
```

### After (HAIN Model)
```
User Request
     ↓
HuggingFace Embed (free)  →  pgvector search  →  HAIN Model (free)
     ↓                                               ↓
  Embedding                                     AI Response
     ↓                                               ↓
  (same as training)                    (specialized for Filipino recipes)
```

---

## Environment Variables

Add these to your `.env` file:

```env
# Hugging Face Configuration
HF_TOKEN=hf_your_token_here
HF_MODEL=your-username/hain-recipe-model
HF_EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2

# Keep these if you want fallback to Mistral
MISTRAL_API_KEY=your_mistral_key
MISTRAL_AGENT_ID=your_agent_id
```

---

## Database Setup

### 1. Enable pgvector (if not already)

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

### 2. Create the recipe_embeddings table

```sql
-- Table for HAIN model embeddings (384 dimensions for all-MiniLM-L6-v2)
CREATE TABLE IF NOT EXISTS recipe_embeddings (
    id SERIAL PRIMARY KEY,
    recipe_id INTEGER,
    title VARCHAR(255) NOT NULL,
    region VARCHAR(100),
    cuisine VARCHAR(100) DEFAULT 'Filipino',
    search_text TEXT,
    embedding vector(384),  -- 384 dimensions for sentence-transformers
    full_recipe JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index for fast similarity search
CREATE INDEX IF NOT EXISTS idx_recipe_embeddings_vector
ON recipe_embeddings USING ivfflat (embedding vector_cosine_ops)
WITH (lists = 100);

-- Index for title lookup
CREATE INDEX IF NOT EXISTS idx_recipe_embeddings_title
ON recipe_embeddings(title);

-- Index for region filter
CREATE INDEX IF NOT EXISTS idx_recipe_embeddings_region
ON recipe_embeddings(region);

-- Full text search index
CREATE INDEX IF NOT EXISTS idx_recipe_embeddings_search
ON recipe_embeddings USING gin(to_tsvector('english', search_text));
```

### 3. Note on Embedding Dimensions

| Model | Dimensions | Table Column |
|-------|------------|--------------|
| Mistral Embed | 1024 | `recipes.embedding vector(1024)` |
| all-MiniLM-L6-v2 | 384 | `recipe_embeddings.embedding vector(384)` |

**Important:** Your old `recipes` table has 1024-dim vectors. The new `recipe_embeddings` table uses 384-dim vectors (matching your training).

---

## API Endpoints

### Existing (Updated)

#### POST /meals/suggest
Same interface, now uses HAIN model.

```javascript
// Request
{
  // No body needed - uses user's pantry from database
}

// Response
{
  "suggestions": [
    {
      "name": "Chicken Adobo",
      "description": "A classic Filipino dish...",
      "matched_ingredients": ["chicken", "soy sauce", "vinegar"],
      "missing_ingredients": ["bay leaves", "garlic"],
      "difficulty": "Easy",
      "cooking_time": "45 minutes",
      "region": "Tagalog",
      "full_recipe": { ... },
      "similarity_score": 85.5
    }
  ]
}
```

### New Endpoints

#### POST /meals/recipe
Get a specific recipe by name.

```javascript
// Request
{
  "recipeName": "Sinigang na Baboy"
}

// Response
{
  "source": "database", // or "hain_model"
  "recipe": {
    "title": "Sinigang na Baboy",
    "ingredients": [...],
    "instructions": [...],
    ...
  }
}
```

#### POST /meals/search
Search recipes using semantic similarity.

```javascript
// Request
{
  "searchQuery": "pork with sour soup",
  "limit": 10
}

// Response
{
  "results": [
    {
      "title": "Sinigang na Baboy",
      "region": "Tagalog",
      "similarity": 92.3,
      "recipe": { ... }
    }
  ]
}
```

#### POST /meals/ask
Ask any cooking question to HAIN.

```javascript
// Request
{
  "question": "What can I substitute for tamarind in sinigang?"
}

// Response
{
  "question": "What can I substitute for tamarind in sinigang?",
  "answer": "You can use..."
}
```

#### GET /meals/health
Check system health.

```javascript
// Response
{
  "healthy": true,
  "hain_model": true,
  "embeddings": true,
  "database": true
}
```

---

## Migration Steps

### Step 1: Upload Embeddings to Neon

After training completes in Colab, run the pgvector cell (Cell 10) to populate `recipe_embeddings` table.

### Step 2: Update Environment Variables

```bash
# Add to your Render environment
HF_TOKEN=hf_xxxxx
HF_MODEL=your-username/hain-recipe-model
```

### Step 3: Replace meals.js

```bash
# In your server directory
cp src/routes/meals.js src/routes/meals_backup.js
cp ../training/meals_with_hain_model.js src/routes/meals.js
```

### Step 4: Test

```bash
# Test health endpoint
curl http://localhost:4000/meals/health

# Test suggestions
curl -X POST http://localhost:4000/meals/suggest \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json"
```

---

## Fallback Strategy

The new `meals.js` includes fallbacks:

1. **Embedding fails** → Falls back to text search
2. **New table empty** → Falls back to `recipes` table
3. **HAIN model fails** → Falls back to database suggestions

```javascript
// In the code
try {
  matchedRecipes = await searchRecipes(embedding, 15);

  if (matchedRecipes.length === 0) {
    // Fallback to legacy table
    matchedRecipes = await searchRecipesLegacy(embedding, 15);
  }
} catch {
  // Fallback to text search
  matchedRecipes = await textSearch(ingredientNames);
}
```

---

## Cost Comparison

| Service | Before (Monthly) | After (Monthly) |
|---------|-----------------|-----------------|
| Mistral Embed | ~$5-20 | $0 |
| Mistral Agent | ~$10-50 | $0 |
| Hugging Face | $0 | $0 (free tier) |
| **Total** | **$15-70** | **$0** |

*Note: HF free tier has rate limits. For production, consider HF Pro ($9/mo) or self-hosting.*

---

## Troubleshooting

### "Model is loading"
HuggingFace needs to warm up the model. The code includes `wait_for_model: true` to handle this.

### "Rate limit exceeded"
HF free tier has limits. Solutions:
- Add delays between requests
- Upgrade to HF Pro
- Self-host the model

### "Embedding dimension mismatch"
Make sure you're using the correct table:
- `recipes` → 1024 dimensions (Mistral)
- `recipe_embeddings` → 384 dimensions (sentence-transformers)

### "No results found"
Check that you've populated the `recipe_embeddings` table from Colab.

```sql
SELECT COUNT(*) FROM recipe_embeddings;
-- Should return your recipe count (e.g., 331)
```
