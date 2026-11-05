import { validateTargetAgainstCatalog, type RecipeProvider } from "./recipeProvider";

export const DISCOVERY_RIGHTS_NOTICE =
  "Source links only. HAIN has not established storage or republication rights for additional provider recipes, so this preview does not copy, stage, or publish anything.";

const MAX_LIMIT = 24;

export class DiscoveryPreviewError extends Error {
  constructor(message: string) { super(message); this.name = "DiscoveryPreviewError"; }
}

type ReadOnlyQuery = (sql: string, values: unknown[]) => Promise<{ rows: Array<{ external_recipe_id: string }> }>;
type DiscoveryProvider = Pick<RecipeProvider, "id" | "label" | "attribution" | "listTargets" | "listCandidateSummaries">;

/**
 * Lists provider recipes for one catalog target as titles and source links. It
 * never fetches full recipe content and only reads which IDs were already imported.
 */
export const buildDiscoveryPreview = async (provider: DiscoveryProvider, query: ReadOnlyQuery, target: unknown, requestedLimit: unknown) => {
  const limit = requestedLimit === undefined ? 12 : Number(requestedLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new DiscoveryPreviewError(`limit must be an integer from 1 to ${MAX_LIMIT}.`);
  if (!provider.listCandidateSummaries) throw new DiscoveryPreviewError("This provider does not support discovery previews.");
  const validated = validateTargetAgainstCatalog(target, await provider.listTargets());
  if (!validated.ok) throw new DiscoveryPreviewError("Choose a category or area target from the current provider catalog.");

  const summaries = await provider.listCandidateSummaries(validated.target.key);
  const shown = summaries.slice(0, limit);
  const imported = shown.length
    ? await query(`SELECT external_recipe_id FROM recipe_import_sources WHERE provider = $1 AND external_recipe_id = ANY($2::text[])`, [provider.id, shown.map((item) => item.externalId)])
    : { rows: [] };
  const importedIds = new Set(imported.rows.map((row) => row.external_recipe_id));
  return {
    provider: { id: provider.id, label: provider.label, attribution: provider.attribution },
    target: { key: validated.target.key, label: validated.target.label },
    total: summaries.length,
    results: shown.map((item) => ({ ...item, alreadyImported: importedIds.has(item.externalId) })),
    rights: { status: "not_established" as const, notice: DISCOVERY_RIGHTS_NOTICE },
  };
};
