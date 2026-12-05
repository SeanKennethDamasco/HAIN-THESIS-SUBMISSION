import {
  LEGACY_TARGET_ALIASES,
  SELECTABLE_TARGET_KINDS,
  toCanonicalTargetKey,
  type ProviderTarget,
  type RecipeProvider,
  type RecipeTargetKind,
} from "./recipeProvider";
import type { RecipeImportTargetConfiguration } from "./recipeImportConfiguration";

export interface TargetCatalogEntry {
  provider: string;
  key: string;
  kind: RecipeTargetKind;
  label: string;
  candidateCount: number | null;
  /** The stored key when a legacy alias is configured for this target. */
  legacyKey: string | null;
  configured: boolean;
  enabled: boolean;
}

export interface TargetCatalogResponse {
  provider: { id: string; label: string; attribution: { name: string; url: string } };
  kinds: { kind: RecipeTargetKind; selectable: boolean }[];
  /** When the provider catalog was built; counts are approximate for display. */
  generatedAt: string | null;
  targets: TargetCatalogEntry[];
}

const legacyKeyFor = (canonical: string) =>
  Object.entries(LEGACY_TARGET_ALIASES).find(([, key]) => key === canonical)?.[0] ?? null;

/** Shapes the provider catalog for the dashboard target picker, marking configured targets. */
export const buildTargetCatalogResponse = (
  provider: Pick<RecipeProvider, "id" | "label" | "attribution">,
  catalog: ProviderTarget[],
  configuredTargets: Pick<RecipeImportTargetConfiguration, "target" | "enabled">[],
  generatedAt: string | null = null,
): TargetCatalogResponse => {
  const configured = new Map<string, boolean>();
  for (const entry of configuredTargets) {
    const canonical = toCanonicalTargetKey(entry.target);
    if (canonical) configured.set(canonical, entry.enabled);
  }
  return {
    provider: { id: provider.id, label: provider.label, attribution: provider.attribution },
    generatedAt,
    kinds: (["category", "area", "ingredient"] as const).map((kind) => ({ kind, selectable: SELECTABLE_TARGET_KINDS.includes(kind) })),
    targets: catalog
      .filter((target) => SELECTABLE_TARGET_KINDS.includes(target.kind) && (target.candidateCount ?? 0) > 0)
      .map((target) => ({
        provider: provider.id,
        key: target.key,
        kind: target.kind,
        label: target.label,
        candidateCount: target.candidateCount,
        legacyKey: legacyKeyFor(target.key),
        configured: configured.has(target.key),
        enabled: configured.get(target.key) ?? false,
      })),
  };
};
