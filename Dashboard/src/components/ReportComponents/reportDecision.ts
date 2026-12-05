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

// These legacy identifiers remain in stored reports. Their supported effect is account-wide.
export function verifyReportSanctionResponse(resolution: string, response: unknown) {
  if (!isAccountSanctionResolution(resolution)) return;
  const expectedAction = ["temporary_suspend_posting", "restrict_profile"].includes(resolution) ? "suspend" : "ban";
  const restriction = response && typeof response === "object" && "accountRestriction" in response
    ? response.accountRestriction : null;
  if (!restriction || typeof restriction !== "object" ||
      !("scope" in restriction) || restriction.scope !== "account" ||
      !("action" in restriction) || restriction.action !== expectedAction ||
      !("status" in restriction) || restriction.status !== (expectedAction === "ban" ? "banned" : "suspended")) {
    throw new Error("The server did not confirm the account restriction. Refresh the report and account before retrying.");
  }
}
