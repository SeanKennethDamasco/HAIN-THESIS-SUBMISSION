export const USER_SUBSCRIPTION_TIERS = ["free", "basic", "pro"] as const;

export type UserSubscriptionTier = typeof USER_SUBSCRIPTION_TIERS[number];
export type UserTierCountRow = { subscription_tier: unknown; count: unknown };

export function serializeActiveUserTierCounts(rows: UserTierCountRow[]) {
  const counts: Record<UserSubscriptionTier, number> = { free: 0, basic: 0, pro: 0 };
  for (const row of rows) {
    const tier = typeof row.subscription_tier === "string"
      ? row.subscription_tier.trim().toLowerCase()
      : "";
    if (!USER_SUBSCRIPTION_TIERS.includes(tier as UserSubscriptionTier)) continue;
    const count = Number(row.count);
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error("Invalid subscription tier count returned by the database.");
    }
    counts[tier as UserSubscriptionTier] += count;
  }
  return { ...counts, total: USER_SUBSCRIPTION_TIERS.reduce((sum, tier) => sum + counts[tier], 0) };
}
