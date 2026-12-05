// A row in system_backups says a backup was recorded, not that one exists: the removed
// "Backup Now" action wrote success rows without copying any data. Health therefore
// depends only on independent verification (sql/027). Until a row has it, the answer is
// Unknown, and age limits apply only to a verified timestamp.
export const BACKUP_WARNING_HOURS = 24;
export const BACKUP_CRITICAL_HOURS = 7 * 24;

export type BackupHealthState = "unknown" | "healthy" | "warning" | "critical";
export type BackupHealth = {
  state: BackupHealthState;
  reason: string;
  verifiedAt: string | null;
  verificationSource: string | null;
  lastRecordAt: string | null;
};

type BackupRow = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const timeOf = (value: unknown) => {
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(text(value)).getTime();
  return text(value) && Number.isFinite(parsed) ? parsed : null;
};
const iso = (value: unknown) => { const time = timeOf(value); return time === null ? null : new Date(time).toISOString(); };
const recordTime = (row: BackupRow | undefined) => row ? iso(row.completed_at) ?? iso(row.started_at) ?? iso(row.created_at) : null;
const reportsFailure = (row: BackupRow) => /fail|error|corrupt/i.test(`${text(row.status)} ${text(row.integrity_status)}`);
const hasVerification = (row: BackupRow) => Boolean(text(row.verification_status));

/** `rows` are newest first. */
export const assessBackupHealth = (rows: BackupRow[], now = Date.now()): BackupHealth => {
  const latest = rows[0];
  const base = { verifiedAt: null, verificationSource: null, lastRecordAt: recordTime(latest) };
  const verification = rows.find(hasVerification);

  if (verification) {
    const status = text(verification.verification_status).toLowerCase();
    const source = text(verification.verification_source) || null;
    const verifiedAt = timeOf(verification.verified_at);
    if (status === "failed") {
      return { ...base, state: "critical", verificationSource: source, verifiedAt: iso(verification.verified_at), reason: "The latest backup verification failed." };
    }
    if (status === "passed" && source && verifiedAt !== null && verifiedAt <= now) {
      const ageHours = (now - verifiedAt) / 3_600_000;
      const result = { ...base, verificationSource: source, verifiedAt: new Date(verifiedAt).toISOString() };
      if (ageHours > BACKUP_CRITICAL_HOURS) return { ...result, state: "critical", reason: "The last verified backup is more than 7 days old." };
      if (ageHours > BACKUP_WARNING_HOURS) return { ...result, state: "warning", reason: "The last verified backup is more than 24 hours old." };
      return { ...result, state: "healthy", reason: "A recent backup was independently verified." };
    }
    return { ...base, state: "unknown", reason: "The backup verification record is incomplete, so it cannot be trusted." };
  }

  if (latest && reportsFailure(latest)) {
    return { ...base, state: "warning", reason: "The latest backup record reports a failure, and no backup has been independently verified." };
  }
  return {
    ...base,
    state: "unknown",
    reason: latest ? "Backup records exist, but none has been independently verified." : "No backup has been independently verified.",
  };
};

/** A failed read is Unknown too: not being able to check is not a backup problem or a pass. */
export const loadBackupHealth = async (query: (sql: string) => Promise<{ rows: BackupRow[] }>, now = Date.now()) => {
  try {
    const result = await query(
      `SELECT * FROM system_backups
       ORDER BY COALESCE(completed_at, started_at, created_at) DESC, backup_id DESC
       LIMIT 20`,
    );
    return assessBackupHealth(result.rows, now);
  } catch (error) {
    console.error("Backup health read failed:", error instanceof Error ? error.message : error);
    return { ...assessBackupHealth([], now), reason: "Backup records could not be read." };
  }
};
