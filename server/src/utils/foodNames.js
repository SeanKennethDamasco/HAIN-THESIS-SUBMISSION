import { query } from "../../db.js";
import { normalizeIngredients } from "./recipeIngredients.js";
import { BLOCKED_WORDS, containsBlockedWord } from "./blockedWords.js";
import { TAGALOG_TO_ENGLISH } from "./tagalogIngredients.js";
import { levenshtein } from "./ingredientMatch.js";

/**
 * Checks that a pantry ingredient name is a real, clean, single food name.
 * Mirrored in mobile/src/utils/ingredientName.ts (same rules and messages)
 * so the app can warn instantly; this server check has the final say.
 *
 * "Is it food?" uses a vocabulary built from every ingredient name in the
 * HAIN recipe dataset (English and Tagalog, ~2,000 words) plus a short list
 * of common foods. A name passes when at least one of its words is a food
 * word — "chicken breast", "sibuyas", "tokwa" pass; "tae", "asdfgh" don't.
 */

export const MAX_INGREDIENT_NAME_LENGTH = 40;

// Words that appear in recipe ingredient names but aren't foods on their
// own — so "fresh asdf" or "red xyz" don't pass as food.
const NOT_FOOD_WORDS = new Set([
  "and", "or", "with", "for", "the", "of", "to", "in", "on", "at", "from", "into", "per", "as",
  "ng", "sa", "na", "mga", "at", "may",
  "fresh", "freshly", "chopped", "sliced", "minced", "diced", "cubed", "grated", "shredded",
  "crushed", "ground", "whole", "halved", "peeled", "cut", "pieces", "piece", "large", "small",
  "medium", "big", "thin", "thick", "thinly", "finely", "roughly", "cooked", "raw", "dried",
  "frozen", "canned", "boiled", "fried", "roasted", "toasted", "steamed", "optional", "taste",
  "cup", "cups", "tbsp", "tsp", "tablespoon", "tablespoons", "teaspoon", "teaspoons", "gram",
  "grams", "kilo", "kilos", "pound", "pounds", "ounce", "ounces", "liter", "liters", "pinch",
  "dash", "bunch", "clove", "cloves", "can", "pack", "packs", "bottle",
  "red", "green", "white", "black", "yellow", "brown", "purple",
  "sweet", "sour", "hot", "cold", "warm", "new", "old", "good", "best", "extra", "more", "less",
  "some", "any", "other", "about", "each", "plus", "into", "until",
]);

// Common foods that may not appear in the recipe dataset.
const EXTRA_FOOD_WORDS = [
  "rice", "egg", "chicken", "pork", "beef", "fish", "shrimp", "squid", "crab", "milk", "cheese",
  "butter", "bread", "flour", "sugar", "salt", "pepper", "oil", "vinegar", "water", "coffee",
  "tea", "juice", "chocolate", "cocoa", "cereal", "oats", "noodles", "pasta", "spaghetti",
  "tofu", "tokwa", "tuna", "sardines", "corned", "hotdog", "ham", "bacon", "sausage", "spam",
  "longganisa", "tocino", "tapa", "nutella", "peanut", "almond", "cashew", "yogurt", "honey",
  "jam", "ketchup", "catsup", "mayonnaise", "mustard", "banana", "apple", "mango", "orange",
  "grapes", "lemon", "calamansi", "potato", "onion", "garlic", "tomato", "carrot", "cabbage",
  "lettuce", "cucumber", "eggplant", "talong", "sitaw", "kangkong", "malunggay", "pechay",
  "ampalaya", "kalabasa", "sayote", "gabi", "kamote", "ube", "bigas", "itlog", "manok", "baboy",
  "baka", "isda", "hipon", "gatas", "keso", "tinapay", "harina", "asukal", "asin", "paminta",
  "mantika", "suka", "toyo", "patis", "bagoong", "sibuyas", "bawang", "kamatis", "luya",
  "sili", "bihon", "canton", "sotanghon", "misua", "miki", "pandesal", "kimchi", "quinoa",
  // Fruits and other common produce
  "strawberry", "blueberry", "raspberry", "blackberry", "cranberry", "cherry", "grape", "pear",
  "peach", "plum", "apricot", "kiwi", "pineapple", "papaya", "watermelon", "melon", "cantaloupe",
  "avocado", "guava", "bayabas", "lanzones", "rambutan", "durian", "jackfruit", "langka",
  "pomelo", "suha", "chico", "atis", "santol", "duhat", "mangosteen", "dragonfruit", "lychee",
  "coconut", "buko", "niyog", "dalandan", "dayap", "lime", "tangerine", "mandarin", "fig",
  "date", "raisin", "prune", "pomegranate", "persimmon", "starfruit", "balimbing", "kamias",
  "sampalok", "tamarind", "saging", "mangga", "pakwan", "melon",
  "broccoli", "cauliflower", "spinach", "celery", "zucchini", "mushroom", "corn", "mais",
  "okra", "radish", "labanos", "beans", "peas", "chickpeas", "lentils", "asparagus", "kale",
  "peanuts", "walnut", "pistachio", "macadamia", "hazelnut", "sesame", "chia", "flaxseed",
  // Offered in Settings → Allergens / Disliked Foods but not in any recipe yet
  "shellfish", "crustacean", "mollusc", "beet", "endive", "parsnip", "kohlrabi", "rapini", "arugula",
  "kadios", "pako", "bataw", "nectarine", "honeydew", "siniguelas", "guyabano", "lansones",
  "millet", "spelt", "venison", "rabbit", "galunggong", "dalag", "lapu", "maya", "alimango",
  "danggit", "talangka", "balut", "espada", "samaral", "apahap", "pampano", "lobster", "halibut",
  "swordfish", "herring", "trout", "bass", "flounder", "seitan", "edamame", "whey", "ghee",
  "achuete", "sriracha", "pesto", "sambal", "recado", "sampaloc", "cloves", "fenugreek", "nata",
  "coco", "kaong", "macapuno", "gluten", "dairy", "lactose", "soy", "soya", "nuts", "horse",
];

// Whole names that are foods even though their word is skipped as a unit
// elsewhere ("3 cloves of garlic") — the spice itself.
const EXACT_FOOD_NAMES = new Set(["cloves", "clove"]);

const CACHE_MS = 6 * 60 * 60 * 1000;
let cached = { words: null, expiresAt: 0 };
let building = null;

/** Lowercase words of 3+ letters in a name ("Sibuyas (onion)" → ["sibuyas", "onion"]). */
export function nameWords(name) {
  return String(name ?? "")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 3);
}

// "tomatoes" → "tomato", "eggs" → "egg" — so plural and singular both count.
function singular(word) {
  // "strawberries" → "strawberry", "cherries" → "cherry"
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("oes")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

const blockedSingleWords = new Set(BLOCKED_WORDS.filter((w) => !w.includes(" ")));

function addWord(set, word) {
  if (NOT_FOOD_WORDS.has(word) || blockedSingleWords.has(word)) return;
  set.add(word);
  set.add(singular(word));
}

/**
 * The food vocabulary, built from the recipes table and cached for a few
 * hours. Returns null if it can't be built — callers then skip the food
 * check rather than rejecting every name because of a database hiccup.
 */
export async function getFoodWords() {
  if (cached.words && cached.expiresAt > Date.now()) return cached.words;
  if (!building) {
    building = (async () => {
      try {
        const result = await query(`SELECT ingredients FROM recipes`);
        const words = new Set();
        for (const row of result.rows) {
          for (const ingredient of normalizeIngredients(row.ingredients)) {
            nameWords(ingredient.name).forEach((w) => addWord(words, w));
          }
        }
        EXTRA_FOOD_WORDS.forEach((w) => addWord(words, w));
        cached = { words, expiresAt: Date.now() + CACHE_MS };
        return words;
      } catch (err) {
        console.error("Building food vocabulary failed:", err.message);
        return null;
      } finally {
        building = null;
      }
    })();
  }
  return building;
}

/**
 * Returns an error message for an invalid ingredient name, or null if it's
 * fine. `foodWords` null skips the "is it food?" check.
 */
export function validateIngredientName(rawName, foodWords) {
  const name = String(rawName ?? "").trim();
  if (!name) return "Please enter an ingredient name.";
  if (/[,;\n\r]/.test(name)) {
    return "Add one ingredient at a time. Use \"Add another item\" to add more.";
  }
  if (containsBlockedWord(name)) return "Please use an appropriate ingredient name.";
  if (!/^[\p{L}\s'’().-]+$/u.test(name)) {
    return "Use letters only. No numbers, emoji or symbols.";
  }
  if ((name.match(/\p{L}/gu) || []).length < 2) return "Ingredient name is too short.";
  if (name.length > MAX_INGREDIENT_NAME_LENGTH) {
    return `Ingredient name is too long (${MAX_INGREDIENT_NAME_LENGTH} characters max).`;
  }
  if (foodWords) {
    const isFood = nameWords(name).some((w) => foodWords.has(w) || foodWords.has(singular(w)));
    if (!isFood) {
      return `"${name}" doesn't look like a food ingredient. Check the spelling, or use its common name (e.g. "rice", "chicken").`;
    }
  }
  return null;
}

/**
 * Checks a list of foods the user typed or picked (Allergens, Disliked
 * Foods). Returns { error } for the first bad entry — offensive words,
 * symbols, gibberish, not a food — or { values } (trimmed, no duplicates,
 * "None" left out). Same rules as pantry names (validateIngredientName).
 */
export function validateFoodList(raw, foodWords, label = "entries") {
  const values = [];
  const seen = new Set();
  for (const item of Array.isArray(raw) ? raw : []) {
    const name = String(item ?? "").trim();
    const key = name.toLowerCase();
    if (!name || key === "none" || seen.has(key)) continue;
    if (containsBlockedWord(name)) {
      return { error: `One of your ${label} uses words that aren't allowed. Please remove it.` };
    }
    if (!EXACT_FOOD_NAMES.has(key) && validateIngredientName(name, foodWords)) {
      return { error: `"${name}" doesn't look like a food. Check the spelling, or use its common name.` };
    }
    seen.add(key);
    values.push(name);
  }
  return { values };
}

// ─── Dish titles ─────────────────────────────────────────────────────────
// A recipe post's title must be a real dish name: clean words, and at least
// one word the app knows as a dish or food — words from HAIN's official
// recipe titles ("adobo", "sinigang", "kare") plus the food vocabulary.
// Mirrored in mobile/src/utils/dishTitle.ts (same rules and messages).

export const MAX_DISH_TITLE_LENGTH = 80;
let dishCache = { words: null, expiresAt: 0 };
let dishBuilding = null;

// The forms a title word is looked up by: as written, singular, and without
// the Tagalog linker "-ng" ("adobong" → "adobo", "inihaw na" stays).
export function dishWordForms(word) {
  const w = String(word).toLowerCase();
  const forms = new Set([w, singular(w)]);
  if (w.length > 5 && w.endsWith("ng")) forms.add(w.slice(0, -2));
  return [...forms];
}

/** Dish + food words, cached for a few hours; null if it can't be built. */
export async function getDishWords() {
  if (dishCache.words && dishCache.expiresAt > Date.now()) return dishCache.words;
  if (!dishBuilding) {
    dishBuilding = (async () => {
      try {
        const [foodWords, titles] = await Promise.all([
          getFoodWords(),
          query(`SELECT title FROM recipes WHERE source = 'official' AND COALESCE(status, 'approved') = 'approved'`),
        ]);
        const words = new Set(foodWords || []);
        for (const row of titles.rows) {
          nameWords(row.title).forEach((w) => {
            if (NOT_FOOD_WORDS.has(w) || blockedSingleWords.has(w)) return;
            dishWordForms(w).forEach((f) => words.add(f));
          });
        }
        dishCache = { words, expiresAt: Date.now() + CACHE_MS };
        return words;
      } catch (err) {
        console.error("Building dish vocabulary failed:", err.message);
        return null;
      } finally {
        dishBuilding = null;
      }
    })();
  }
  return dishBuilding;
}

/** Closest known word to a misspelled one ("adbo" → "adobo"), or null. */
export function suggestDishWord(word, dishWords) {
  const w = String(word).toLowerCase();
  if (!dishWords || w.length < 4) return null;
  const maxDistance = w.length <= 5 ? 1 : 2;
  let best = null;
  let bestDistance = Infinity;
  for (const candidate of dishWords) {
    if (candidate[0] !== w[0] || Math.abs(candidate.length - w.length) > maxDistance) continue;
    const d = levenshtein(w, candidate);
    if (d <= maxDistance && d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Error message for a recipe title, or null if it's fine. `dishWords` null
 * skips the "is it a dish?" check (the moderation check still runs).
 */
export function validateDishTitle(rawTitle, dishWords) {
  const title = String(rawTitle ?? "").trim();
  if (!title) return "Please add a dish title.";
  if (containsBlockedWord(title)) return "Please use an appropriate dish title.";
  if (!/^[\p{L}\p{N}\s'’().,&!-]+$/u.test(title)) return "Use letters and numbers only. No emoji or symbols.";
  if ((title.match(/\p{L}/gu) || []).length < 3) return "Dish title is too short.";
  if (title.length > MAX_DISH_TITLE_LENGTH) {
    return `Dish title is too long (${MAX_DISH_TITLE_LENGTH} characters max).`;
  }
  if (dishWords) {
    const words = nameWords(title);
    const known = words.some((w) => dishWordForms(w).some((f) => dishWords.has(f)));
    if (!known) {
      const suggestion = words.map((w) => suggestDishWord(w, dishWords)).find(Boolean);
      return suggestion
        ? `"${title}" doesn't look like a dish name. Did you mean "${suggestion[0].toUpperCase()}${suggestion.slice(1)}"?`
        : `"${title}" doesn't look like a dish name. Check the spelling, or use its common name (e.g. "Chicken Adobo").`;
    }
  }
  return null;
}

// ─── "Is this search an ingredient?" ─────────────────────────────────────

const stripTranslation = (name) => String(name ?? "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();

// Common ingredients plus every Tagalog/English name in the pantry map.
const KNOWN_INGREDIENTS = new Set(
  [...EXTRA_FOOD_WORDS, ...Object.keys(TAGALOG_TO_ENGLISH), ...Object.values(TAGALOG_TO_ENGLISH)]
    .map(stripTranslation)
    .filter(Boolean),
);

/** The term and its singular form ("tomatoes" → "tomato", "eggs" → "egg"). */
const termForms = (term) => {
  const words = stripTranslation(term).split(" ").filter(Boolean);
  return [...new Set([words.join(" "), words.map(singular).join(" ")])].filter(Boolean);
};

/**
 * True when a search is an ingredient ("chicken", "baboy", "pork belly")
 * rather than a dish: the WHOLE term is a known ingredient name, and it
 * isn't the exact title of a HAIN recipe. A dish word that also appears in
 * ingredient lists ("sinigang" from "sinigang mix") is not an exact
 * ingredient name, so it still counts as a dish. Errors → false (normal search).
 */
export async function isIngredientSearch(term) {
  const forms = termForms(term);
  if (forms.length === 0 || forms[0].length < 3) return false;
  try {
    const known = forms.some((f) => KNOWN_INGREDIENTS.has(f));
    const [ingredientRow, dishRow] = await Promise.all([
      known
        ? Promise.resolve({ rowCount: 1 })
        : query(
            `SELECT 1 FROM ingredients
             WHERE LOWER(TRIM(REGEXP_REPLACE(name_en, '\\s*\\([^)]*\\)', '', 'g'))) = ANY($1::text[])
             LIMIT 1`,
            [forms],
          ),
      query(
        `SELECT 1 FROM recipes
         WHERE source = 'official'
           AND LOWER(TRIM(REGEXP_REPLACE(title, '\\s*\\([^)]*\\)', '', 'g'))) = ANY($1::text[])
         LIMIT 1`,
        [forms],
      ),
    ]);
    return ingredientRow.rowCount > 0 && dishRow.rowCount === 0;
  } catch (err) {
    console.error("isIngredientSearch failed:", err.message);
    return false;
  }
}
