import { Pool, PoolClient } from "pg";
import pool from "../db/neon";
import {
  CANONICAL_ALLERGENS,
  RECIPE_COURSE_TYPES,
  RECIPE_FOOD_CATEGORIES,
  RECIPE_MEAL_TYPES,
  RECOMMENDATION_DIETARY_TAGS,
} from "./recipeMetadataTaxonomy";

type Queryable = Pool | PoolClient;
type QueryResult = { rows: Record<string, any>[] };

export const recipeJsonbTextValuesSql = (column: string) => `
  CASE jsonb_typeof(${column})
    WHEN 'array' THEN ${column}
    WHEN 'string' THEN CASE
      WHEN btrim(${column} #>> '{}') = '' THEN '[]'::jsonb
      ELSE to_jsonb(ARRAY(
        SELECT btrim(value)
          FROM regexp_split_to_table(${column} #>> '{}', E'[,\\n\\r]+') AS value
         WHERE btrim(value) <> ''
      ))
    END
    WHEN 'object' THEN to_jsonb(ARRAY(SELECT key FROM jsonb_object_keys(${column}) AS key))
    ELSE '[]'::jsonb
  END`;

export const recipeJsonbHasValuesSql = (column: string) => `(
  CASE WHEN jsonb_typeof(${column}) = 'array' THEN jsonb_array_length(${column}) > 0 ELSE FALSE END
  OR (jsonb_typeof(${column}) = 'object' AND ${column} <> '{}'::jsonb)
  OR (jsonb_typeof(${column}) = 'string' AND btrim(${column} #>> '{}') <> '')
)`;

// Counts only explicit values in recipes.allergens. Ingredient text is not
// consulted here, so this distribution is a declared-warning distribution,
// not an inferred allergen analysis.
type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];
const declaredAllergenAliases: Record<string, readonly CanonicalAllergen[]> = {
  milk: ["milk"], dairy: ["milk"], lactose: ["milk"],
  egg: ["egg"], eggs: ["egg"],
  fish: ["fish"], patis: ["fish"],
  shellfish: ["shellfish"], crustacean: ["shellfish"], crustaceans: ["shellfish"],
  "tree nut": ["tree nuts"], "tree nuts": ["tree nuts"],
  peanut: ["peanuts"], peanuts: ["peanuts"],
  wheat: ["wheat"], gluten: ["wheat"],
  soy: ["soybean"], soya: ["soybean"], soybean: ["soybean"], soybeans: ["soybean"],
  sesame: ["sesame"], mustard: ["mustard"], celery: ["celery"],
  "contains dairy": ["milk"], "contains milk": ["milk"],
  "contains egg": ["egg"], "contains eggs": ["egg"],
  "contains fish": ["fish"], "contains shellfish": ["shellfish"],
  "contains tree nuts": ["tree nuts"], "contains peanuts": ["peanuts"],
  "contains wheat": ["wheat"], "contains gluten": ["wheat"],
  "contains soy": ["soybean"], "contains soybean": ["soybean"],
  "contains sesame": ["sesame"], "contains mustard": ["mustard"], "contains celery": ["celery"],
  nuts: ["tree nuts", "peanuts"], nut: ["tree nuts", "peanuts"],
  "contains nuts": ["tree nuts", "peanuts"], "contains nut": ["tree nuts", "peanuts"],
  seafood: ["fish", "shellfish"], "contains seafood": ["fish", "shellfish"],
  "soy sauce": ["wheat", "soybean"], toyo: ["wheat", "soybean"], shoyu: ["wheat", "soybean"],
  "gluten from soy sauce": ["wheat", "soybean"],
  "bagoong alamang": ["fish", "shellfish"], bagoong: ["fish", "shellfish"],
};

const normalizeAllergenLabel = (value: string) => value.trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");

const readJsonbTextValues = (value: unknown): string[] => {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(readJsonbTextValues);
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>);
  const text = String(value).trim();
  if (!text) return [];
  if (/^[\[{]/.test(text)) {
    try {
      const parsed = JSON.parse(text);
      if (parsed !== text) return readJsonbTextValues(parsed);
    } catch {
      // Keep malformed legacy text as a value for the unknown-label check.
    }
  }
  return text.split(/[,\r\n]+/).map((item) => item.trim()).filter(Boolean);
};

/** Canonicalizes explicit allergen metadata, never inferring from ingredients. */
export const normalizeDeclaredAllergenValues = (value: unknown) => [...new Set(
  readJsonbTextValues(value).flatMap((label) => declaredAllergenAliases[normalizeAllergenLabel(label)] || []),
)];

const sqlLiteral = (value: string) => `'${value.replace(/'/g, "''")}'`;
const canonicalDeclaredAllergenValuesSql = (column: string) => {
  const cases = Object.entries(declaredAllergenAliases).map(([alias, canonical]) =>
    `WHEN ${sqlLiteral(alias)} THEN ARRAY[${canonical.map(sqlLiteral).join(", ")}]::text[]`,
  ).join("\n      ");
  return `CASE lower(regexp_replace(regexp_replace(btrim(${column}), '[-_]+', ' ', 'g'), '\\s+', ' ', 'g'))\n      ${cases}\n      ELSE ARRAY[]::text[]\n    END`;
};

const sourceStatusSql = `
  SELECT 'source'::text AS dimension, COALESCE(source, '(missing)') AS value, COUNT(*)::int AS count
    FROM recipes GROUP BY source
  UNION ALL
  SELECT 'status'::text AS dimension, COALESCE(status, '(missing)') AS value, COUNT(*)::int AS count
    FROM recipes GROUP BY status
  ORDER BY dimension, count DESC, value
`;

const distributionSql = `
  WITH field_values AS (
    SELECT 'cuisine'::text AS field, recipe_id, NULLIF(btrim(cuisine), '') AS value FROM recipes
    UNION ALL SELECT 'region', recipe_id, NULLIF(btrim(region), '') FROM recipes
    UNION ALL SELECT 'meal_type', r.recipe_id, NULLIF(btrim(v.value), '')
      FROM recipes r CROSS JOIN LATERAL jsonb_array_elements_text(${recipeJsonbTextValuesSql("r.meal_type")}) AS v(value)
    UNION ALL SELECT 'food_category', r.recipe_id, NULLIF(btrim(v.value), '')
      FROM recipes r CROSS JOIN LATERAL jsonb_array_elements_text(${recipeJsonbTextValuesSql("r.food_category")}) AS v(value)
    UNION ALL SELECT 'dietary_tags', r.recipe_id, NULLIF(btrim(v.value), '')
      FROM recipes r CROSS JOIN LATERAL jsonb_array_elements_text(${recipeJsonbTextValuesSql("r.dietary_tags")}) AS v(value)
    UNION ALL SELECT 'course_type', r.recipe_id, NULLIF(btrim(v.value), '')
      FROM recipes r CROSS JOIN LATERAL jsonb_array_elements_text(${recipeJsonbTextValuesSql("r.course_type")}) AS v(value)
    UNION ALL SELECT 'allergens', r.recipe_id, NULLIF(btrim(v.value), '')
      FROM recipes r CROSS JOIN LATERAL jsonb_array_elements_text(${recipeJsonbTextValuesSql("r.allergens")}) AS v(value)
  ),
  taxonomy AS (
    SELECT DISTINCT field, recipe_id, value,
      CASE field
        WHEN 'meal_type' THEN value = ANY($1::text[])
        WHEN 'food_category' THEN value = ANY($2::text[])
        WHEN 'dietary_tags' THEN value = ANY($3::text[])
        WHEN 'course_type' THEN value = ANY($4::text[])
        WHEN 'allergens' THEN value = ANY($5::text[])
        ELSE NULL
      END AS canonical
    FROM field_values
    WHERE value IS NOT NULL
  ),
  declared_allergen_values AS (
    SELECT r.recipe_id, allergen.value AS declared_value
      FROM recipes r
      CROSS JOIN LATERAL jsonb_array_elements_text(${recipeJsonbTextValuesSql("r.allergens")}) AS allergen(value)
  ),
  canonical_declared_allergens AS (
    SELECT DISTINCT declared.recipe_id, canonical.value
      FROM declared_allergen_values declared
      CROSS JOIN LATERAL unnest(${canonicalDeclaredAllergenValuesSql("declared.declared_value")}) AS canonical(value)
  )
  SELECT 'distribution'::text AS result_type, field, value,
         COUNT(DISTINCT recipe_id)::int AS count,
         NULL::int AS canonical_values, NULL::int AS legacy_values,
         NULL::int AS records_with_legacy_values
    FROM taxonomy
   GROUP BY field, value
  UNION ALL
  SELECT 'taxonomy'::text, field, NULL::text, NULL::int,
         COUNT(*) FILTER (WHERE canonical IS TRUE)::int,
         COUNT(*) FILTER (WHERE canonical IS FALSE)::int,
         COUNT(DISTINCT recipe_id) FILTER (WHERE canonical IS FALSE)::int
    FROM taxonomy
   WHERE canonical IS NOT NULL
   GROUP BY field
  UNION ALL
  SELECT 'distribution'::text, 'declared_allergens'::text, canonical.value,
         COUNT(DISTINCT declared.recipe_id)::int,
         NULL::int, NULL::int, NULL::int
    FROM unnest($5::text[]) AS canonical(value)
    LEFT JOIN canonical_declared_allergens declared ON declared.value = canonical.value
   GROUP BY canonical.value
  ORDER BY result_type, field, count DESC NULLS LAST, value NULLS LAST
`;

const metadataSql = `
  SELECT
    COUNT(*)::int AS total,
    COUNT(*) FILTER (WHERE cuisine IS NULL OR btrim(cuisine) = '')::int AS missing_cuisine,
    COUNT(*) FILTER (WHERE region IS NULL OR btrim(region) = '')::int AS missing_region,
    COUNT(*) FILTER (WHERE NOT ${recipeJsonbHasValuesSql("ingredients")})::int AS missing_ingredients,
    COUNT(*) FILTER (WHERE instructions IS NULL OR NOT EXISTS (
      SELECT 1 FROM unnest(instructions) AS step WHERE btrim(step) <> ''
    ))::int AS missing_instructions,
    COUNT(*) FILTER (WHERE NOT ${recipeJsonbHasValuesSql("food_category")})::int AS missing_food_category,
    COUNT(*) FILTER (WHERE NOT ${recipeJsonbHasValuesSql("dietary_tags")})::int AS missing_dietary_tags,
    COUNT(*) FILTER (WHERE NOT ${recipeJsonbHasValuesSql("meal_type")})::int AS missing_meal_type,
    COUNT(*) FILTER (WHERE NOT ${recipeJsonbHasValuesSql("course_type")})::int AS missing_course_type,
    COUNT(*) FILTER (WHERE allergen_status = 'unknown')::int AS allergen_unknown,
    COUNT(*) FILTER (WHERE allergen_status = 'reviewed')::int AS allergen_reviewed,
    COUNT(*) FILTER (WHERE allergen_status NOT IN ('unknown', 'reviewed') OR allergen_status IS NULL)::int AS allergen_invalid_status,
    COUNT(*) FILTER (WHERE ${recipeJsonbHasValuesSql("allergens")})::int AS allergen_records_with_values,
    COUNT(*) FILTER (WHERE NOT ${recipeJsonbHasValuesSql("allergens")})::int AS allergen_records_without_values,
    COUNT(*) FILTER (WHERE allergen_status = 'reviewed' AND NOT ${recipeJsonbHasValuesSql("allergens")})::int AS reviewed_without_declared_allergens,
    COUNT(*) FILTER (WHERE allergen_status = 'unknown' AND ${recipeJsonbHasValuesSql("allergens")})::int AS unknown_with_stored_values,
    COUNT(*) FILTER (WHERE jsonb_typeof(ingredients) = 'array')::int AS ingredients_array,
    COUNT(*) FILTER (WHERE jsonb_typeof(ingredients) = 'string')::int AS ingredients_string,
    COUNT(*) FILTER (WHERE jsonb_typeof(ingredients) = 'object')::int AS ingredients_object,
    COUNT(*) FILTER (WHERE ingredients IS NULL)::int AS ingredients_sql_null,
    COUNT(*) FILTER (WHERE ingredients IS NOT NULL AND jsonb_typeof(ingredients) NOT IN ('array', 'string', 'object'))::int AS ingredients_other,
    COUNT(*) FILTER (WHERE jsonb_typeof(allergens) = 'array')::int AS allergens_array,
    COUNT(*) FILTER (WHERE jsonb_typeof(allergens) = 'string')::int AS allergens_string,
    COUNT(*) FILTER (WHERE jsonb_typeof(allergens) = 'object')::int AS allergens_object,
    COUNT(*) FILTER (WHERE allergens IS NULL)::int AS allergens_sql_null,
    COUNT(*) FILTER (WHERE allergens IS NOT NULL AND jsonb_typeof(allergens) NOT IN ('array', 'string', 'object'))::int AS allergens_other,
    COUNT(*) FILTER (WHERE jsonb_typeof(substitution) = 'object')::int AS substitution_object,
    COUNT(*) FILTER (WHERE jsonb_typeof(substitution) = 'array')::int AS substitution_array,
    COUNT(*) FILTER (WHERE jsonb_typeof(substitution) = 'string')::int AS substitution_string,
    COUNT(*) FILTER (WHERE substitution IS NULL)::int AS substitution_sql_null,
    COUNT(*) FILTER (WHERE substitution IS NOT NULL AND jsonb_typeof(substitution) NOT IN ('array', 'object', 'string'))::int AS substitution_other,
    COUNT(*) FILTER (WHERE jsonb_typeof(substitutions) = 'string')::int AS substitutions_string,
    COUNT(*) FILTER (WHERE jsonb_typeof(substitutions) = 'array')::int AS substitutions_array,
    COUNT(*) FILTER (WHERE jsonb_typeof(substitutions) = 'object')::int AS substitutions_object,
    COUNT(*) FILTER (WHERE substitutions IS NULL)::int AS substitutions_sql_null,
    COUNT(*) FILTER (WHERE substitutions IS NOT NULL AND jsonb_typeof(substitutions) NOT IN ('array', 'object', 'string'))::int AS substitutions_other,
    COUNT(*) FILTER (WHERE ${recipeJsonbHasValuesSql("substitution")} OR ${recipeJsonbHasValuesSql("substitutions")})::int AS substitution_either
  FROM recipes
`;

const importProviderSql = `
  SELECT s.provider AS value, COUNT(DISTINCT s.recipe_id)::int AS count
    FROM recipe_import_sources s
    JOIN recipes r ON r.recipe_id = s.recipe_id
   GROUP BY s.provider
   ORDER BY count DESC, s.provider
`;

const vectorQueueSql = `
  SELECT COUNT(*)::int AS tracked,
         COUNT(*) FILTER (WHERE completed_generation = generation)::int AS synced,
         COUNT(*) FILTER (WHERE completed_generation < generation AND attempts = 0 AND last_error IS NULL)::int AS pending,
         COUNT(*) FILTER (WHERE completed_generation < generation AND attempts > 0)::int AS retrying,
         COUNT(*) FILTER (WHERE completed_generation < generation AND locked_until > NOW())::int AS processing,
         COUNT(*) FILTER (WHERE completed_generation < generation AND last_error IS NOT NULL)::int AS with_errors,
         COUNT(*) FILTER (WHERE completed_generation < generation AND next_attempt_at <= NOW() AND (locked_until IS NULL OR locked_until <= NOW()))::int AS ready
    FROM recipe_vector_sync_jobs
`;

const countRows = (rows: Record<string, any>[], dimension: string) => rows
  .filter((row) => row.dimension === dimension)
  .map(({ value, count }) => ({ value: String(value), count: Number(count) }));

const distributionRows = (rows: Record<string, any>[], field: string) => rows
  .filter((row) => row.result_type === "distribution" && row.field === field)
  .map(({ value, count }) => ({ value: String(value), count: number(count) }));

const number = (value: unknown) => Number(value ?? 0);

export const getRecipeDatasetAnalytics = async (executor: Queryable = pool) => {
  const [countsResult, dimensionsResult, metadataResult, providerResult, queueResult] = await Promise.all([
    executor.query(sourceStatusSql) as Promise<QueryResult>,
    executor.query(distributionSql, [
      [...RECIPE_MEAL_TYPES],
      [...RECIPE_FOOD_CATEGORIES],
      [...RECOMMENDATION_DIETARY_TAGS],
      [...RECIPE_COURSE_TYPES],
      [...CANONICAL_ALLERGENS],
    ]) as Promise<QueryResult>,
    executor.query(metadataSql) as Promise<QueryResult>,
    executor.query(importProviderSql) as Promise<QueryResult>,
    executor.query(vectorQueueSql) as Promise<QueryResult>,
  ]);

  const metadataRow = metadataResult.rows[0] || {};
  const total = number(metadataRow.total);
  const fields = [
    ["cuisine", "missing_cuisine"],
    ["region", "missing_region"],
    ["ingredients", "missing_ingredients"],
    ["instructions", "missing_instructions"],
    ["foodCategory", "missing_food_category"],
    ["dietaryTags", "missing_dietary_tags"],
    ["mealType", "missing_meal_type"],
    ["courseType", "missing_course_type"],
  ] as const;
  const completeness = Object.fromEntries(fields.map(([field, missingColumn]) => {
    const missing = number(metadataRow[missingColumn]);
    return [field, { present: Math.max(0, total - missing), missing }];
  }));

  const taxonomyCompliance = Object.fromEntries(dimensionsResult.rows
    .filter((row) => row.result_type === "taxonomy")
    .map((row) => [row.field, {
      canonicalValues: number(row.canonical_values),
      legacyValues: number(row.legacy_values),
      recordsWithLegacyValues: number(row.records_with_legacy_values),
    }]));

  const formatCounts = (field: string) => ({
    array: number(metadataRow[`${field}_array`]),
    string: number(metadataRow[`${field}_string`]),
    object: number(metadataRow[`${field}_object`]),
    sqlNull: number(metadataRow[`${field}_sql_null`]),
    other: number(metadataRow[`${field}_other`]),
  });

  const queue = queueResult.rows[0] || {};
  return {
    generatedAt: new Date().toISOString(),
    totals: {
      recipes: total,
      bySource: countRows(countsResult.rows, "source"),
      byStatus: countRows(countsResult.rows, "status"),
      imported: number(providerResult.rows.reduce((sum, row) => sum + number(row.count), 0)),
      byImportProvider: providerResult.rows.map((row) => ({ provider: String(row.value), count: number(row.count) })),
    },
    distributions: {
      cuisine: distributionRows(dimensionsResult.rows, "cuisine"),
      region: distributionRows(dimensionsResult.rows, "region"),
      mealType: distributionRows(dimensionsResult.rows, "meal_type"),
      foodCategory: distributionRows(dimensionsResult.rows, "food_category"),
      dietaryTags: distributionRows(dimensionsResult.rows, "dietary_tags"),
      courseType: distributionRows(dimensionsResult.rows, "course_type"),
      declaredAllergens: distributionRows(dimensionsResult.rows, "declared_allergens"),
    },
    metadata: {
      completeness: { total, fields: completeness },
      canonicalTaxonomy: taxonomyCompliance,
      allergens: {
        reviewStatus: {
          unknown: number(metadataRow.allergen_unknown),
          reviewed: number(metadataRow.allergen_reviewed),
          invalid: number(metadataRow.allergen_invalid_status),
        },
        declarations: {
          recordsWithStoredValues: number(metadataRow.allergen_records_with_values),
          recordsWithoutStoredValues: number(metadataRow.allergen_records_without_values),
          reviewedWithoutDeclaredAllergens: number(metadataRow.reviewed_without_declared_allergens),
          unknownWithStoredValues: number(metadataRow.unknown_with_stored_values),
        },
      },
      formats: {
        ingredients: formatCounts("ingredients"),
        allergens: formatCounts("allergens"),
        substitution: {
          object: number(metadataRow.substitution_object),
          array: number(metadataRow.substitution_array),
          string: number(metadataRow.substitution_string),
          sqlNull: number(metadataRow.substitution_sql_null),
        other: number(metadataRow.substitution_other),
        },
        substitutions: {
          object: number(metadataRow.substitutions_object),
          array: number(metadataRow.substitutions_array),
        string: number(metadataRow.substitutions_string),
          sqlNull: number(metadataRow.substitutions_sql_null),
        other: number(metadataRow.substitutions_other),
        },
      },
      substitutions: {
        recordsWithEitherFormat: number(metadataRow.substitution_either),
        recordsWithoutSubstitutionData: Math.max(0, total - number(metadataRow.substitution_either)),
      },
    },
    pineconeQueueHealth: {
      label: "Recipe vector sync queue health; this does not represent total Pinecone index coverage.",
      tracked: number(queue.tracked),
      synced: number(queue.synced),
      pending: number(queue.pending),
      retrying: number(queue.retrying),
      processing: number(queue.processing),
      withErrors: number(queue.with_errors),
      ready: number(queue.ready),
    },
  };
};

export const recipeDatasetAnalyticsSqlForTests = {
  sourceStatusSql,
  distributionSql,
  metadataSql,
  importProviderSql,
  vectorQueueSql,
};
