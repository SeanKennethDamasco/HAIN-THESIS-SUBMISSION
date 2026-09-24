/**
 * Normalizes a recipe's `ingredients` column into a plain array of
 * { name, amount, unit, preparation }.
 *
 * The dataset stores ingredients in more than one shape:
 *  - a JSON array (most recipes)
 *  - a JSON *string* holding array text, sometimes not valid JSON because of
 *    bare fractions like `"quantity": 1/2`
 *  - an object grouped by section, e.g. { "For Assembly": [...], "Sauce": [...] }
 *  - an array of groups, e.g. [{ group: "filling", items: [...] }]
 * and quantities that aren't plain numbers ("1/2", "1 1/2", "a pinch").
 * Reading these in SQL (jsonb_array_elements / ::numeric) threw errors, which
 * the app showed as "Recipe not found".
 */

/** "2" → 2, "0.5" → 0.5, "1/2" → 0.5, "1 1/2" → 1.5; anything else → null. */
export function parseQuantity(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (mixed && Number(mixed[3]) !== 0) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (fraction && Number(fraction[2]) !== 0) return Number(fraction[1]) / Number(fraction[2]);
  return null;
}

function parseIngredientText(text) {
  try {
    return JSON.parse(text);
  } catch {
    // Quote bare numbers/fractions after "quantity": so it becomes valid JSON.
    const repaired = text.replace(/("quantity"\s*:\s*)([0-9][0-9./ ]*[0-9]|[0-9])(\s*[,}])/g, '$1"$2"$3');
    for (const candidate of [repaired, `{"main": ${repaired.trim()}}`]) {
      // Second try: a section object missing its outer braces,
      // e.g. `[...], "dressing": [...]`.
      try {
        return JSON.parse(candidate);
      } catch {
        // try the next repair
      }
    }
    return [];
  }
}

function toArray(raw) {
  if (raw == null) return [];
  if (typeof raw === "string") return toArray(parseIngredientText(raw));
  if (Array.isArray(raw)) {
    // Arrays of groups — [{ group|layer, items: [...] }] — flatten the items.
    return raw.flatMap((entry) =>
      entry && typeof entry === "object" && !Array.isArray(entry) && Array.isArray(entry.items) && !entry.name
        ? entry.items
        : [entry],
    );
  }
  if (typeof raw === "object") {
    // Grouped by section → flatten every section's list, in order.
    return Object.values(raw).flatMap((section) => (Array.isArray(section) ? section : []));
  }
  return [];
}

export function normalizeIngredients(raw) {
  return toArray(raw)
    .map((ing) => {
      if (typeof ing === "string") {
        const name = ing.trim();
        return name ? { name, amount: 1, unit: "pc" } : null;
      }
      if (!ing || typeof ing !== "object") return null;
      const name = String(ing.name ?? ing.ingredient ?? "").trim();
      if (!name) return null;
      const quantity = parseQuantity(ing.quantity ?? ing.amount);
      const rawQuantity = String(ing.quantity ?? ing.amount ?? "").trim();
      return {
        name,
        // Keep text like "a pinch" when it isn't a number.
        amount: quantity ?? (rawQuantity || 1),
        unit: ing.unit || "pc",
        preparation: ing.preparation || undefined,
      };
    })
    .filter(Boolean);
}
