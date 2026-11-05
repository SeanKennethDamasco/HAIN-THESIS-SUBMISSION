/**
 * Single source of truth for dietary-restriction options.
 * Shared by onboarding (AccountSetupScreen) and Settings (DietaryChoicesScreen)
 * so a user's dietary choice made in one place is recognized in the other.
 */

export interface DietOption {
  key: string;
  label: string;
  description: string;
}

export const DIET_OPTIONS: DietOption[] = [
  {
    key: "vegetarian",
    label: "Vegetarian",
    description: "No meat, poultry, and fish, but includes eggs and dairy.",
  },
  {
    key: "vegan",
    label: "Vegan",
    description: "No animal products, including meat, diary, eggs, etc.",
  },
  {
    key: "low-carb",
    label: "Low-Carb",
    description: "Low-carb, focusing on protein and fats instead.",
  },
  {
    key: "dairy-free",
    label: "Dairy-Free",
    description: "No dairy products due to lactose intolerance.",
  },
  {
    key: "soy-free",
    label: "Soy-Free",
    description: "Excludes all forms of soy and soy-based ingredients.",
  },
  {
    key: "gluten-free",
    label: "Gluten-Free",
    description: "Avoids gluten, a protein found in wheat, barley, and rye.",
  },
  {
    key: "pescatarian",
    label: "Pescatarian",
    description: "No meat except fish and other seafood.",
  },
  {
    key: "halal",
    label: "Halal",
    description: "Follows Islamic dietary laws, no pork or alcohol.",
  },
  {
    key: "no-restrictions",
    label: "No Restrictions",
    description: "No specific dietary restrictions or preferences.",
  },
];

export const NO_RESTRICTIONS = "no-restrictions";

// Diets that can't be followed together: Vegan excludes Vegetarian and
// Pescatarian (and the other way around).
const DIET_CONFLICTS: Record<string, string[]> = {
  vegan: ["vegetarian", "pescatarian"],
  vegetarian: ["vegan", "pescatarian"],
  pescatarian: ["vegan", "vegetarian"],
};

/**
 * Greyed out: "No Restrictions" is picked (every other diet is off), or a
 * picked diet conflicts with this one. However, a selected option is never
 * disabled — the user must be able to tap it to deselect it. "No Restrictions"
 * itself stays tappable — picking it clears the others.
 */
export function isDietDisabled(key: string, selected: string[]): boolean {
  if (key === NO_RESTRICTIONS) return false;
  if (selected.includes(NO_RESTRICTIONS)) return true;
  // If this option is currently selected, don't disable it (user needs to be able to deselect)
  if (selected.includes(key)) return false;
  // Disable if it conflicts with any selected option
  return selected.some((picked) => DIET_CONFLICTS[picked]?.includes(key));
}

/** The selection after tapping `key`, keeping conflicting diets out. */
export function toggleDiet(selected: string[], key: string): string[] {
  if (key === NO_RESTRICTIONS) {
    return selected.includes(NO_RESTRICTIONS) ? [] : [NO_RESTRICTIONS];
  }
  const blocked = DIET_CONFLICTS[key] ?? [];
  const cleaned = selected.filter((k) => k !== NO_RESTRICTIONS && !blocked.includes(k));
  return cleaned.includes(key) ? cleaned.filter((k) => k !== key) : [...cleaned, key];
}
