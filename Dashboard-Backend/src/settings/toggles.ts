export type SettingToggleKey =
  | "auto_approve_recipe_submissions"
  | "auto_approve_reject_flagged_content"
  | "new_admin_accounts_require_approval"
  | "maintenance_mode";

export const settingToggleAccess: Record<SettingToggleKey, string[]> = {
  auto_approve_recipe_submissions: ["super_admin", "admin"],
  auto_approve_reject_flagged_content: ["super_admin", "admin", "moderator"],
  new_admin_accounts_require_approval: ["super_admin"],
  maintenance_mode: ["super_admin"],
};

export const settingToggleLabels: Record<SettingToggleKey, string> = {
  auto_approve_recipe_submissions: "Auto-approve recipe submissions",
  auto_approve_reject_flagged_content: "Auto-approve/reject flagged content",
  new_admin_accounts_require_approval: "New admin accounts require approval before login",
  maintenance_mode: "Maintenance mode",
};

export const settingToggleKeys = Object.keys(
  settingToggleAccess,
) as SettingToggleKey[];

export const isSettingToggleKey = (key: string): key is SettingToggleKey =>
  Object.prototype.hasOwnProperty.call(settingToggleAccess, key);
