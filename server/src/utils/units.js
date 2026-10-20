/**
 * Units counted in whole pieces — decimals are rejected for these. Mirrors
 * COUNT_UNITS in the mobile app's constants/units.ts. Weight/volume units
 * (kg, g, L, ml, cups, tbsp, tsp, …) allow decimals.
 */
export const WHOLE_NUMBER_UNITS = new Set([
  "pcs", "cloves", "heads", "bunches", "packs", "cans", "bottles", "sachets", "slices", "whole",
]);

/** Error message when `quantity` doesn't suit `unit`, or null when it's fine. */
export function validateQuantityForUnit(quantity, unit) {
  if (quantity === undefined || quantity === null || quantity === "") return null;
  const value = Number(quantity);
  if (Number.isNaN(value)) return "Enter a valid number for quantity.";
  if (value < 0) return "Quantity can't be negative.";
  if (unit && WHOLE_NUMBER_UNITS.has(String(unit).trim().toLowerCase()) && !Number.isInteger(value)) {
    return `"${unit}" must be a whole number — no decimals.`;
  }
  return null;
}
