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
];

export const ALL_INTERESTS = INTEREST_GROUPS.flatMap((g) => g.items);

/**
 * Older Settings saved "Filipino Cuisine"; read it as every Filipino
 * region. Anything that's no longer offered (the removed "Other" group:
 * Healthy Eating, Quick & Easy Meals…) is dropped, so saving again clears it.
 */
export function normalizeInterests(saved: string[] | null | undefined): string[] {
  const out = new Set<string>();
  for (const item of saved ?? []) {
    if (item === "Filipino Cuisine") INTEREST_GROUPS[1].items.forEach((i) => out.add(i));
    else out.add(item);
  }
  return ALL_INTERESTS.filter((i) => out.has(i));
}
