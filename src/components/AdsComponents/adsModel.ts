// Ads rules with no browser or build-tool dependencies, so they can be checked with Node.
export type AdStatus = "live" | "scheduled" | "ended" | "inactive" | "archived";
export type AdStatusFilter = "all" | AdStatus;
export type AdSort = "newest" | "oldest" | "priority" | "title" | "impressions";

export const ADS_PAGE_SIZE = 10;
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type AdCapabilities = { archive: { available: boolean } };

// Shown before capabilities load or if they fail, so unavailable controls stay hidden.
export const UNAVAILABLE_CAPABILITIES: AdCapabilities = { archive: { available: false } };

export const normalizeCapabilities = (value: unknown): AdCapabilities => {
  const body = (value && typeof value === "object" ? value : {}) as { archive?: { available?: unknown } };
  return { archive: { available: body.archive?.available === true } };
};

export const buildAdsQuery = (input: { status: AdStatusFilter; search: string; sort: AdSort; page: number; limit?: number }) => {
  const params = new URLSearchParams({ status: input.status, sort: input.sort, page: String(input.page), limit: String(input.limit ?? ADS_PAGE_SIZE) });
  if (input.search.trim()) params.set("search", input.search.trim());
  return params.toString();
};

/** Why an ad can't be switched on, or null when it can. */
export const activationBlock = (ad: { status?: string }) =>
  ad.status === "archived" ? "Restore this ad from the archive first." : null;

export type AdAction = "activate" | "deactivate" | "archive" | "unarchive" | "delete";

export const actionCopy = (action: AdAction, title: string) => ({
  activate: { title: "Activate ad?", message: `"${title}" can start showing to Freemium users in the newsfeed, according to its schedule.`, confirm: "Activate ad", done: `"${title}" activated.`, danger: false },
  deactivate: { title: "Deactivate ad?", message: `"${title}" will stop showing in the newsfeed. You can activate it again later.`, confirm: "Deactivate ad", done: `"${title}" deactivated.`, danger: false },
  archive: { title: "Archive ad?", message: `"${title}" will be switched off and moved to Archived. Its media and numbers are kept.`, confirm: "Archive ad", done: `"${title}" archived.`, danger: false },
  unarchive: { title: "Restore ad?", message: `"${title}" will return to your ads as inactive. It will not show until you activate it.`, confirm: "Restore ad", done: `"${title}" restored as inactive.`, danger: false },
  delete: { title: "Delete ad?", message: `"${title}" will be removed from the app and its media deleted. This can't be undone.`, confirm: "Delete ad", done: `"${title}" deleted.`, danger: true },
})[action];

export const adsEmptyMessage = (input: { status: AdStatusFilter; search: string }) => {
  if (input.search.trim()) return "No ads match your search.";
  if (input.status === "all") return "No ads yet. Create one with ‘New ad’.";
  return `No ${input.status} ads right now.`;
};
