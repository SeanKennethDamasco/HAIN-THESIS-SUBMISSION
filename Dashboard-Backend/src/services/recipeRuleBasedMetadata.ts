import {
  CANONICAL_ALLERGENS,
  normalizeCuisineFromSourceArea,
  normalizeCourseTypeFromSourceCategory,
  RECIPE_CUISINES,
  RECIPE_COURSE_TYPES,
  RECIPE_REGIONS,
} from "./recipeMetadataTaxonomy";
import { MetadataSuggestion, MetadataSuggestionEvidence, validateMetadataSuggestion } from "./recipeMetadataSuggestions";

export interface RuleBasedRecipeInput {
  title?: unknown;
  ingredients?: unknown;
  instructions?: unknown;
  sourceCategory?: unknown;
  sourceTags?: unknown;
  sourceArea?: unknown;
  cuisine?: unknown;
  region?: unknown;
  dietary_tags?: unknown;
  meal_type?: unknown;
  course_type?: unknown;
  food_category?: unknown;
  allergens?: unknown;
  allergen_status?: unknown;
}

const textFields = ["cuisine", "region"] as const;
const arrayFields = ["dietary_tags", "meal_type", "food_category", "course_type", "allergens"] as const;

const normalizeWords = (value: string) => value
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");

const aliases: Record<string, string> = {
  "bawang": "garlic", "bawang puti": "garlic", "sibuyas": "onion", "sibuyas pula": "red onion",
  "sibuyas bombay": "onion", "kamatis": "tomato", "talong": "eggplant", "patatas": "potato",
  "kamote": "sweet potato", "kalabasa": "squash", "upo": "bottle gourd", "sayote": "chayote",
  "ampalaya": "bitter melon", "okra": "okra", "kangkong": "water spinach", "pechay": "bok choy",
  "repolyo": "cabbage", "sitaw": "yardlong bean", "monggo": "mung bean", "munggo": "mung bean",
  "mais": "corn", "bigas": "rice", "kanin": "cooked rice", "malagkit": "glutinous rice",
  "saging": "banana", "mangga": "mango", "pinya": "pineapple", "langka": "jackfruit",
  "buko": "young coconut", "niyog": "coconut", "luya": "ginger", "luyang dilaw": "turmeric",
  "sili": "chili pepper", "paminta": "black pepper", "kalamansi": "calamansi", "dayap": "lime",
  "gatas": "milk", "keso": "cheese", "mantikilya": "butter", "itlog": "egg", "itlog ng manok": "chicken egg",
  "isda": "fish", "bangus": "milkfish", "tilapia": "tilapia", "tuyo": "dried fish", "dilis": "anchovy",
  "patis": "fish sauce", "hipon": "shrimp", "sugpo": "prawn", "alimango": "mud crab", "alimasag": "blue crab",
  "talaba": "oyster", "tahong": "mussel", "kasuy": "cashew", "mani": "peanut", "trigo": "wheat",
  "harina": "wheat flour", "tokwa": "tofu", "taho": "soy pudding", "toyo": "soy sauce",
  "linga": "sesame", "mustasa": "mustard greens", "kintsay": "celery",
};
const aliasEntries = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length);

export const normalizeRecipeIngredientName = (value: string): string => {
  const normalized = normalizeWords(value);
  const exact = aliases[normalized];
  if (exact) return exact;
  let result = normalized;
  for (const [alias, canonical] of aliasEntries) {
    const pattern = new RegExp(`(^| )${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?= |$)`, "g");
    result = result.replace(pattern, (_match, prefix: string) => `${prefix}${canonical}`);
  }
  return result;
};

const parseJson = (value: string): unknown => {
  const trimmed = value.trim();
  if (!trimmed || !/^[\[{]/.test(trimmed)) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
};

export const extractRecipeIngredientNames = (value: unknown): string[] => {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap((item) => extractRecipeIngredientNames(item)).slice(0, 100);
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const name = record.name ?? record.ingredient ?? record.item ?? record.ingredient_name;
    if (typeof name === "string" && name.trim()) return [name.trim().slice(0, 200)];
    return Object.entries(record).flatMap(([key, child]) => {
      if (/^(amount|unit|quantity|preparation|prep|notes)$/i.test(key)) return [];
      if (typeof child === "string" && /^(true|1)$/i.test(child.trim())) return [key];
      if (child === true) return [key];
      if (child && typeof child === "object") return extractRecipeIngredientNames(child).length ? extractRecipeIngredientNames(child) : [key];
      return [];
    }).slice(0, 100);
  }
  if (typeof value !== "string") return [];
  const parsed = parseJson(value);
  if (parsed !== null) return extractRecipeIngredientNames(parsed);
  return value.split(/[\n;,]+/).map((item) => item.trim()).filter(Boolean).slice(0, 100);
};

interface AllergenRule { allergen: (typeof CANONICAL_ALLERGENS)[number]; aliases: string[]; }
const allergenRules: AllergenRule[] = [
  { allergen: "milk", aliases: ["milk", "dairy", "gatas", "cheese", "keso", "butter", "mantikilya", "cream", "yogurt", "condensed milk", "evaporated milk"] },
  { allergen: "egg", aliases: ["egg", "eggs", "itlog", "chicken egg", "duck egg"] },
  { allergen: "fish", aliases: ["fish", "isda", "milkfish", "bangus", "tilapia", "salmon", "tuna", "sardine", "anchovy", "dried fish", "tuyo", "dilis", "fish sauce", "patis"] },
  { allergen: "shellfish", aliases: ["shellfish", "shrimp", "hipon", "prawn", "sugpo", "crab", "mud crab", "alimango", "blue crab", "alimasag", "lobster", "oyster", "talaba", "mussel", "tahong", "clam", "scallop"] },
  { allergen: "tree nuts", aliases: ["tree nut", "almond", "cashew", "kasuy", "walnut", "pistachio", "pecan", "hazelnut", "macadamia"] },
  { allergen: "peanuts", aliases: ["peanut", "peanuts", "mani", "groundnut"] },
  { allergen: "wheat", aliases: ["wheat", "trigo", "wheat flour", "all purpose flour", "bread flour", "harina", "semolina", "pandesal", "bread", "tinapay"] },
  { allergen: "soybean", aliases: ["soy", "soya", "soybean", "soybeans", "tofu", "tokwa", "soy pudding", "taho", "soy sauce", "toyo", "miso", "tempeh"] },
  { allergen: "sesame", aliases: ["sesame", "sesame seed", "sesame oil", "tahini", "linga"] },
  { allergen: "mustard", aliases: ["mustard", "mustard seed", "mustard greens", "mustasa"] },
  { allergen: "celery", aliases: ["celery", "celery seed", "kintsay"] },
];
const categoryRules: Array<{ category: string; aliases: string[] }> = [
  { category: "Protein", aliases: ["pork", "baboy", "chicken", "manok", "beef", "baka", "lamb", "goat", "kambing", "meat"] },
  { category: "Seafood", aliases: allergenRules.filter((rule) => rule.allergen === "fish" || rule.allergen === "shellfish").flatMap((rule) => rule.aliases) },
  { category: "Egg", aliases: allergenRules.find((rule) => rule.allergen === "egg")!.aliases },
  { category: "Dairy", aliases: allergenRules.find((rule) => rule.allergen === "milk")!.aliases },
  { category: "Nuts", aliases: [...allergenRules.find((rule) => rule.allergen === "tree nuts")!.aliases, ...allergenRules.find((rule) => rule.allergen === "peanuts")!.aliases] },
  { category: "Legumes", aliases: ["bean", "beans", "mung bean", "monggo", "munggo", "lentil", "chickpea", "garbanzo", "peanut", "mani", "yardlong bean", "sitaw", "soybean", "soy", "tofu", "tokwa"] },
  { category: "Rice", aliases: ["rice", "bigas", "kanin", "glutinous rice", "malagkit"] },
  { category: "Rice Cake", aliases: ["rice cake", "puto", "bibingka", "suman", "kakanin"] },
  { category: "Bread", aliases: ["bread", "pandesal", "tinapay"] },
  { category: "Noodles", aliases: ["noodle", "noodles", "bihon", "pancit", "sotanghon", "misua", "ramen"] },
  { category: "Pasta", aliases: ["pasta", "spaghetti", "macaroni", "penne", "linguine"] },
  { category: "Vegetable", aliases: ["vegetable", "kangkong", "water spinach", "spinach", "cabbage", "repolyo", "eggplant", "talong", "potato", "patatas", "squash", "kalabasa", "chayote", "sayote", "bitter melon", "ampalaya", "okra", "bok choy", "pechay", "tomato", "kamatis", "onion", "sibuyas", "garlic", "bawang", "yardlong bean", "sitaw", "celery", "kintsay", "mustard greens", "mustasa"] },
  { category: "Fruit", aliases: ["fruit", "banana", "saging", "mango", "mangga", "pineapple", "pinya", "jackfruit", "langka", "calamansi", "kalamansi", "lime", "dayap"] },
  { category: "Grain", aliases: ["grain", "oat", "oats", "barley", "corn", "mais", "quinoa", "wheat", "trigo", "flour", "harina"] },
  { category: "Condiment", aliases: ["soy sauce", "toyo", "fish sauce", "patis", "vinegar", "suka", "salt", "asin", "sugar", "sugarcane"] },
  { category: "Beverage", aliases: ["coffee", "kape", "tea", "juice", "cocoa", "chocolate drink"] },
];

const cuisineRules: Array<{ value: (typeof RECIPE_CUISINES)[number]; aliases: string[] }> = [
  { value: "Filipino", aliases: ["filipino", "pilipino", "pinoy", "filipino style", "lutong pinoy", "adobo", "sinigang", "pinakbet", "pancit", "kare kare", "sisig", "lumpia", "lechon", "halo halo"] },
  { value: "Chinese", aliases: ["chinese", "sichuan", "cantonese", "szechuan"] },
  { value: "Japanese", aliases: ["japanese", "japan"] },
  { value: "Korean", aliases: ["korean", "korea"] },
  { value: "Thai", aliases: ["thai", "thailand"] },
  { value: "Vietnamese", aliases: ["vietnamese", "vietnam"] },
  { value: "Indian", aliases: ["indian", "india"] },
  { value: "Italian", aliases: ["italian", "italy"] },
  { value: "Mexican", aliases: ["mexican", "mexico"] },
  { value: "Spanish", aliases: ["spanish", "spain"] },
  { value: "American", aliases: ["american", "united states"] },
  { value: "French", aliases: ["french", "france"] },
  { value: "British", aliases: ["british", "english", "england", "scottish", "scotland"] },
  { value: "Canadian", aliases: ["canadian", "canada"] },
  { value: "Croatian", aliases: ["croatian", "croatia"] },
  { value: "Dutch", aliases: ["dutch", "netherlands"] },
  { value: "Egyptian", aliases: ["egyptian", "egypt"] },
  { value: "Greek", aliases: ["greek", "greece"] },
  { value: "Irish", aliases: ["irish", "ireland"] },
  { value: "Jamaican", aliases: ["jamaican", "jamaica"] },
  { value: "Kenyan", aliases: ["kenyan", "kenya"] },
  { value: "Malaysian", aliases: ["malaysian", "malaysia"] },
  { value: "Moroccan", aliases: ["moroccan", "morocco"] },
  { value: "Polish", aliases: ["polish", "poland"] },
  { value: "Portuguese", aliases: ["portuguese", "portugal"] },
  { value: "Russian", aliases: ["russian", "russia"] },
  { value: "Tunisian", aliases: ["tunisian", "tunisia"] },
  { value: "Turkish", aliases: ["turkish", "turkey"] },
  { value: "Ukrainian", aliases: ["ukrainian", "ukraine"] },
];
const cuisineNameCollisions: Record<string, string[]> = {
  French: ["french toast"],
  British: ["english muffin"],
};
const regionRules: Array<{ value: (typeof RECIPE_REGIONS)[number]; aliases: string[] }> = [
  { value: "Ilocos Region", aliases: ["ilocos", "ilocano", "vigan"] },
  { value: "Bicol Region", aliases: ["bicol", "bicolano", "bicolana"] },
  { value: "Central Luzon", aliases: ["central luzon", "pampanga", "kapampangan"] },
  { value: "Central Visayas", aliases: ["cebu", "cebuano", "sugbo"] },
  { value: "Western Visayas", aliases: ["iloilo", "ilonggo", "hiligaynon"] },
  { value: "Calabarzon", aliases: ["calabarzon", "cavite", "laguna", "batangas", "batangueño", "batangueno", "taal"] },
  { value: "Davao Region", aliases: ["davao"] },
  { value: "Visayas", aliases: ["visayan", "visayas"] },
  { value: "Mindanao", aliases: ["mindanao"] },
  { value: "Luzon", aliases: ["luzon"] },
];
const courseRules: Array<{ value: (typeof RECIPE_COURSE_TYPES)[number]; aliases: string[] }> = [
  { value: "Appetizer", aliases: ["appetizer", "starter", "hors d oeuvres"] },
  { value: "Starch", aliases: ["starch course"] },
  { value: "Main Course", aliases: ["main course", "entree"] },
  { value: "Side Course", aliases: ["side course", "side dish"] },
  { value: "Palate Cleanser", aliases: ["palate cleanser"] },
  { value: "Dessert", aliases: ["dessert", "halo halo", "leche flan", "buko pandan", "ube halaya"] },
  { value: "Soup", aliases: ["soup", "sinigang", "tinola", "bulalo", "nilaga"] },
  { value: "Salad", aliases: ["salad"] },
  { value: "Main Course", aliases: ["adobo", "kare kare"] },
];
const mealRules = [
  { value: "All Day", aliases: ["all day"] },
  { value: "Midnight Snack", aliases: ["midnight snack", "late night snack"] },
  { value: "Breakfast", aliases: ["breakfast", "almusal"] },
  { value: "Brunch", aliases: ["brunch"] },
  { value: "Lunch", aliases: ["lunch", "tanghalian"] },
  { value: "Dinner", aliases: ["dinner", "supper", "hapunan"] },
  { value: "Snack", aliases: ["snack", "merienda"] },
];
const explicitDietRules = [
  { value: "Vegetarian", aliases: ["vegetarian"] }, { value: "Vegan", aliases: ["vegan"] },
  { value: "Low-Carb", aliases: ["low carb", "low-carb"] }, { value: "Dairy-Free", aliases: ["dairy free", "dairy-free"] },
  { value: "Soy-Free", aliases: ["soy free", "soy-free"] }, { value: "Gluten-Free", aliases: ["gluten free", "gluten-free"] },
  { value: "Pescatarian", aliases: ["pescatarian"] }, { value: "Halal", aliases: ["halal"] },
];

const matchesPhrase = (haystack: string, phrase: string) => ` ${normalizeWords(haystack)} `.includes(` ${normalizeWords(phrase)} `);
const ingredientMatches = (ingredients: string[], aliasesToMatch: string[]) => {
  const found = new Map<string, string>();
  for (const ingredient of ingredients) {
    const normalized = normalizeRecipeIngredientName(ingredient);
    for (const alias of aliasesToMatch) if (matchesPhrase(normalized, alias)) found.set(normalized, ingredient);
  }
  return [...found.values()];
};
const explicitlyFreeFrom = (ingredient: string, allergen: AllergenRule["allergen"]) => {
  const normalized = normalizeWords(ingredient);
  const claims: Record<AllergenRule["allergen"], string[]> = {
    milk: ["milk free", "dairy free", "free from milk", "free from dairy"],
    egg: ["egg free", "free from egg"], fish: ["fish free", "free from fish"],
    shellfish: ["shellfish free", "free from shellfish"],
    "tree nuts": ["tree nut free", "nut free", "free from tree nuts", "free from nuts"],
    peanuts: ["peanut free", "nut free", "free from peanuts", "free from nuts"], wheat: ["wheat free", "gluten free", "free from wheat", "free from gluten"],
    soybean: ["soy free", "soya free", "free from soy", "free from soya"],
    sesame: ["sesame free", "free from sesame"], mustard: ["mustard free", "free from mustard"],
    celery: ["celery free", "free from celery"],
  };
  return claims[allergen].some((claim) => matchesPhrase(normalized, claim));
};
const textList = (value: unknown): string[] => {
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && Boolean(item.trim()));
  return [];
};
const textSources = (recipe: RuleBasedRecipeInput) => {
  const parsedInstructions = typeof recipe.instructions === "string" ? parseJson(recipe.instructions) : null;
  const instructions = typeof recipe.instructions === "string"
    ? (parsedInstructions === null ? [recipe.instructions] : textList(parsedInstructions))
    : textList(recipe.instructions);
  const identitySources = [
    ...(typeof recipe.title === "string" ? [recipe.title] : []),
    ...instructions,
    ...textList(recipe.sourceCategory),
    ...textList(recipe.sourceTags),
  ];
  const classificationSources = [
    ...(typeof recipe.title === "string" ? [recipe.title] : []),
    ...textList(recipe.sourceCategory),
    ...textList(recipe.sourceTags),
  ];
  const withoutArea = [
    ...(typeof recipe.title === "string" ? [recipe.title] : []),
    ...extractRecipeIngredientNames(recipe.ingredients),
    ...instructions,
    ...textList(recipe.sourceCategory),
    ...textList(recipe.sourceTags),
  ];
  return { all: withoutArea, identity: identitySources, classification: classificationSources };
};
const firstTextEvidence = (sources: string[], aliasesToMatch: string[]) => {
  for (const source of sources) for (const alias of aliasesToMatch) {
    if (matchesPhrase(source, alias)) return source.trim().slice(0, 500);
  }
  return undefined;
};
const hasNegatedClaim = (source: string, aliasesToMatch: string[]) => aliasesToMatch.some((alias) => {
  const normalized = normalizeWords(source);
  const phrase = normalizeWords(alias);
  const index = normalized.indexOf(phrase);
  if (index < 0) return false;
  const preceding = normalized.slice(Math.max(0, index - 64), index);
  return /(?:^|\s)(?:not|no|never|without|non|isnt)(?:\s+\w+){0,6}\s*$/u.test(preceding);
});
const hasPositiveClaim = (source: string, aliasesToMatch: string[]) =>
  aliasesToMatch.some((alias) => matchesPhrase(source, alias)) && !hasNegatedClaim(source, aliasesToMatch);
const isMissing = (value: unknown) => value === null || value === undefined || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && value.length === 0) || (typeof value === "object" && !Array.isArray(value) && Object.keys(value as object).length === 0);
const addArraySuggestion = (suggestions: MetadataSuggestion, evidence: MetadataSuggestionEvidence, field: string, values: string[], reasoning: string, quotes: string[]) => {
  if (!values.length) return;
  suggestions[field] = [...new Set(values)];
  evidence[field] = { reasoning, evidence: [...new Set(quotes)].slice(0, 10) };
};

export const suggestRecipeMetadataFromRules = (recipe: RuleBasedRecipeInput) => {
  const ingredients = extractRecipeIngredientNames(recipe.ingredients);
  const { all: sources, identity: identitySources, classification: classificationSources } = textSources(recipe);
  const suggestions: MetadataSuggestion = {};
  const evidence: MetadataSuggestionEvidence = {};

  if (isMissing(recipe.allergens) && recipe.allergen_status !== "reviewed") {
    const warnings = allergenRules.flatMap((rule) => {
      const matched = ingredients.filter((ingredient) => !explicitlyFreeFrom(ingredient, rule.allergen))
        .flatMap((ingredient) => ingredientMatches([ingredient], rule.aliases));
      return matched.length ? [{ value: rule.allergen, matched }] : [];
    });
    addArraySuggestion(suggestions, evidence, "allergens", warnings.map((warning) => warning.value),
      "Possible allergen warnings matched explicit ingredient names. This is an unverified suggestion, not a safety determination.",
      warnings.flatMap((warning) => warning.matched.map((name) => `${name} → possible ${warning.value} allergen`)));
  }

  if (isMissing(recipe.food_category)) {
    const matched = categoryRules.flatMap((rule) => {
      const names = ingredientMatches(ingredients, rule.aliases);
      return names.length ? [{ category: rule.category, names }] : [];
    });
    addArraySuggestion(suggestions, evidence, "food_category", matched.map((item) => item.category),
      "Food categories were matched to named ingredients using the local alias dictionary.",
      matched.flatMap((item) => item.names.map((name) => `${name} supports ${item.category}`)));
  }

  if (isMissing(recipe.meal_type)) {
    const matched = mealRules.filter((rule) => sources.some((source) => rule.aliases.some((alias) => matchesPhrase(source, alias))));
    if (matched.length === 1) {
      const quote = firstTextEvidence(sources, matched[0].aliases)!;
      addArraySuggestion(suggestions, evidence, "meal_type", [matched[0].value], "The recipe title, named ingredients, instructions, source category, or source tags explicitly identify one meal occasion.", [quote]);
    }
  }

  if (isMissing(recipe.course_type)) {
    const sourceCategories = textList(recipe.sourceCategory);
    const explicitSourceCourses = sourceCategories.flatMap((category) => {
      const course = normalizeCourseTypeFromSourceCategory(category);
      return course ? [course] : [];
    });
    const textMatched = courseRules.filter((rule) => classificationSources.some((source) => rule.aliases.some((alias) => matchesPhrase(source, alias))));
    const matches = [...new Set([...explicitSourceCourses, ...textMatched.map((rule) => rule.value)])];
    if (matches.length === 1) {
      const course = matches[0];
      const quote = explicitSourceCourses.includes(course)
        ? sourceCategories.find((category) => normalizeCourseTypeFromSourceCategory(category) === course)!
        : firstTextEvidence(classificationSources, courseRules.filter((rule) => rule.value === course).flatMap((rule) => rule.aliases));
      if (quote) addArraySuggestion(suggestions, evidence, "course_type", [course],
        "Course type is supported by an explicit source category or an unambiguous dish/course name in the recipe title, instructions, or source tags.", [quote]);
    }
  }

  if (isMissing(recipe.dietary_tags)) {
    const matched = explicitDietRules.filter((rule) => identitySources.some((source) => rule.aliases.some((alias) => matchesPhrase(source, alias))));
    const positive = matched.filter((rule) =>
      identitySources.some((source) => hasPositiveClaim(source, rule.aliases))
      && !identitySources.some((source) => hasNegatedClaim(source, rule.aliases)));
    if (positive.length) addArraySuggestion(suggestions, evidence, "dietary_tags", positive.map((rule) => rule.value),
      "These tags are explicitly stated in recipe text or source metadata and have not been independently verified. Absence of an ingredient was not used as evidence.",
      positive.map((rule) => firstTextEvidence(identitySources, rule.aliases)!).filter(Boolean));
  }

  if (isMissing(recipe.cuisine)) {
    const title = typeof recipe.title === "string" ? normalizeWords(recipe.title) : "";
    const sourceArea = typeof recipe.sourceArea === "string" ? recipe.sourceArea : null;
    const areaCuisine = normalizeCuisineFromSourceArea(sourceArea);
    const matched = cuisineRules.filter((rule) =>
      !((cuisineNameCollisions[rule.value] || []).some((name) => matchesPhrase(title, name)))
      && classificationSources.some((source) => rule.aliases.some((alias) => matchesPhrase(source, alias))));
    const cuisines = [...new Set([...matched.map((rule) => rule.value), ...(areaCuisine ? [areaCuisine] : [])])];
    if (cuisines.length === 1) {
      const cuisine = cuisines[0];
      const quote = areaCuisine === cuisine && sourceArea
        ? sourceArea
        : firstTextEvidence(classificationSources, cuisineRules.filter((rule) => rule.value === cuisine).flatMap((rule) => rule.aliases));
      if (quote) {
        suggestions.cuisine = cuisine;
        evidence.cuisine = { reasoning: areaCuisine === cuisine && sourceArea
          ? "TheMealDB source area exactly maps to a supported canonical cuisine; the raw area is retained as evidence."
          : "Cuisine is explicitly named by a supported dish or cuisine label in the recipe title, source category, or source tags.", evidence: [quote] };
      }
    }
  }

  if (isMissing(recipe.region)) {
    const matched = regionRules.filter((rule) => classificationSources.some((source) => rule.aliases.some((alias) => matchesPhrase(source, alias))));
    if (matched.length === 1) {
      suggestions.region = matched[0].value;
      evidence.region = { reasoning: "Region is explicitly named in the recipe title, source category, or source tags; TheMealDB area is not treated as a region.", evidence: [firstTextEvidence(classificationSources, matched[0].aliases)!] };
    }
  }

  return { suggestions: Object.keys(suggestions).length ? validateMetadataSuggestion(suggestions) : {}, evidence };
};
