/**
 * Interests, shared by onboarding (AccountSetupScreen) and Settings →
 * Interests so both offer the same choices. The server matches recipes to
 * these names (server/src/utils/foodProfile.js), so keep them in sync.
 */
export const INTEREST_GROUPS: { label: string; items: string[] }[] = [
  {
    label: "International Cuisine",
    items: ["American", "Italian", "Japanese", "Korean", "Chinese"],
  },
  {
    label: "Filipino Cuisine",
    items: ["Tagalog", "Ilocano", "Kapampangan", "Bicolano", "Visayan", "Mindanaoan"],
  },
  {
    label: "Other",
    items: ["Healthy Eating", "Baking & Desserts", "Quick & Easy Meals", "Advanced Cooking", "Meal Preparation"],
  },
];

export const ALL_INTERESTS = INTEREST_GROUPS.flatMap((g) => g.items);

/**
 * Older Settings saved "Filipino Cuisine" and "Meal Prep"; read them as the
 * current choices (every Filipino region, "Meal Preparation").
 */
export function normalizeInterests(saved: string[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const item of saved ?? []) {
    if (item === "Filipino Cuisine") INTEREST_GROUPS[1].items.forEach((i) => out.add(i));
    else if (item === "Meal Prep") out.add("Meal Preparation");
    else out.add(item);
  }
  return ALL_INTERESTS.filter((i) => out.has(i)).concat([...out].filter((i) => !ALL_INTERESTS.includes(i)));
}
