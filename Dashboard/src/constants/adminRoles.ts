// Display names for admin roles. The identifiers ("super_admin", "admin",
// "moderator") are what the API, JWT, and database use and must not change;
// only the labels below are shown to people.

export const ADMIN_ROLES = ["super_admin", "admin", "moderator"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: "System Administrator",
  admin: "Admin",
  moderator: "Moderator",
};

/** What each role can reach, matching the view access rules in pages/home.tsx. */
export const ROLE_ACCESS_SUMMARY: Record<AdminRole, string> = {
  super_admin:
    "Full access, including Admin Management, Audit Logs, role changes, and allergen approval.",
  admin:
    "Dashboard, System Health, Users, Recipes, Ads, Content Moderation, Reports, Notifications, and Settings. No Admin Management or Audit Logs.",
  moderator: "Content Moderation, Reports, Notifications, and Settings only.",
};

export const isAdminRole = (value: unknown): value is AdminRole =>
  typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);

/** Display label for any role value, including unknown or missing ones. */
export const getRoleLabel = (role: unknown, fallback = "Admin"): string =>
  isAdminRole(role) ? ROLE_LABELS[role] : fallback;

/** Shorthand for messages that name the most privileged role. */
export const SYSTEM_ADMIN_LABEL = ROLE_LABELS.super_admin;
