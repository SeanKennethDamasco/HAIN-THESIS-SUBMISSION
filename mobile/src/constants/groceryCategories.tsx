/**
 * Centralized grocery category icon mapping.
 *
 * Categories with uploaded PNG assets use { type: "image" }.
 * Categories without assets fall back to MaterialCommunityIcons { type: "mci" }.
 *
 * Use <CategoryIcon label={...} size={...} color={...} /> everywhere.
 * Pass color to control orange (grocery) vs green (pantry/added) theming.
 */

import React from "react";
import { Image } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

type MCIconName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

type ImageCategoryDef = {
  label: string;
  type: "image";
  source: number;
};

type MciCategoryDef = {
  label: string;
  type: "mci";
  mciName: MCIconName;
};

export type GroceryCategoryDef = ImageCategoryDef | MciCategoryDef;

// ─── Canonical category list ──────────────────────────────────────────────────
// "Bread & Grains" is removed — use "Grains" only.

export const GROCERY_CATEGORIES: GroceryCategoryDef[] = [
  { label: "Meat & Poultry",      type: "image", source: require("../../assets/images/Meat&Poultry.png") },
  { label: "Fruits",              type: "image", source: require("../../assets/images/Fruits.png")        },
  { label: "Dairy",               type: "image", source: require("../../assets/images/Dairy.png")         },
  { label: "Meals & Recipe",      type: "image", source: require("../../assets/images/Meals&Recipe.png")  },
  { label: "Pasta",               type: "image", source: require("../../assets/images/Pasta.png")         },
  { label: "Grains",              type: "image", source: require("../../assets/images/Grain.png")         },
  { label: "Vegetables",          type: "mci",   mciName: "carrot"          },
  { label: "Seafoods",            type: "mci",   mciName: "fish"            },
  { label: "Condiments & Sauces", type: "mci",   mciName: "bottle-tonic"   },
  { label: "Shop",                type: "mci",   mciName: "store"           },
  { label: "No Category",         type: "mci",   mciName: "cart-outline"   },
];

// ─── Lookup helper (case-insensitive) ────────────────────────────────────────

export const getCategoryDef = (label: string): GroceryCategoryDef =>
  GROCERY_CATEGORIES.find(
    (c) => c.label.toLowerCase() === (label ?? "").toLowerCase(),
  ) ?? { label: "No Category", type: "mci", mciName: "cart-outline" };

// ─── Shared icon renderer ─────────────────────────────────────────────────────
// Grocery screen → pass color="#c2622a"  (orange)
// Add to Pantry / Pantry screen → pass color="#16a34a" (green)

export const CategoryIcon: React.FC<{
  label: string;
  size: number;
  color: string;
}> = ({ label, size, color }) => {
  const def = getCategoryDef(label);
  if (def.type === "image") {
    return (
      <Image
        source={def.source}
        // eslint-disable-next-line react-native/no-inline-styles
        style={{ width: size, height: size, tintColor: color }}
        resizeMode="contain"
      />
    );
  }
  return <MaterialCommunityIcons name={def.mciName} size={size} color={color} />;
};
