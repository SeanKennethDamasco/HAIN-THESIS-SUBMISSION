export const USER_TIER_ORDER = ["free", "basic", "pro"] as const;

export type UserTier = typeof USER_TIER_ORDER[number];

export interface UserTierDistribution {
  counts: Record<UserTier, number>;
  total: number;
  percentages: Record<UserTier, number>;
}

export function parseUserTierDistribution(value: unknown): UserTierDistribution {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The server returned invalid tier metrics.");
  }

  const body = value as Record<string, unknown>;
  const counts = {} as Record<UserTier, number>;
  for (const tier of USER_TIER_ORDER) {
    const raw = body[tier];
    const parsed = (typeof raw === "number" || typeof raw === "string") && String(raw).trim() !== ""
      ? Number(raw)
      : Number.NaN;
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new Error("The server returned incomplete tier metrics.");
    }
    counts[tier] = parsed;
  }

  const total = USER_TIER_ORDER.reduce((sum, tier) => sum + counts[tier], 0);
  const percentages = Object.fromEntries(USER_TIER_ORDER.map((tier) => [tier, 0])) as Record<UserTier, number>;
  if (total > 0) {
    const shares = USER_TIER_ORDER.map((tier) => ({
      tier,
      exact: counts[tier] * 100 / total,
      floor: Math.floor(counts[tier] * 100 / total),
    }));
    let remaining = 100 - shares.reduce((sum, share) => sum + share.floor, 0);
    for (const share of [...shares].sort((a, b) =>
      (b.exact - b.floor) - (a.exact - a.floor))) {
      if (remaining <= 0) break;
      percentages[share.tier] = share.floor + 1;
      remaining -= 1;
    }
    for (const share of shares) {
      if (percentages[share.tier] === 0) percentages[share.tier] = share.floor;
    }
  }

  return { counts, total, percentages };
}
