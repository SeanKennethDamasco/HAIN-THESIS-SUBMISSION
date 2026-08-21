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
