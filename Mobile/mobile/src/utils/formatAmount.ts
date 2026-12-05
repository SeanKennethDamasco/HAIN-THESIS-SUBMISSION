import { MeasurementFormat, useMeasurementStore } from "../store/measurementStore";

// Kitchen fractions we show as glyphs (closest match wins).
const FRACTIONS: [number, string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [3 / 8, "⅜"],
  [1 / 2, "½"],
  [5 / 8, "⅝"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [7 / 8, "⅞"],
];
const GLYPH_VALUE: Record<string, number> = {
  "⅛": 1 / 8, "¼": 1 / 4, "⅓": 1 / 3, "⅜": 3 / 8, "½": 1 / 2,
  "⅝": 5 / 8, "⅔": 2 / 3, "¾": 3 / 4, "⅞": 7 / 8, "⅕": 1 / 5, "⅙": 1 / 6,
};

/** 0.5 → "0.5", 1.333 → "1.33" (max 2 decimals, no trailing zeros). */
function toDecimal(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

/** 0.5 → "½", 1.25 → "1¼", 0.333 → "⅓"; odd values (0.2) stay decimal. */
function toFraction(n: number): string {
  if (n < 0) return `-${toFraction(-n)}`;
  let whole = Math.floor(n);
  const rest = n - whole;
  if (rest < 0.04) return String(whole);
  if (rest > 0.96) return String(whole + 1);
  let best: [number, string] | null = null;
  for (const f of FRACTIONS) {
    const err = Math.abs(rest - f[0]);
    if (err < 0.035 && (!best || err < Math.abs(rest - best[0]))) best = f;
  }
  if (!best) return toDecimal(n);
  return whole > 0 ? `${whole}${best[1]}` : best[1];
}

/** Formats a number in the chosen style. */
export function formatNumber(n: number, format: MeasurementFormat): string {
  if (!isFinite(n)) return "";
  return format === "fraction" ? toFraction(n) : toDecimal(n);
}

const NUMBER_TOKEN =
  /(\d+)\s+(\d+)\/(\d+)|(\d+)\s*([⅛¼⅓⅜½⅝⅔¾⅞⅕⅙])|(\d+)\/(\d+)|([⅛¼⅓⅜½⅝⅔¾⅞⅕⅙])|(\d*\.\d+|\d+)/g;

/**
 * Formats an amount that may be a number or text ("0.5", "1 1/2 cups",
 * "½ tsp", "2-3"). Every number inside is rewritten in the chosen style;
 * words are left as they are.
 */
export function formatAmount(
  amount: number | string | null | undefined,
  format: MeasurementFormat,
): string {
  if (amount == null || amount === "") return "";
  if (typeof amount === "number") return formatNumber(amount, format);
  return String(amount).replace(
    NUMBER_TOKEN,
    (m, mw, mn, md, gw, gg, fn, fd, glyph, num) => {
      let value: number;
      if (mw) value = Number(mw) + (Number(md) ? Number(mn) / Number(md) : 0);
      else if (gw) value = Number(gw) + (GLYPH_VALUE[gg] ?? 0);
      else if (fn) value = Number(fd) ? Number(fn) / Number(fd) : NaN;
      else if (glyph) value = GLYPH_VALUE[glyph] ?? NaN;
      else value = Number(num);
      return isFinite(value) ? formatNumber(value, format) : m;
    },
  );
}

/** Hook: an amount formatter that follows the app-wide Decimal / Fraction choice. */
export function useFormatAmount() {
  const format = useMeasurementStore((s) => s.format);
  return (amount: number | string | null | undefined) => formatAmount(amount, format);
}
