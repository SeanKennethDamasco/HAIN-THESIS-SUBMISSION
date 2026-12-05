export const TAXONOMY_DIMENSION_IDS = ["cuisine", "region", "ingredients", "allergens", "dietaryTags", "foodCategory", "mealType", "courseType"] as const;
export type TaxonomyDimensionId = typeof TAXONOMY_DIMENSION_IDS[number];
export type TaxonomyDimension = { id: string; label: string; column: string; cardinality: "single" | "multiple"; vocabulary: "controlled" | "free_text"; values: string[] | null; source: string; safetyCritical: boolean };
export type TaxonomyQualityIssue = { dimension: string; severity: "warning"; title: string; detail: string };
export type TaxonomyResponse = { dimensions: TaxonomyDimension[]; qualityIssues: TaxonomyQualityIssue[]; missingDimensions: string[] };

export const parseTaxonomyResponse = (body: unknown): TaxonomyResponse => {
  if (!body || typeof body !== "object" || !Array.isArray((body as { dimensions?: unknown }).dimensions)) {
    throw new Error("The Admin Server returned an incomplete taxonomy response.");
  }
  const response = body as { dimensions: TaxonomyDimension[]; qualityIssues?: TaxonomyQualityIssue[] };
  const dimensions = response.dimensions.filter((dimension) => dimension && typeof dimension.id === "string");
  const found = new Set(dimensions.map((dimension) => dimension.id));
  return {
    dimensions,
    qualityIssues: Array.isArray(response.qualityIssues) ? response.qualityIssues : [],
    missingDimensions: TAXONOMY_DIMENSION_IDS.filter((id) => !found.has(id)),
  };
};

export const orderedTaxonomyDimensions = (dimensions: TaxonomyDimension[]) => [...dimensions].sort((a, b) => {
  const left = TAXONOMY_DIMENSION_IDS.indexOf(a.id as TaxonomyDimensionId);
  const right = TAXONOMY_DIMENSION_IDS.indexOf(b.id as TaxonomyDimensionId);
  return (left < 0 ? Number.MAX_SAFE_INTEGER : left) - (right < 0 ? Number.MAX_SAFE_INTEGER : right);
});

export const loadRecipeTaxonomy = async (apiUrl: string, token: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<TaxonomyResponse> => {
  const response = await fetcher(`${apiUrl}/api/recipes/taxonomy`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || `Taxonomy request failed (${response.status}).`);
  return parseTaxonomyResponse(body);
};
