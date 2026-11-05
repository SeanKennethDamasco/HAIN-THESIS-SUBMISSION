import React from "react";
import { View } from "react-native";
import Text from "./Text";

/**
 * Yellow diagonal corner ribbon ("ALLERGEN" / "DISLIKED") for meal cards —
 * shown on dishes the user chose to see despite an allergen or a "Not to
 * my liking" food (Settings → Meal Suggestions). Clips itself to the
 * corner, so the card doesn't need overflow: hidden. Put it inside the
 * card's image area (top-left).
 *
 *   <WarningRibbon allergens={["egg"]} dislikes={[]} />
 */
const RIBBON_YELLOW = "#FFD400";
const CORNER = 100;

export function hasDishWarning(allergens?: string[] | null, dislikes?: string[] | null) {
  return (allergens?.length ?? 0) > 0 || (dislikes?.length ?? 0) > 0;
}

export default function WarningRibbon({
  allergens,
  dislikes,
}: {
  allergens?: string[] | null;
  dislikes?: string[] | null;
}) {
  if (!hasDishWarning(allergens, dislikes)) return null;
  const isAllergen = (allergens?.length ?? 0) > 0;
  const items = [...(allergens ?? []), ...(dislikes ?? [])];

  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityLabel={`${isAllergen ? "Contains your allergens" : "Contains foods you dislike"}: ${items.join(", ")}`}
      style={{ position: "absolute", top: 0, left: 0, width: CORNER, height: CORNER, overflow: "hidden", zIndex: 5 }}
    >
      <View
        style={{
          position: "absolute",
          top: 22,
          left: -36,
          width: 150,
          paddingVertical: 5,
          backgroundColor: RIBBON_YELLOW,
          alignItems: "center",
          transform: [{ rotate: "-45deg" }],
          shadowColor: "#000",
          shadowOpacity: 0.2,
          shadowRadius: 2,
          shadowOffset: { width: 0, height: 1 },
          elevation: 3,
        }}
      >
        <Text style={{ fontSize: 11, fontWeight: "800", color: "#1f2937", letterSpacing: 0.8 }}>
          {isAllergen ? "ALLERGEN" : "DISLIKED"}
        </Text>
      </View>
    </View>
  );
}

/** One plain line for the card body: "Contains egg, peanuts". */
export function dishWarningText(allergens?: string[] | null, dislikes?: string[] | null) {
  const items = [...new Set([...(allergens ?? []), ...(dislikes ?? [])])];
  return items.length ? `Contains ${items.join(", ")}` : "";
}
