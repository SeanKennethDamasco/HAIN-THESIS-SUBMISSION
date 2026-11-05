export type VerifiedBackupState = "unknown" | "healthy" | "warning" | "critical";

export const deriveVerifiedSystemHealth = (input: {
  diagnosticsAvailable: boolean;
  activeErrors: number | null;
  backupState: VerifiedBackupState;
  performanceWarning: boolean;
}) => {
  const diagnosticsKnown = input.diagnosticsAvailable && input.activeErrors !== null;
  const activeErrors = diagnosticsKnown ? input.activeErrors : null;
  const criticalAlerts = (activeErrors ?? 0) + Number(input.backupState === "critical");
  const warningAlerts = Number(input.backupState === "warning") + Number(input.performanceWarning);
  const health =
    criticalAlerts > 0
      ? "critical"
      : warningAlerts > 0
        ? "warning"
        : !diagnosticsKnown || input.backupState === "unknown"
          ? "unknown"
          : "operational";

  return { activeErrors, criticalAlerts, warningAlerts, health } as const;
};