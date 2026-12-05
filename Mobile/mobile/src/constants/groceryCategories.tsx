/**
 * Centralized category icon mappings for Grocery and Pantry.
 *
 * Grocery categories use pre-colored orange PNG assets.
 * Pantry categories use pre-colored green/neutral PNG assets.
 * Images are NOT tinted — they are already the correct color.
 * Shop and No Category use MaterialCommunityIcons (no PNG assets needed).
 *
 * Usage:
 *   <CategoryIcon label="Meat" size={24} context="grocery" />
 *   <CategoryIcon label="Meat" size={24} context="pantry" />
 */

import React from "react";
import Image from "../components/CachedImage";
import { MaterialCommunityIcons } from "@expo/vector-icons";

type MCIconName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

type ImageCategoryDef = { label: string; type: "image"; source: number };
type MciCategoryDef   = { label: string; type: "mci"; mciName: MCIconName };
export type GroceryCategoryDef = ImageCategoryDef | MciCategoryDef;

// ─── Cartoon icons (trial) ────────────────────────────────────────────────────
// Full-color cartoon icons being tried out for these categories. One switch
// per list: false = the original green (Pantry) / orange (Grocery) icons
// below (those lines are unchanged). Categories without a cartoon icon yet
// keep their original icon.

// Off for both, so Grocery and Pantry show the same icon style for each
// category (there's no cartoon icon for every category, e.g. Fruits).
const USE_CARTOON_ICONS_PANTRY = false;
const USE_CARTOON_ICONS_GROCERY = false;

const CARTOON_ICONS: Record<string, number> = {
  "Meat":           require("../../assets/images/meal.png"),
  "Poultry":        require("../../assets/images/chicken.png"),
  "Seafoods":       require("../../assets/images/seafood_cartoon.png"),
  "Pasta":          require("../../assets/images/pasta.png"),
  "Dairy":          require("../../assets/images/milk.png"),
  "Bread & Grains": require("../../assets/images/rice.png"),
  "Vegetables":     require("../../assets/images/vegetable_cartoon.png"),
  "Condiments and Sauces": require("../../assets/images/spices.png"),
};

const withCartoonIcons = (list: GroceryCategoryDef[], enabled: boolean): GroceryCategoryDef[] =>
  enabled
    ? list.map((c) =>
        c.type === "image" && CARTOON_ICONS[c.label]
          ? { ...c, source: CARTOON_ICONS[c.label] }
          : c,
      )
    : list;

// ─── Grocery categories (orange icons) ───────────────────────────────────────
// Shop and No Category are kept as MCI icons (no PNG assets needed).

export const GROCERY_CATEGORIES: GroceryCategoryDef[] = withCartoonIcons([
  { label: "Meat",                  type: "image", source: require("../../assets/images/meat_orange.png")       },
  { label: "Poultry",               type: "image", source: require("../../assets/images/poultry_orange.png")    },
  { label: "Seafoods",              type: "image", source: require("../../assets/images/seafood_orange.png")    },
  { label: "Vegetables",            type: "image", source: require("../../assets/images/vegetable_orange.png")  },
  { label: "Fruits",                type: "image", source: require("../../assets/images/Fruits_orange.png")     },
  { label: "Pasta",                 type: "image", source: require("../../assets/images/Pasta_orange.png")      },
  { label: "Dairy",                 type: "image", source: require("../../assets/images/Dairy_orange.png")      },
  { label: "Bread & Grains",        type: "image", source: require("../../assets/images/bread&grains_orange.png") },
  { label: "Meals & Recipe",        type: "image", source: require("../../assets/images/Meals&Recipe.png")      },
  { label: "Condiments and Sauces", type: "image", source: require("../../assets/images/condiment_orange.png")  },
  { label: "Shop",                  type: "mci",   mciName: "store"                                             },
  { label: "No Category",           type: "mci",   mciName: "cart-outline"                                      },
], USE_CARTOON_ICONS_GROCERY);

// ─── Pantry categories (green/neutral icons) ──────────────────────────────────
// Shop, No Category, and Meals & Recipe are intentionally excluded.

export const PANTRY_CATEGORIES: GroceryCategoryDef[] = withCartoonIcons([
  { label: "Meat",                  type: "image", source: require("../../assets/images/meat.png")              },
  { label: "Poultry",               type: "image", source: require("../../assets/images/poultry_green.png")     },
  { label: "Seafoods",              type: "image", source: require("../../assets/images/seafood.png")           },
  { label: "Vegetables",            type: "image", source: require("../../assets/images/vegetable.png")         },
  { label: "Fruits",                type: "image", source: require("../../assets/images/fruits_green.png")      },
  { label: "Pasta",                 type: "image", source: require("../../assets/images/pasta_green.png")       },
  { label: "Dairy",                 type: "image", source: require("../../assets/images/dairy_green.png")       },
  { label: "Bread & Grains",        type: "image", source: require("../../assets/images/bread&grains_green.png") },
  { label: "Condiments and Sauces", type: "image", source: require("../../assets/images/condiments.png")        },
  { label: "Nuts & Seeds",          type: "mci",   mciName: "peanut-outline"                                    },
  { label: "Others",                type: "mci",   mciName: "food-variant"                                      },
], USE_CARTOON_ICONS_PANTRY);

const OTHERS_PANTRY_CATEGORY = PANTRY_CATEGORIES[PANTRY_CATEGORIES.length - 1];

// ─── Grocery → Pantry category mapping ───────────────────────────────────────
// null means the user must pick a pantry category manually.

export const GROCERY_TO_PANTRY_CATEGORY: Record<string, string | null> = {
  "Meat":                  "Meat",
  "Poultry":               "Poultry",
  "Seafoods":              "Seafoods",
  "Vegetables":            "Vegetables",
  "Fruits":                "Fruits",
  "Pasta":                 "Pasta",
  "Dairy":                 "Dairy",
  "Bread & Grains":        "Bread & Grains",
  "Condiments and Sauces": "Condiments and Sauces",
  "Nuts & Seeds":          "Nuts & Seeds",
  // These require the user to choose a pantry category
  "Meals & Recipe":        null,
  "Shop":                  null,
  "No Category":           null,
};

/** Grocery categories whose items require the user to pick a pantry category. */
export const NEEDS_PANTRY_CATEGORY_SELECTION = new Set([
  "Meals & Recipe",
  "Shop",
  "No Category",
]);

// ─── Backward-compat aliases for old stored category labels ──────────────────
// Handles labels from before the Meat/Poultry split and label renames.

const GROCERY_ALIASES: Record<string, string> = {
  "meat & poultry":        "Meat",
  "grains":                "Bread & Grains",
  "grain":                 "Bread & Grains",
  "fruit":                 "Fruits",
  "vegetable":             "Vegetables",
  "seafood":               "Seafoods",
  "condiments & sauces":   "Condiments and Sauces",
};

const PANTRY_ALIASES: Record<string, string> = {
  // Lowercase singular category values as stored by the backend (matches
  // the ingredients.category DB column, e.g. "fruit", "grain")
  "vegetable":             "Vegetables",
  "seafood":               "Seafoods",
  "fruit":                 "Fruits",
  "grain":                 "Bread & Grains",
  "condiments":            "Condiments and Sauces",
  // Raw ingredients.category values are singular — map them to their plural labels
  "fruit":                 "Fruits",
  "grain":                 "Bread & Grains",
  "nuts":                  "Nuts & Seeds",
  "legumes":               "Nuts & Seeds",
  // Old combined grocery label that got carried into pantry
  "meat & poultry":        "Meat",
  "grains":                "Bread & Grains",
  "condiments & sauces":   "Condiments and Sauces",
};

// ─── Lookup helpers ───────────────────────────────────────────────────────────

export const getGroceryCategoryDef = (label: string): GroceryCategoryDef => {
  const lower    = (label ?? "").toLowerCase();
  const resolved = GROCERY_ALIASES[lower] ?? label;
  return (
    GROCERY_CATEGORIES.find(
      (c) => c.label.toLowerCase() === resolved.toLowerCase(),
    ) ?? { label: "No Category", type: "mci", mciName: "cart-outline" }
  );
};

/** Like getPantryCategoryDef, but null (instead of Meat) when the label is unknown. */
export const findPantryCategoryDef = (label: string): GroceryCategoryDef | null => {
  const lower    = (label ?? "").toLowerCase();
  const resolved = PANTRY_ALIASES[lower] ?? label ?? "";
  return (
    PANTRY_CATEGORIES.find(
      (c) => c.label.toLowerCase() === resolved.toLowerCase(),
    ) ?? null
  );
};

// Unknown categories show "Others" (it used to default to Meat, so e.g.
// peanuts showed a meat icon).
export const getPantryCategoryDef = (label: string): GroceryCategoryDef =>
  findPantryCategoryDef(label) ?? OTHERS_PANTRY_CATEGORY;

// ─── Ingredient name → pantry category suggestion ────────────────────────────
// Used by the Add/Edit Pantry form to auto-pick a category from what the user
// types (Chicken → Poultry) and to warn when they choose a different one.
// Includes common Filipino names. The longest matching keyword wins; on a
// tie, the category listed first wins.

const CATEGORY_KEYWORDS: { label: string; keywords: string[] }[] = [
  { label: "Poultry", keywords: ["chicken", "manok", "turkey", "duck", "itik", "quail", "pugo", "egg", "itlog", "wings", "drumstick", "thigh"] },
  { label: "Seafoods", keywords: ["fish", "isda", "bangus", "tilapia", "galunggong", "tuna", "salmon", "shrimp", "hipon", "prawn", "crab", "alimango", "alimasag", "squid", "pusit", "clam", "halaan", "tahong", "mussel", "oyster", "talaba", "dilis", "tuyo", "daing", "sardine", "lapu", "maya-maya", "shellfish", "seaweed"] },
  { label: "Meat", keywords: ["pork", "baboy", "beef", "baka", "liempo", "kasim", "pigue", "goat", "kambing", "lamb", "ham", "bacon", "sausage", "longganisa", "chorizo", "tapa", "tocino", "ground meat", "giniling", "ribs", "steak", "hotdog", "corned", "carabeef", "veal"] },
  { label: "Pasta", keywords: ["pasta", "spaghetti", "macaroni", "penne", "fettuccine", "linguine", "lasagna", "noodle", "pancit", "bihon", "canton", "sotanghon", "miki", "misua", "ramen", "udon", "vermicelli"] },
  { label: "Dairy", keywords: ["milk", "gatas", "cheese", "keso", "butter", "mantikilya", "cream", "yogurt", "evaporated", "condensed", "kesong puti"] },
  { label: "Bread & Grains", keywords: ["rice", "bigas", "kanin", "bread", "tinapay", "pandesal", "flour", "harina", "oat", "corn", "mais", "cereal", "tortilla", "malagkit", "glutinous", "breadcrumbs", "wheat", "barley"] },
  { label: "Condiments and Sauces", keywords: ["sauce", "soy", "toyo", "vinegar", "suka", "patis", "fish sauce", "bagoong", "ketchup", "catsup", "mayo", "mayonnaise", "mustard", "oyster sauce", "sesame oil", "peanut oil", "salt", "asin", "pepper", "paminta", "sugar", "asukal", "oil", "mantika", "seasoning", "bouillon", "cube", "msg", "vetsin", "gravy", "dressing", "paste", "honey", "syrup"] },
  { label: "Nuts & Seeds", keywords: ["peanut", "mani", "almond", "cashew", "kasoy", "walnut", "pistachio", "pili", "pili nut", "macadamia", "hazelnut", "pecan", "nut", "sesame", "linga", "chia", "flaxseed", "sunflower seed", "pumpkin seed", "butong pakwan", "peanut butter"] },
  { label: "Fruits", keywords: ["apple", "mansanas", "banana", "saging", "mango", "mangga", "orange", "dalandan", "calamansi", "kalamansi", "lemon", "lime", "pineapple", "pinya", "papaya", "grape", "ubas", "watermelon", "pakwan", "melon", "strawberry", "avocado", "coconut", "niyog", "buko", "guava", "bayabas", "jackfruit", "langka", "tamarind", "sampalok", "rambutan", "lanzones", "durian", "atis", "chico", "santol", "pomelo", "suha"] },
  { label: "Vegetables", keywords: ["onion", "sibuyas", "garlic", "bawang", "tomato", "kamatis", "potato", "patatas", "carrot", "cabbage", "repolyo", "pechay", "bok choy", "kangkong", "spinach", "lettuce", "eggplant", "talong", "ampalaya", "bitter gourd", "squash", "kalabasa", "sitaw", "string bean", "okra", "malunggay", "moringa", "ginger", "luya", "sayote", "chayote", "radish", "labanos", "cucumber", "pipino", "bell pepper", "chili", "sili", "mushroom", "kabute", "gabi", "taro", "kamote", "sweet potato", "upo", "patola", "bean sprout", "togue", "celery", "leek", "scallion", "spring onion", "dahon", "broccoli", "cauliflower", "corn on the cob", "lemongrass", "tanglad", "basil", "bamboo", "labong", "puso ng saging", "banana heart", "jicama", "singkamas"] },
];

/**
 * Suggests a PANTRY_CATEGORIES label for an ingredient name, or null when
 * nothing matches. Matches whole words so "pineapple" doesn't hit "apple",
 * and prefers the longest keyword so "fish sauce" is a condiment, not fish.
 */
export const suggestPantryCategory = (name: string): string | null => {
  const lower = (name ?? "").toLowerCase().trim();
  if (!lower) return null;
  let best: { label: string; length: number } | null = null;
  for (const { label, keywords } of CATEGORY_KEYWORDS) {
    for (const kw of keywords) {
      if (best && kw.length <= best.length) continue;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Plurals: "eggs", "tomatoes", and "-y" → "-ies" ("strawberries").
      const plural = /[^aeiou]y$/.test(kw) ? `(${escaped}|${escaped.slice(0, -1)}ies)` : `${escaped}(s|es)?`;
      if (new RegExp(`(^|[^a-z])${plural}($|[^a-z])`).test(lower)) {
        best = { label, length: kw.length };
      }
    }
  }
  return best?.label ?? null;
};

/** @deprecated Use getGroceryCategoryDef instead. */
export const getCategoryDef = getGroceryCategoryDef;

// ─── Shared icon renderer ─────────────────────────────────────────────────────
// context="grocery" → looks up GROCERY_CATEGORIES (orange images / MCI)
// context="pantry"  → looks up PANTRY_CATEGORIES  (green images)
// color is only applied to MCI icons; images are pre-colored.

export const CategoryIcon: React.FC<{
  label: string;
  size: number;
  color?: string;
  context?: "grocery" | "pantry";
}> = ({ label, size, color = "#374151", context = "grocery" }) => {
  const def =
    context === "pantry"
      ? getPantryCategoryDef(label)
      : getGroceryCategoryDef(label);

  if (def.type === "image") {
    return (
      <Image
        source={def.source}
        // eslint-disable-next-line react-native/no-inline-styles
        style={{ width: size, height: size }}
        resizeMode="contain"
      />
    );
  }

  return <MaterialCommunityIcons name={def.mciName} size={size} color={color} />;
};
