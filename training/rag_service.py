"""
HAIN RAG Microservice

A simple Flask API that provides recipe search using embeddings.
Deploy this alongside your Express backend.

Deployment options:
- Railway.app
- Render.com (as a separate service)
- Heroku
- Docker container

Usage:
    pip install flask sentence-transformers numpy
    python rag_service.py
"""

import os
import json
import pickle
import numpy as np
from flask import Flask, request, jsonify
from flask_cors import CORS

app = Flask(__name__)
CORS(app)  # Allow cross-origin requests from your Express backend

# Global variables for embeddings
rag_data = None
embed_model = None


def load_rag_data():
    """Load embeddings and initialize model"""
    global rag_data, embed_model

    embeddings_path = os.environ.get("EMBEDDINGS_PATH", "./hain_embeddings.pkl")

    if not os.path.exists(embeddings_path):
        print(f"⚠️  Embeddings file not found: {embeddings_path}")
        print("   Download hain_embeddings.pkl from Google Drive")
        return False

    # Load embeddings
    print(f"Loading embeddings from {embeddings_path}...")
    with open(embeddings_path, 'rb') as f:
        rag_data = pickle.load(f)

    print(f"✅ Loaded {len(rag_data['recipes'])} recipes")

    # Load embedding model
    print("Loading embedding model...")
    from sentence_transformers import SentenceTransformer
    embed_model = SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2')
    print("✅ Embedding model loaded")

    return True


def search_recipes(query: str, top_k: int = 5):
    """Search recipes using cosine similarity"""
    if rag_data is None or embed_model is None:
        return []

    # Encode query
    query_embedding = embed_model.encode([query])[0]

    # Calculate cosine similarities
    from numpy.linalg import norm
    similarities = []

    for i, emb in enumerate(rag_data['embeddings']):
        sim = np.dot(query_embedding, emb) / (norm(query_embedding) * norm(emb))
        similarities.append((i, float(sim)))

    # Sort by similarity (descending)
    similarities.sort(key=lambda x: x[1], reverse=True)

    # Return top results
    results = []
    for idx, sim in similarities[:top_k]:
        recipe = rag_data['recipes'][idx]
        results.append({
            'title': recipe['title'],
            'similarity': round(sim, 4),
            'recipe': recipe['full_recipe']
        })

    return results


# ============================================================
# API Routes
# ============================================================

@app.route("/health", methods=["GET"])
def health_check():
    """Health check endpoint"""
    return jsonify({
        "status": "healthy",
        "recipes_loaded": len(rag_data['recipes']) if rag_data else 0
    })


@app.route("/api/search", methods=["POST"])
def api_search():
    """
    Search recipes by query

    Body: { "query": "chicken adobo", "top_k": 5 }
    """
    try:
        data = request.json
        query = data.get("query", "")
        top_k = data.get("top_k", 5)

        if not query:
            return jsonify({"error": "Query is required"}), 400

        results = search_recipes(query, top_k)
        return jsonify(results)

    except Exception as e:
        print(f"Search error: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/ingredients-search", methods=["POST"])
def api_ingredients_search():
    """
    Search recipes by ingredients

    Body: { "ingredients": ["pork", "vinegar", "soy sauce"] }
    """
    try:
        data = request.json
        ingredients = data.get("ingredients", [])

        if not ingredients:
            return jsonify({"error": "Ingredients list is required"}), 400

        # Join ingredients into query
        query = " ".join(ingredients)
        results = search_recipes(query, top_k=10)

        return jsonify(results)

    except Exception as e:
        print(f"Ingredients search error: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/similar", methods=["POST"])
def api_similar():
    """
    Find recipes similar to a given recipe

    Body: { "recipe_title": "Chicken Adobo", "top_k": 5 }
    """
    try:
        data = request.json
        recipe_title = data.get("recipe_title", "")
        top_k = data.get("top_k", 5)

        if not recipe_title:
            return jsonify({"error": "Recipe title is required"}), 400

        results = search_recipes(recipe_title, top_k + 1)

        # Exclude the exact match
        results = [r for r in results if r['title'].lower() != recipe_title.lower()][:top_k]

        return jsonify(results)

    except Exception as e:
        print(f"Similar search error: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/suggest", methods=["POST"])
def api_suggest():
    """
    Suggest recipes based on meal type and dietary preferences

    Body: {
        "meal_type": "dinner",
        "dietary_tags": ["Gluten-Free"],
        "region": "Tagalog"
    }
    """
    try:
        data = request.json
        meal_type = data.get("meal_type", "dinner")
        dietary_tags = data.get("dietary_tags", [])
        region = data.get("region", "")

        # Build query
        query_parts = ["Filipino", meal_type]
        if region:
            query_parts.append(region)
        if dietary_tags:
            query_parts.extend(dietary_tags)

        query = " ".join(query_parts)
        results = search_recipes(query, top_k=10)

        return jsonify(results)

    except Exception as e:
        print(f"Suggest error: {e}")
        return jsonify({"error": str(e)}), 500


@app.route("/api/all-recipes", methods=["GET"])
def api_all_recipes():
    """
    Get all recipe titles (for autocomplete, etc.)
    """
    try:
        if rag_data is None:
            return jsonify([])

        recipes = [
            {
                "title": r['title'],
                "region": r['full_recipe'].get('region', 'Filipino')
            }
            for r in rag_data['recipes']
        ]

        return jsonify(recipes)

    except Exception as e:
        print(f"All recipes error: {e}")
        return jsonify({"error": str(e)}), 500


# ============================================================
# Main
# ============================================================

if __name__ == "__main__":
    # Load embeddings on startup
    if not load_rag_data():
        print("\n⚠️  Starting without embeddings - search will not work")
        print("   Set EMBEDDINGS_PATH environment variable to the pickle file")

    # Get port from environment
    port = int(os.environ.get("PORT", 5000))

    print(f"\n🚀 HAIN RAG Service starting on port {port}")
    print(f"   Health check: http://localhost:{port}/health")
    print(f"   Search API: POST http://localhost:{port}/api/search")

    app.run(host="0.0.0.0", port=port, debug=False)
