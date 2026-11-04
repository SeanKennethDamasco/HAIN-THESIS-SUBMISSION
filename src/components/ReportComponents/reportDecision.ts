const ACCOUNT_SANCTION_RESOLUTIONS = new Set([
  "temporary_suspend_posting",
  "permanent_ban_posting",
  "ban_user_from_commenting",
  "restrict_profile",
  "ban_user",
]);

export const isAccountSanctionResolution = (resolution: string | null | undefined) =>
  resolution != null && ACCOUNT_SANCTION_RESOLUTIONS.has(resolution);

export const canUndoReportResolution = (resolution: string | null | undefined) =>
  !isAccountSanctionResolution(resolution);
