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
import { Image } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

type MCIconName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

type ImageCategoryDef = { label: string; type: "image"; source: number };
type MciCategoryDef   = { label: string; type: "mci"; mciName: MCIconName };
export type GroceryCategoryDef = ImageCategoryDef | MciCategoryDef;

// ─── Grocery categories (orange icons) ───────────────────────────────────────
// Shop and No Category are kept as MCI icons (no PNG assets needed).

export const GROCERY_CATEGORIES: GroceryCategoryDef[] = [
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
];

// ─── Pantry categories (green/neutral icons) ──────────────────────────────────
// Shop, No Category, and Meals & Recipe are intentionally excluded.

export const PANTRY_CATEGORIES: GroceryCategoryDef[] = [
  { label: "Meat",                  type: "image", source: require("../../assets/images/meat.png")              },
  { label: "Poultry",               type: "image", source: require("../../assets/images/poultry_green.png")     },
  { label: "Seafoods",              type: "image", source: require("../../assets/images/seafood.png")           },
  { label: "Vegetables",            type: "image", source: require("../../assets/images/vegetable.png")         },
  { label: "Fruits",                type: "image", source: require("../../assets/images/fruits_green.png")      },
  { label: "Pasta",                 type: "image", source: require("../../assets/images/pasta_green.png")       },
  { label: "Dairy",                 type: "image", source: require("../../assets/images/dairy_green.png")       },
  { label: "Bread & Grains",        type: "image", source: require("../../assets/images/bread&grains_green.png") },
  { label: "Condiments and Sauces", type: "image", source: require("../../assets/images/condiments.png")        },
];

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

export const getPantryCategoryDef = (label: string): GroceryCategoryDef => {
  const lower    = (label ?? "").toLowerCase();
  const resolved = PANTRY_ALIASES[lower] ?? label;
  return (
    PANTRY_CATEGORIES.find(
      (c) => c.label.toLowerCase() === resolved.toLowerCase(),
    ) ?? PANTRY_CATEGORIES[0]  // default to Meat
  );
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
