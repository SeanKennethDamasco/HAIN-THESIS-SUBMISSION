export const AUTO_APPROVE_CLEAN_POSTS_KEY =
  "hain-admin-auto-approve-clean-posts";
export const AUTO_REJECT_VIOLATION_POSTS_KEY =
  "hain-admin-auto-reject-violation-posts";

export const readModerationAutomationSetting = (key: string) =>
  localStorage.getItem(key) === "true";

export const writeModerationAutomationSetting = (
  key: string,
  enabled: boolean,
) => {
  localStorage.setItem(key, String(enabled));
  window.dispatchEvent(
    new CustomEvent("hain-moderation-automation-settings-change"),
  );
};
