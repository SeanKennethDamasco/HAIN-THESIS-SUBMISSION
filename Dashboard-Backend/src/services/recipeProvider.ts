// The small contract recipe ingestion needs from an external recipe source.
// TheMealDB is the only implementation today; the provider id doubles as the
// `provider` column in recipe_import_sources, runs, events, and target state.
import type { normalizeTheMealDbMeal } from "./theMealDbNormalizer";

export type NormalizedImportedRecipe = ReturnType<typeof normalizeTheMealDbMeal>;

export type RecipeTargetKind = "category" | "area" | "ingredient";

/** Target kinds an admin may enable. Ingredient keys parse but are not selectable yet. */
export const SELECTABLE_TARGET_KINDS: readonly RecipeTargetKind[] = ["category", "area"];

export interface ProviderTarget {
  /** Canonical namespaced key, e.g. "category:Seafood" or "area:Filipino". */
  key: string;
  kind: RecipeTargetKind;
  /** The provider's own value, e.g. "Seafood". */
  value: string;
  label: string;
  /** Recipes the provider lists for this target, or null when unknown. */
  candidateCount: number | null;
}

export interface RecipeProvider {
  id: string;
  label: string;
  attribution: { name: string; url: string };
  /** Selectable targets with at least one candidate recipe. */
  listTargets(): Promise<ProviderTarget[]>;
  /** When the cached catalog was built, or null before the first build. */
  catalogGeneratedAt?(): string | null;
  /** External recipe IDs for a target, in the provider's stable order. */
  listCandidateIds(targetKey: string): Promise<string[]>;
  /** Titles and source links for a target, for admin discovery previews. Never full recipe content. */
  listCandidateSummaries?(targetKey: string): Promise<{ externalId: string; title: string; sourceUrl: string }[]>;
  /** One raw external recipe, or throws when the provider has no details for it. */
  fetchRecipe(externalId: string): Promise<Record<string, unknown>>;
  normalize(raw: Record<string, unknown>): NormalizedImportedRecipe;
}

/**
 * The four targets that existed before namespaced keys. They stay valid as
 * stored values (configuration rows, cursor state, run history) and resolve to
 * the canonical key below.
 */
export const LEGACY_TARGET_ALIASES: Readonly<Record<string, string>> = {
  breakfast: "category:Breakfast",
  vegetarian: "category:Vegetarian",
  vegan: "category:Vegan",
  filipino: "area:Filipino",
};

// Mirrors the column limit (VARCHAR(50)) and migration 024's CHECK.
const NAMESPACED_KEY = /^(category|area|ingredient):([^:]{1,40})$/;
export const MAX_TARGET_KEY_LENGTH = 50;

/** Parses a legacy alias or a namespaced key; returns null for malformed keys. */
export const parseTargetKey = (key: unknown): { kind: RecipeTargetKind; value: string; canonical: string } | null => {
  if (typeof key !== "string" || key.length > MAX_TARGET_KEY_LENGTH) return null;
  const canonical = LEGACY_TARGET_ALIASES[key] ?? key;
  const match = NAMESPACED_KEY.exec(canonical);
  if (!match || match[2].trim() !== match[2] || !match[2]) return null;
  return { kind: match[1] as RecipeTargetKind, value: match[2], canonical };
};

export const toCanonicalTargetKey = (key: string) => parseTargetKey(key)?.canonical ?? null;

/** True when the key is well formed and its kind may be enabled by an admin. */
export const isSelectableTargetKey = (key: unknown) => {
  const parsed = parseTargetKey(key);
  return Boolean(parsed && SELECTABLE_TARGET_KINDS.includes(parsed.kind));
};

/**
 * A key is usable for import only when it is well formed, selectable, and the
 * provider currently lists candidates for it. Empty or unknown targets are rejected.
 */
export const validateTargetAgainstCatalog = (key: unknown, catalog: ProviderTarget[]) => {
  const parsed = parseTargetKey(key);
  if (!parsed) return { ok: false as const, reason: "malformed" as const };
  if (!SELECTABLE_TARGET_KINDS.includes(parsed.kind)) return { ok: false as const, reason: "kind_not_selectable" as const };
  const entry = catalog.find((target) => target.key === parsed.canonical);
  if (!entry) return { ok: false as const, reason: "unknown_target" as const };
  if (entry.candidateCount === 0) return { ok: false as const, reason: "empty_target" as const };
  return { ok: true as const, target: entry };
};
