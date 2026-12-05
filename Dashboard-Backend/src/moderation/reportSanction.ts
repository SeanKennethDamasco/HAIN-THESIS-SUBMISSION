import type { LegacyModerationAction } from "./legacyModerationAction";

export function reportSanctionAction(reportType: string, resolution: string): LegacyModerationAction | null {
  if (
    (reportType === "post" && resolution === "temporary_suspend_posting") ||
    (reportType === "user" && resolution === "restrict_profile")
  ) return "suspend";

  if (
    (reportType === "post" && resolution === "permanent_ban_posting") ||
    (reportType === "comment" && resolution === "ban_user_from_commenting") ||
    (reportType === "user" && resolution === "ban_user")
  ) return "ban";

  return null;
}
