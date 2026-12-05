// Read-only description of HAIN's eight recipe classification dimensions for
// the dashboard Taxonomy view. Values come from recipeMetadataTaxonomy.ts, which
// mirrors the Mobile Backend's recommendation filters; nothing here is editable.
import {
  CANONICAL_ALLERGENS,
  RECIPE_COURSE_TYPES,
  RECIPE_CUISINES,
  RECIPE_FOOD_CATEGORIES,
  RECIPE_MEAL_TYPES,
  RECIPE_REGIONS,
  RECOMMENDATION_DIETARY_TAGS,
} from "./recipeMetadataTaxonomy";

export type TaxonomyDimensionId =
  | "cuisine" | "region" | "ingredients" | "allergens" | "dietaryTags" | "foodCategory" | "mealType" | "courseType";

export interface TaxonomyDimension {
  id: TaxonomyDimensionId;
  label: string;
  column: string;
  cardinality: "single" | "multiple";
  vocabulary: "controlled" | "free_text";
  /** Canonical values, or null when the dimension has no controlled list. */
  values: string[] | null;
  /** How values get onto a recipe, in plain language. */
  source: string;
  safetyCritical: boolean;
}

export interface TaxonomyQualityIssue {
  dimension: TaxonomyDimensionId;
  severity: "warning";
  title: string;
  detail: string;
}

const valuesOf = (list: readonly unknown[]) =>
  list.map((entry) => (typeof entry === "string" ? entry : String((entry as { value?: unknown }).value ?? entry)));

// Island groups and administrative regions are different levels of geography.
const ISLAND_GROUPS = new Set(["Luzon", "Visayas", "Mindanao"]);

export const regionQualityIssues = (regions: readonly string[]): TaxonomyQualityIssue[] => {
  const islandGroups = regions.filter((region) => ISLAND_GROUPS.has(region));
  const administrative = regions.filter((region) => !ISLAND_GROUPS.has(region));
  if (!islandGroups.length || !administrative.length) return [];
  return [{
    dimension: "region",
    severity: "warning",
    title: "Region mixes island groups and administrative regions",
    detail: `${islandGroups.join(", ")} are island groups, while ${administrative.join(", ")} are administrative regions inside them. ` +
      "A recipe tagged Luzon and one tagged Calabarzon may describe the same place. The values are kept as they are because the mobile app filters on them; cleanup is planned separately.",
  }];
};

export const describeRecipeTaxonomy = () => {
  const regions = valuesOf(RECIPE_REGIONS);
  const dimensions: TaxonomyDimension[] = [
    {
      id: "cuisine", label: "Cuisine", column: "cuisine", cardinality: "single", vocabulary: "controlled", values: valuesOf(RECIPE_CUISINES), safetyCritical: false,
      source: "Imports map the provider's area to a cuisine only on an exact or known alias match; other areas stay blank and are kept as source evidence. AI suggestions can fill it after review.",
    },
    {
      id: "region", label: "Region", column: "region", cardinality: "single", vocabulary: "controlled", values: regions, safetyCritical: false,
      source: "Philippine region. Imported recipes leave it blank because providers do not supply it; it is set by review or approved suggestions.",
    },
    {
      id: "ingredients", label: "Ingredients", column: "ingredients", cardinality: "multiple", vocabulary: "free_text", values: null, safetyCritical: false,
      source: "Structured lines (name, quantity, unit, preparation) taken from the recipe and cleaned by AI normalization. There is no administrator-maintained ingredient list.",
    },
    {
      id: "allergens", label: "Allergens", column: "allergens", cardinality: "multiple", vocabulary: "controlled", values: valuesOf(CANONICAL_ALLERGENS), safetyCritical: true,
      source: "Safety-critical. Imports start as unknown, which never means allergen-free. Suggested allergens need System Administrator approval.",
    },
    {
      id: "dietaryTags", label: "Dietary tags", column: "dietary_tags", cardinality: "multiple", vocabulary: "controlled", values: valuesOf(RECOMMENDATION_DIETARY_TAGS), safetyCritical: false,
      source: "From explicit provider tags or diet categories (a vegan recipe is also vegetarian). Used directly by mobile recommendation filters.",
    },
    {
      id: "foodCategory", label: "Food category", column: "food_category", cardinality: "multiple", vocabulary: "controlled", values: valuesOf(RECIPE_FOOD_CATEGORIES), safetyCritical: false,
      source: "What the dish is mainly made of. A provider category is used only when it clearly matches; a provider category like Dessert or Vegetarian is not a food category.",
    },
    {
      id: "mealType", label: "Meal type", column: "meal_type", cardinality: "multiple", vocabulary: "controlled", values: valuesOf(RECIPE_MEAL_TYPES), safetyCritical: false,
      source: "When the dish is eaten. Set only from explicit evidence such as a Breakfast tag; unclear cases are left for suggestions and review.",
    },
    {
      id: "courseType", label: "Course type", column: "course_type", cardinality: "multiple", vocabulary: "controlled", values: valuesOf(RECIPE_COURSE_TYPES), safetyCritical: false,
      source: "Where the dish sits in a meal. Mapped from provider categories with a clear course meaning (Dessert, Side, Starter). Usually one value per recipe.",
    },
  ];
  return { dimensions, qualityIssues: regionQualityIssues(regions) };
};
