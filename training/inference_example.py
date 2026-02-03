"""
HAIN Recipe Model - Inference & RAG Integration Example

This script shows how to use your fine-tuned model with RAG
in your HAIN backend.

Usage:
    1. Download hain_embeddings.pkl from Google Drive
    2. Set up environment variables
    3. Integrate with your Express backend
"""

import os
import json
import pickle
import numpy as np
from typing import List, Dict, Optional

# ============================================================
# Option 1: Using Hugging Face Inference API (Recommended)
# ============================================================

import requests

class HainModelAPI:
    """Use Hugging Face Inference API for model inference"""

    def __init__(self, model_name: str, hf_token: str):
        self.model_name = model_name
        self.api_url = f"https://api-inference.huggingface.co/models/{model_name}"
        self.headers = {"Authorization": f"Bearer {hf_token}"}

    def generate(self, prompt: str, max_tokens: int = 512) -> str:
        """Generate response from the model"""

        # Format prompt for Mistral
        formatted_prompt = f"""<s>[INST] <<SYS>>
You are Hain, a Filipino meal planning assistant. When the user asks for a specific recipe, you answer with a single JSON object that contains all the recipe details.
<</SYS>>

{prompt} [/INST]"""

        payload = {
            "inputs": formatted_prompt,
            "parameters": {
                "max_new_tokens": max_tokens,
                "temperature": 0.7,
                "top_p": 0.9,
                "return_full_text": False
            }
        }

        response = requests.post(self.api_url, headers=self.headers, json=payload)

        if response.status_code == 200:
            result = response.json()
            if isinstance(result, list) and len(result) > 0:
                return result[0].get("generated_text", "")

        return ""


# ============================================================
# Option 2: RAG Search using Embeddings
# ============================================================

class HainRAG:
    """RAG system for recipe search and retrieval"""

    def __init__(self, embeddings_path: str):
        """
        Initialize RAG with embeddings file

        Args:
            embeddings_path: Path to hain_embeddings.pkl
        """
        from sentence_transformers import SentenceTransformer

        # Load embeddings
        with open(embeddings_path, 'rb') as f:
            self.rag_data = pickle.load(f)

        self.recipes = self.rag_data['recipes']
        self.embeddings = self.rag_data['embeddings']

        # Load embedding model (same as used during training)
        self.embed_model = SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2')

        print(f"Loaded {len(self.recipes)} recipes for RAG")

    def search(self, query: str, top_k: int = 5) -> List[Dict]:
        """
        Search for recipes matching the query

        Args:
            query: Search query (e.g., "chicken with soy sauce")
            top_k: Number of results to return

        Returns:
            List of matching recipes with similarity scores
        """
        # Encode query
        query_embedding = self.embed_model.encode([query])[0]

        # Calculate cosine similarities
        from numpy.linalg import norm
        similarities = []

        for i, emb in enumerate(self.embeddings):
            sim = np.dot(query_embedding, emb) / (norm(query_embedding) * norm(emb))
            similarities.append((i, float(sim)))

        # Sort by similarity (descending)
        similarities.sort(key=lambda x: x[1], reverse=True)

        # Return top results
        results = []
        for idx, sim in similarities[:top_k]:
            results.append({
                'title': self.recipes[idx]['title'],
                'similarity': sim,
                'recipe': self.recipes[idx]['full_recipe']
            })

        return results

    def get_context(self, query: str, top_k: int = 3) -> str:
        """
        Get context string for RAG prompt augmentation

        Args:
            query: User query
            top_k: Number of recipes to include in context

        Returns:
            Formatted context string
        """
        results = self.search(query, top_k)

        context_parts = []
        for r in results:
            recipe = r['recipe']
            context_parts.append(
                f"Recipe: {recipe.get('title', 'Unknown')}\n"
                f"Region: {recipe.get('region', 'Filipino')}\n"
                f"Cooking Time: {recipe.get('cooking_time', 'N/A')}\n"
                f"Difficulty: {recipe.get('difficulty', 'N/A')}\n"
            )

        return "\n---\n".join(context_parts)


# ============================================================
# Combined: Fine-tuned Model + RAG
# ============================================================

class HainAssistant:
    """
    Complete HAIN assistant combining fine-tuned model with RAG
    """

    def __init__(
        self,
        model_name: str,
        hf_token: str,
        embeddings_path: str
    ):
        self.model = HainModelAPI(model_name, hf_token)
        self.rag = HainRAG(embeddings_path)

    def get_recipe(self, user_query: str) -> Dict:
        """
        Get recipe using RAG-enhanced generation

        Args:
            user_query: User's recipe request

        Returns:
            Recipe dictionary
        """
        # Step 1: Search for relevant recipes using RAG
        rag_results = self.rag.search(user_query, top_k=3)

        # Step 2: Check if we have a direct match
        if rag_results and rag_results[0]['similarity'] > 0.85:
            # High confidence match - return directly
            return {
                'source': 'rag',
                'confidence': rag_results[0]['similarity'],
                'recipe': rag_results[0]['recipe']
            }

        # Step 3: Use fine-tuned model with RAG context
        context = self.rag.get_context(user_query)

        augmented_prompt = f"""Based on these similar recipes:
{context}

{user_query}"""

        response = self.model.generate(augmented_prompt)

        # Try to parse as JSON
        try:
            recipe = json.loads(response)
            return {
                'source': 'model+rag',
                'confidence': rag_results[0]['similarity'] if rag_results else 0,
                'recipe': recipe
            }
        except json.JSONDecodeError:
            # Return raw response if not valid JSON
            return {
                'source': 'model',
                'confidence': 0,
                'raw_response': response
            }

    def search_by_ingredients(self, ingredients: List[str], top_k: int = 5) -> List[Dict]:
        """
        Search recipes by ingredients

        Args:
            ingredients: List of ingredient names
            top_k: Number of results

        Returns:
            List of matching recipes
        """
        query = " ".join(ingredients)
        return self.rag.search(query, top_k)

    def suggest_meals(self, meal_type: str = "dinner", dietary_tags: List[str] = None) -> List[Dict]:
        """
        Suggest meals based on preferences

        Args:
            meal_type: lunch, dinner, breakfast
            dietary_tags: e.g., ["Gluten-Free", "Vegetarian"]

        Returns:
            List of suggested recipes
        """
        query_parts = [meal_type, "Filipino"]
        if dietary_tags:
            query_parts.extend(dietary_tags)

        query = " ".join(query_parts)
        return self.rag.search(query, top_k=5)


# ============================================================
# Express.js Integration Example (Node.js backend)
# ============================================================

"""
For your Node.js backend, create a Python microservice:

# app.py (Flask API)
from flask import Flask, request, jsonify
from inference_example import HainAssistant

app = Flask(__name__)

# Initialize assistant
assistant = HainAssistant(
    model_name="your-username/hain-recipe-model",
    hf_token=os.environ.get("HF_TOKEN"),
    embeddings_path="./hain_embeddings.pkl"
)

@app.route("/api/recipe", methods=["POST"])
def get_recipe():
    data = request.json
    query = data.get("query", "")
    result = assistant.get_recipe(query)
    return jsonify(result)

@app.route("/api/search", methods=["POST"])
def search_recipes():
    data = request.json
    query = data.get("query", "")
    top_k = data.get("top_k", 5)
    results = assistant.rag.search(query, top_k)
    return jsonify(results)

@app.route("/api/ingredients-search", methods=["POST"])
def search_by_ingredients():
    data = request.json
    ingredients = data.get("ingredients", [])
    results = assistant.search_by_ingredients(ingredients)
    return jsonify(results)

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
"""


# ============================================================
# Example Usage
# ============================================================

if __name__ == "__main__":
    # Configuration
    MODEL_NAME = "your-username/hain-recipe-model"  # Change this
    HF_TOKEN = os.environ.get("HF_TOKEN", "your-token-here")
    EMBEDDINGS_PATH = "./hain_embeddings.pkl"

    # Check if embeddings file exists
    if not os.path.exists(EMBEDDINGS_PATH):
        print(f"⚠️  Embeddings file not found: {EMBEDDINGS_PATH}")
        print("   Download it from Google Drive first!")
        exit(1)

    # Initialize
    print("Initializing HAIN Assistant...")
    assistant = HainAssistant(MODEL_NAME, HF_TOKEN, EMBEDDINGS_PATH)

    # Test RAG search
    print("\n🔍 Testing RAG search...")
    results = assistant.rag.search("chicken adobo with soy sauce")
    for r in results[:3]:
        print(f"  - {r['title']} (similarity: {r['similarity']:.3f})")

    # Test recipe generation
    print("\n🍳 Testing recipe generation...")
    result = assistant.get_recipe("Give me the full JSON recipe for: Sinigang na Baboy")
    print(f"  Source: {result.get('source')}")
    print(f"  Confidence: {result.get('confidence', 0):.3f}")
    if 'recipe' in result:
        print(f"  Recipe: {result['recipe'].get('title', 'N/A')}")

    # Test ingredient search
    print("\n🥬 Testing ingredient search...")
    results = assistant.search_by_ingredients(["pork", "vinegar", "soy sauce"])
    for r in results[:3]:
        print(f"  - {r['title']} (similarity: {r['similarity']:.3f})")
