export interface UserStatusAggregate {
  status: string | null;
  is_active: boolean | null;
  count: number | string;
}

export interface UserAccountCounts {
  total: number;
  active: number;
  suspended: number;
  banned: number;
  inactive: number;
  pendingDeletion: number;
}

export function deriveUserAccountCounts(rows: UserStatusAggregate[]): UserAccountCounts {
  const counts: UserAccountCounts = {
    total: 0,
    active: 0,
    suspended: 0,
    banned: 0,
    inactive: 0,
    pendingDeletion: 0,
  };

  for (const row of rows) {
    const amount = Number(row.count);
    if (!Number.isSafeInteger(amount) || amount < 0) continue;
    counts.total += amount;

    switch (row.status) {
      case "active":
        counts[row.is_active === true ? "active" : "inactive"] += amount;
        break;
      case "suspended":
        counts.suspended += amount;
        break;
      case "banned":
        counts.banned += amount;
        break;
      case "pending_deletion":
        counts.pendingDeletion += amount;
        break;
      case "inactive":
        counts.inactive += amount;
        break;
    }
  }

  return counts;
}
