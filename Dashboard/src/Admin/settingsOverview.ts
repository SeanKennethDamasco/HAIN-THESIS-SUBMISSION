// Normalizes GET /api/settings/overview so Settings renders with sensible
// defaults when the response is partial, null, or malformed. Kept free of
// imports so it can be checked directly with Node.

export const DEFAULT_STATUS_OPTIONS = [
  { value: "All", label: "All" },
  { value: "Critical", label: "Critical" },
  { value: "Warning", label: "Warning" },
  { value: "Info", label: "Info" },
];
export const DEFAULT_PAGE_SIZE = 5;

export interface NormalizedSettingsOverview {
  reportTypes: { key: string; label: string; description: string; exportColumns: string[] }[];
  filters: {
    statuses: { value: string; label: string }[];
    defaultStatus: string;
    /** null means "use the current month" (computed by the caller). */
    defaultStartDate: string | null;
    defaultEndDate: string | null;
    pageSize: number;
  };
  backup: {
    started_at: string;
    completed_at?: string | null;
    status?: string;
    integrity_status?: string | null;
    notes?: string | null;
    triggered_by?: string | null;
  } | null;
  backupHealth: BackupHealthView;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);
const optionalText = (value: unknown): string | null => (typeof value === "string" ? value : null);

export type BackupHealthView = { state: "unknown" | "healthy" | "warning" | "critical"; label: string; reason: string; verifiedAt: string | null };

const BACKUP_LABELS = { unknown: "Unknown", healthy: "Healthy", warning: "Warning", critical: "Critical" } as const;

/** Only the server's verification decision counts. Anything else, including a success record, is Unknown. */
export const toBackupHealth = (value: unknown): BackupHealthView => {
  const body = record(value);
  const state = body.state === "healthy" || body.state === "warning" || body.state === "critical" ? body.state : "unknown";
  return {
    state,
    label: BACKUP_LABELS[state],
    reason: text(body.reason) ?? "Backup verification was not reported.",
    verifiedAt: text(body.verifiedAt),
  };
};

export const toSettingsOverview = (data: unknown): NormalizedSettingsOverview => {
  const body = record(data);
  const filters = record(body.filters);

  const reportTypes = (Array.isArray(body.reportTypes) ? body.reportTypes : [])
    .map(record)
    .filter((item) => text(item.label))
    .map((item) => ({
      key: text(item.key) ?? String(item.label),
      label: String(item.label),
      description: optionalText(item.description) ?? "",
      exportColumns: Array.isArray(item.exportColumns) ? item.exportColumns.filter((column): column is string => typeof column === "string") : [],
    }));

  const statuses = (Array.isArray(filters.statuses) ? filters.statuses : [])
    .map(record)
    .filter((item) => text(item.value))
    .map((item) => ({ value: String(item.value), label: text(item.label) ?? String(item.value) }));

  const pageSize = typeof filters.pageSize === "number" && Number.isInteger(filters.pageSize) && filters.pageSize > 0 && filters.pageSize <= 100
    ? filters.pageSize
    : DEFAULT_PAGE_SIZE;

  const backupRecord = record(body.backup);
  const backup = text(backupRecord.started_at)
    ? {
        started_at: String(backupRecord.started_at),
        completed_at: optionalText(backupRecord.completed_at),
        status: optionalText(backupRecord.status) ?? undefined,
        integrity_status: optionalText(backupRecord.integrity_status),
        notes: optionalText(backupRecord.notes),
        triggered_by: optionalText(backupRecord.triggered_by),
      }
    : null;

  return {
    reportTypes,
    filters: {
      statuses: statuses.length ? statuses : DEFAULT_STATUS_OPTIONS,
      defaultStatus: text(filters.defaultStatus) ?? "All",
      defaultStartDate: text(filters.defaultStartDate),
      defaultEndDate: text(filters.defaultEndDate),
      pageSize,
    },
    backup,
    backupHealth: toBackupHealth(body.backupHealth),
  };
};
