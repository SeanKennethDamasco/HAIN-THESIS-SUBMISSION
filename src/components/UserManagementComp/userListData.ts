export type UserListStatus =
  | "active"
  | "suspended"
  | "banned"
  | "inactive"
  | "pending_deletion"
  | "archived"
  | "unknown";

const statuses = new Set<UserListStatus>([
  "active", "suspended", "banned", "inactive", "pending_deletion", "archived",
]);

export interface UserListRecord {
  user_id: string;
  first_name: string;
  last_name: string | null;
  display_name: string;
  email: string;
  profile_image_url: string | null;
  subscription_tier: string;
  created_at: string | null;
  status: UserListStatus;
  suspended_until: string | null;
  ban_type: string | null;
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function normalizeUserListRecord(value: unknown): UserListRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const userId = optionalText(row.user_id);
  if (!userId) return null;

  const firstName = optionalText(row.first_name) ?? "";
  const lastName = optionalText(row.last_name);
  const email = optionalText(row.email) ?? "";
  const displayName = optionalText(row.display_name) ??
    ([firstName, lastName].filter(Boolean).join(" ") || email || "Unknown user");
  const rawStatus = optionalText(row.status)?.toLowerCase();

  return {
    user_id: userId,
    first_name: firstName,
    last_name: lastName,
    display_name: displayName,
    email,
    profile_image_url: optionalText(row.profile_image_url),
    subscription_tier: optionalText(row.subscription_tier) ?? "unknown",
    created_at: optionalText(row.created_at),
    status: rawStatus && statuses.has(rawStatus as UserListStatus)
      ? rawStatus as UserListStatus
      : "unknown",
    suspended_until: optionalText(row.suspended_until),
    ban_type: optionalText(row.ban_type),
  };
}

export function parseUserListResponse(value: unknown): {
  users: UserListRecord[];
  total: number | null;
  unfilteredTotal: number | null;
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The server returned an invalid user list. Try again.");
  }
  const body = value as Record<string, unknown>;
  if (!Array.isArray(body.users)) {
    throw new Error("The server returned an invalid user list. Try again.");
  }
  const users = body.users.map(normalizeUserListRecord);
  if (users.some((user) => user === null)) {
    throw new Error("The server returned incomplete user data. Refresh the list to try again.");
  }
  const counts = body.counts && typeof body.counts === "object" && !Array.isArray(body.counts)
    ? body.counts as Record<string, unknown>
    : {};
  const countValue = (candidate: unknown): number | null =>
    typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0
      ? candidate
      : null;
  const total = countValue(body.total);
  if (total === null) {
    throw new Error("The server returned invalid user pagination data. Try again.");
  }

  return {
    users: users as UserListRecord[],
    total,
    unfilteredTotal: countValue(counts.total),
  };
}

export function parseUserStats(value: unknown): {
  total: number | null;
  active: number | null;
  suspended: number | null;
  banned: number | null;
} {
  const empty = { total: null, active: null, suspended: null, banned: null };
  if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
  const counts = (value as Record<string, unknown>).counts;
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) return empty;
  const record = counts as Record<string, unknown>;
  const count = (key: string): number | null => {
    const candidate = record[key];
    return typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0
      ? candidate
      : null;
  };
  return { total: count("total"), active: count("active"), suspended: count("suspended"), banned: count("banned") };
}

export function formatUserCreatedAt(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatUserJoinedAt(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export function formatUserStatus(status: UserListStatus): string {
  return status === "unknown" ? "unknown" : status.replace(/_/g, " ");
}
