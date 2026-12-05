/**
 * Quantity units shared by the pantry, grocery list and recipe-post forms.
 * Count units are whole numbers only ("0.2 pcs of garlic" makes no sense);
 * weight/volume units allow decimals (0.5 kg, 1.5 L). The server checks the
 * same rule (server/src/utils/units.js).
 */
export const WEIGHT_VOLUME_UNITS = ["kg", "g", "L", "ml", "cups", "tbsp", "tsp", "oz", "lbs"] as const;

export const COUNT_UNITS = [
  "pcs", "cloves", "heads", "bunches", "packs", "cans", "bottles", "sachets", "slices", "whole",
] as const;

/** Dropdown order: common weight/volume first, then counted units. */
export const QUANTITY_UNITS = [...WEIGHT_VOLUME_UNITS, ...COUNT_UNITS] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

const WHOLE_NUMBER_UNITS = new Set<string>(COUNT_UNITS);

export const isWholeNumberUnit = (unit: string | null | undefined): boolean =>
  !!unit && WHOLE_NUMBER_UNITS.has(unit.trim().toLowerCase());

/** Keyboard for the amount field: no decimal point for count units. */
export const amountKeyboardFor = (unit: string | null | undefined) =>
  isWholeNumberUnit(unit) ? ("number-pad" as const) : ("decimal-pad" as const);

/** Error message when `quantity` doesn't suit `unit`, or null when it's fine. */
export function validateAmountForUnit(quantity: string | null | undefined, unit: string | null | undefined): string | null {
  const trimmed = String(quantity ?? "").trim();
  if (!trimmed) return null; // quantity is optional
  const value = Number(trimmed);
  if (Number.isNaN(value)) return "Enter a valid number.";
  if (value < 0) return "Quantity can't be negative.";
  if (isWholeNumberUnit(unit) && !Number.isInteger(value)) {
    return `"${unit}" must be a whole number — no decimals.`;
  }
  return null;
}
