export const deriveSystemHealth = (input: {
  diagnosticsAvailable: boolean;
  activeErrors: number | null;
  backupWarning: boolean;
  performanceWarning: boolean;
}) => {
  const activeErrors = input.diagnosticsAvailable ? input.activeErrors : null;
  const warningAlerts = Number(input.backupWarning) + Number(input.performanceWarning);
  const health = activeErrors === null
    ? "unknown"
    : activeErrors > 0
      ? "critical"
      : warningAlerts > 0
        ? "warning"
        : "operational";
  return { activeErrors, warningAlerts, criticalAlerts: activeErrors ?? 0, health } as const;
};
