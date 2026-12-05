export type DesiredPolicyResponse<TPolicy> = { draft: TPolicy | null; active: TPolicy | null };

/** Reject empty/invalid successful responses before components read policy fields. */
export const parseDesiredPolicyResponse = <TPolicy,>(value: unknown): DesiredPolicyResponse<TPolicy> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const response = value as Record<string, unknown>;
  if (!("draft" in response) || !("active" in response)) return null;
  if ((response.draft !== null && typeof response.draft !== "object") || (response.active !== null && typeof response.active !== "object")) return null;
  return response as DesiredPolicyResponse<TPolicy>;
};

export const parseSavedDraft = <TPolicy extends { version: number }>(value: unknown): TPolicy | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const draft = (value as { draft?: unknown }).draft;
  if (!draft || typeof draft !== "object" || !Number.isFinite((draft as { version?: unknown }).version)) return null;
  return draft as TPolicy;
};
