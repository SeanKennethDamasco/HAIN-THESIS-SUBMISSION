export type AutomationSetting = "enabled" | "disabled" | "invalid";

export const getAutomationSetting = (value: string | undefined): AutomationSetting => {
  if (value === undefined || value.trim() === "") return "disabled";
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return "enabled";
  if (normalized === "false") return "disabled";
  return "invalid";
};

export const startAutomationIfEnabled = (value: string | undefined, start: () => void): AutomationSetting => {
  const setting = getAutomationSetting(value);
  if (setting === "enabled") start();
  return setting;
};
