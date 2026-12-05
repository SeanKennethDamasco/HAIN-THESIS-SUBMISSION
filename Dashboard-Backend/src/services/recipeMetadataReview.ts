import { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import { normalizeString } from "../security";
import {
  CANONICAL_ALLERGENS,
  RECIPE_COURSE_TYPES,
  RECIPE_FOOD_CATEGORIES,
  RECIPE_MEAL_TYPES,
  RECOMMENDATION_DIETARY_TAGS,
} from "./recipeMetadataTaxonomy";
import { recipeJsonbHasValuesSql, recipeJsonbTextValuesSql } from "./recipeDatasetAnalytics";

type Queryable = Pool | PoolClient;
type ReviewMissingField = "cuisine" | "region" | "dietary_tags" | "meal_type" | "food_category" | "ingredients" | "instructions" | "course_type" | "allergens";
type ReviewNoncanonicalField = "dietary_tags" | "allergens" | "food_category" | "meal_type" | "course_type";

export interface RecipeMetadataReviewFilters {
  page: number;
  limit: number;
  search?: string;
  missing?: ReviewMissingField[];
  noncanonical?: ReviewNoncanonicalField[];
  allergenStatus?: "unknown" | "reviewed";
  legacyIngredients?: boolean;
  imported?: boolean;
  source?: string;
  provider?: string;
}

const missingFields = new Set<ReviewMissingField>([
  "cuisine", "region", "dietary_tags", "meal_type", "food_category", "ingredients", "instructions", "course_type", "allergens",
]);
const noncanonicalFields = new Set<ReviewNoncanonicalField>(["dietary_tags", "allergens", "food_category", "meal_type", "course_type"]);
const canonicalValues: Record<ReviewNoncanonicalField, readonly string[]> = {
  dietary_tags: RECOMMENDATION_DIETARY_TAGS,
  allergens: CANONICAL_ALLERGENS,
  food_category: RECIPE_FOOD_CATEGORIES,
  meal_type: RECIPE_MEAL_TYPES,
  course_type: RECIPE_COURSE_TYPES,
};

const csvValues = (value: unknown, label: string) => {
  if (value === undefined || value === null || value === "") return [] as string[];
  if (typeof value !== "string") throw new Error(`${label} must be a comma-separated string.`);
  return [...new Set(value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean))];
};

const parseBoolean = (value: unknown, label: string): boolean | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new Error(`${label} must be true or false.`);
};

export const parseRecipeMetadataReviewFilters = (query: Record<string, unknown>): RecipeMetadataReviewFilters => {
  const parseFieldFilter = <T extends string>(value: unknown, allowed: Set<T>, label: string) => {
    const parsed = csvValues(value, label);
    const invalid = parsed.find((field) => !allowed.has(field as T));
    if (invalid) throw new Error(`Unsupported ${label} field: ${invalid}.`);
    return parsed as T[];
  };
  const rawAllergenStatus = normalizeString(query.allergen_status).toLowerCase();
  if (rawAllergenStatus && rawAllergenStatus !== "unknown" && rawAllergenStatus !== "reviewed") {
    throw new Error("allergen_status must be unknown or reviewed.");
  }

  return {
    page: Number.isInteger(Number(query.page)) ? Math.max(1, Math.min(Number(query.page), 100_000)) : 1,
    limit: Number.isInteger(Number(query.limit)) ? Math.max(1, Math.min(Number(query.limit), 100)) : 25,
    search: normalizeString(query.search).slice(0, 200) || undefined,
    missing: parseFieldFilter(query.missing, missingFields, "missing"),
    noncanonical: parseFieldFilter(query.noncanonical, noncanonicalFields, "noncanonical"),
    allergenStatus: rawAllergenStatus as RecipeMetadataReviewFilters["allergenStatus"],
    legacyIngredients: parseBoolean(query.legacy_ingredients, "legacy_ingredients"),
    imported: parseBoolean(query.imported, "imported"),
    source: normalizeString(query.source).slice(0, 100) || undefined,
    provider: normalizeString(query.provider).slice(0, 50) || undefined,
  };
};

const missingExpression = (field: ReviewMissingField) => {
  switch (field) {
    case "cuisine": return "(r.cuisine IS NULL OR btrim(r.cuisine) = '')";
    case "region": return "(r.region IS NULL OR btrim(r.region) = '')";
    case "instructions": return "(r.instructions IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(r.instructions) AS step WHERE btrim(step) <> ''))";
    case "allergens": return `NOT ${recipeJsonbHasValuesSql("r.allergens")}`;
    case "dietary_tags":
    case "meal_type":
    case "food_category":
    case "ingredients":
    case "course_type":
      return `NOT ${recipeJsonbHasValuesSql(`r.${field}`)}`;
  }
};

const noncanonicalExpression = (field: ReviewNoncanonicalField, index: number) =>
  `EXISTS (
     SELECT 1
       FROM jsonb_array_elements_text(${recipeJsonbTextValuesSql(`r.${field}`)}) AS metadata_value(value)
      WHERE btrim(metadata_value.value) <> ''
        AND NOT (btrim(metadata_value.value) = ANY($${index}::text[]))
   )`;

export const buildRecipeMetadataReviewWhere = (filters: RecipeMetadataReviewFilters) => {
  const clauses: string[] = [];
  const values: unknown[] = [];
  const addValue = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };

  if (filters.missing?.length) {
    clauses.push(`(${filters.missing.map(missingExpression).join(" OR ")})`);
  }
  for (const field of filters.noncanonical || []) {
    const parameterIndex = values.length + 1;
    addValue([...canonicalValues[field]]);
    clauses.push(noncanonicalExpression(field, parameterIndex));
  }
  if (filters.allergenStatus) clauses.push(`r.allergen_status = ${addValue(filters.allergenStatus)}`);
  if (filters.legacyIngredients) clauses.push("(r.ingredients IS NOT NULL AND jsonb_typeof(r.ingredients) <> 'array')");
  if (filters.imported === true) clauses.push("EXISTS (SELECT 1 FROM recipe_import_sources imported WHERE imported.recipe_id = r.recipe_id)");
  if (filters.imported === false) clauses.push("NOT EXISTS (SELECT 1 FROM recipe_import_sources imported WHERE imported.recipe_id = r.recipe_id)");
  if (filters.source) clauses.push(`LOWER(COALESCE(r.source, '')) = LOWER(${addValue(filters.source)})`);
  if (filters.provider) clauses.push(`EXISTS (
    SELECT 1 FROM recipe_import_sources provider_source
     WHERE provider_source.recipe_id = r.recipe_id
       AND LOWER(provider_source.provider) = LOWER(${addValue(filters.provider)})
  )`);
  if (filters.search) {
    const placeholder = addValue(`%${filters.search}%`);
    clauses.push(`(
      COALESCE(r.title, '') ILIKE ${placeholder}
      OR r.recipe_id::text ILIKE ${placeholder}
      OR COALESCE(r.source, '') ILIKE ${placeholder}
      OR COALESCE(r.cuisine, '') ILIKE ${placeholder}
      OR COALESCE(r.region, '') ILIKE ${placeholder}
      OR EXISTS (
        SELECT 1 FROM recipe_import_sources search_source
         WHERE search_source.recipe_id = r.recipe_id
           AND search_source.external_recipe_id ILIKE ${placeholder}
      )
    )`);
  }

  return { whereSql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", values };
};

const parsePossibleJson = (value: string): unknown => {
  const trimmed = value.trim();
  if (!trimmed || !/^[\[{]/.test(trimmed)) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
};

export const normalizeReviewMetadataValues = (value: unknown): string[] => {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(normalizeReviewMetadataValues);
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>);
  const raw = String(value).trim();
  if (!raw) return [];
  const parsed = parsePossibleJson(raw);
  if (parsed !== null) return normalizeReviewMetadataValues(parsed);
  return raw.split(/[,\r\n]+/).map((item) => item.trim()).filter(Boolean);
};

const hasText = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const hasValues = (value: unknown) => normalizeReviewMetadataValues(value).length > 0;

const jsonFormat = (value: unknown) => {
  if (value === null || value === undefined) return "sql_null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "string") return "string";
  if (typeof value === "object") return "object";
  return "other";
};

const qualityFlags = (recipe: Record<string, any>) => {
  const checks: Array<[ReviewMissingField, boolean]> = [
    ["cuisine", hasText(recipe.cuisine)],
    ["region", hasText(recipe.region)],
    ["dietary_tags", hasValues(recipe.dietary_tags)],
    ["meal_type", hasValues(recipe.meal_type)],
    ["food_category", hasValues(recipe.food_category)],
    ["ingredients", hasValues(recipe.ingredients)],
    ["instructions", hasValues(recipe.instructions)],
    ["course_type", hasValues(recipe.course_type)],
  ];
  const noncanonicalValues = Object.fromEntries((Object.keys(canonicalValues) as ReviewNoncanonicalField[]).map((field) => {
    const canonicalSet = new Set(canonicalValues[field]);
    const values = normalizeReviewMetadataValues(recipe[field]);
    return [field, [...new Set(values.filter((value) => !canonicalSet.has(value)))]];
  }));
  const allergenDeclarationsMissing = !hasValues(recipe.allergens);

  return {
    missingFields: checks.filter(([, present]) => !present).map(([field]) => field),
    noncanonicalValues,
    allergenReviewStatusUnknown: recipe.allergen_status === "unknown",
    allergenDeclarationsMissing,
    // An empty declaration is not evidence that a recipe is allergen-free.
    allergenValuesUnverified: recipe.allergen_status !== "reviewed" && !allergenDeclarationsMissing,
    legacyIngredientFormat: jsonFormat(recipe.ingredients) !== "array" && recipe.ingredients !== null && recipe.ingredients !== undefined,
    ingredientFormat: jsonFormat(recipe.ingredients),
  };
};

export const getRecipeMetadataReview = async (filters: RecipeMetadataReviewFilters, executor: Queryable = pool) => {
  const { whereSql, values } = buildRecipeMetadataReviewWhere(filters);
  const offset = (filters.page - 1) * filters.limit;
  const [countResult, recipeResult] = await Promise.all([
    executor.query(`SELECT COUNT(*)::int AS total FROM recipes r ${whereSql}`, values),
    executor.query(`
      SELECT r.recipe_id, r.title, r.source, r.status, r.cuisine, r.region,
             r.dietary_tags, r.meal_type, r.food_category, r.course_type,
             r.allergens, r.allergen_status, r.ingredients, r.instructions,
             (SELECT string_agg(DISTINCT s.provider, ', ' ORDER BY s.provider)
                FROM recipe_import_sources s WHERE s.recipe_id = r.recipe_id) AS import_providers,
             (SELECT string_agg(s.external_recipe_id, ', ' ORDER BY s.provider, s.external_recipe_id)
                FROM recipe_import_sources s WHERE s.recipe_id = r.recipe_id) AS external_recipe_ids
        FROM recipes r
        ${whereSql}
       ORDER BY r.created_at DESC NULLS LAST, r.recipe_id
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}
    `, [...values, filters.limit, offset]),
  ]);
  const total = Number(countResult.rows[0]?.total ?? 0);
  const recipes = recipeResult.rows.map((recipe) => ({
    ...recipe,
    qualityFlags: qualityFlags(recipe),
  }));
  return {
    recipes,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

export const recipeMetadataReviewSqlForTests = {
  missingExpression,
  noncanonicalExpression,
};
