import { Pinecone } from "@pinecone-database/pinecone";
import { query } from "../../db.js";
import { recipeAllergenTags } from "../utils/allergens.js";
import { canonicalIngredientName, normalizeIngredients } from "../utils/recipeIngredients.js";
import { getMistralEmbedding } from "./recipeSearch.js";

let index;
const pineconeIndex = () => {
  if (!index) index = new Pinecone({ apiKey: process.env.PINECONE_API_KEY }).index(process.env.PINECONE_INDEX || "hain-recipes");
  return index;
};
const vectorId = (recipeId) => `recipe-${recipeId}`;
const toArray = (value) => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value !== "string") return [];
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [value]; }
  catch { return value.trim() ? [value.trim()] : []; }
};
const ingredientNames = (ner, ingredients) => {
  const parsed = typeof ner === "string" ? (() => { try { return JSON.parse(ner); } catch { return null; } })() : ner;
  return Array.isArray(parsed?.ingredients) && parsed.ingredients.length
    ? parsed.ingredients.map(String)
    : normalizeIngredients(ingredients).map((i) => String(i.name || "")).filter(Boolean);
};

export async function syncRecipeVector(recipeId) {
  const result = await query(
    `SELECT recipe_id, recipe_no, title, cuisine, region, source, cooking_time, servings,
            ingredients, ner, meal_type, food_category, course_type, dietary_tags, allergens
       FROM recipes
      WHERE recipe_id = $1 AND source = 'official'
        AND LOWER(COALESCE(status, 'approved')) = 'approved'
        AND (to_jsonb(recipes) ->> 'archived_at') IS NULL`,
    [recipeId],
  );
  if (result.rowCount === 0) {
    await pineconeIndex().deleteMany([vectorId(recipeId)]);
    return { action: "deleted" };
  }

  const row = result.rows[0];
  const names = ingredientNames(row.ner, row.ingredients);
  const canonicalNames = names.map(canonicalIngredientName).filter(Boolean);
  const recipe = {
    ...row, ingredient_names: names,
    recipe_no: row.recipe_no == null ? null : Number(row.recipe_no),
    cooking_time: row.cooking_time == null ? null : String(row.cooking_time),
    servings: row.servings == null ? null : Number(row.servings),
    meal_type: toArray(row.meal_type), food_category: toArray(row.food_category),
    course_type: toArray(row.course_type), dietary_tags: toArray(row.dietary_tags),
    allergens: recipeAllergenTags(toArray(row.allergens), names),
  };
  const embeddingText = [
    recipe.title, `Cuisine: ${recipe.cuisine || ""}`, `Region: ${recipe.region || ""}`,
    `Meal type: ${recipe.meal_type.join(", ")}`, `Course: ${recipe.course_type.join(", ")}`,
    `Category: ${recipe.food_category.join(", ")}`, `Ingredients: ${names.join(", ")}`,
    `Dietary: ${recipe.dietary_tags.join(", ")}`,
  ].filter(Boolean).join(". ");
  const metadata = {};
  for (const key of ["recipe_id", "title", "cuisine", "region", "source", "cooking_time", "recipe_no", "servings"]) if (recipe[key] != null) metadata[key] = recipe[key];
  for (const key of ["ingredient_names", "meal_type", "food_category", "course_type", "dietary_tags", "allergens"]) if (recipe[key].length) metadata[key] = recipe[key];
  if (canonicalNames.length) metadata.canonical_ingredient_names = canonicalNames;
  await pineconeIndex().upsert([{ id: vectorId(recipeId), values: await getMistralEmbedding(embeddingText), metadata }]);
  return { action: "upserted" };
}
