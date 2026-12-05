/**
 * Spelling-tolerant food search. Filipino dishes and ingredients are spelled
 * several ways ("lechon"/"letson", "pancit"/"pansit", "caldereta"/
 * "kaldereta", "chicharon"/"tsitsaron", "kare-kare"/"karekare"), so search
 * compares a "food key" of both sides instead of the raw text:
 * lowercase, accents dropped, ñ→ny, ch→ts, qu→k, c→s before e/i/y, other
 * c→k, ph/f→p, z→s, ll→ly, e→i and o→u (litson/lechon, tosino/tocino),
 * everything but letters and digits removed, and doubled letters collapsed.
 *
 * foodSearchKey (JS) and foodSearchKeySql (Postgres) must apply the same
 * steps in the same order.
 */
import { TAGALOG_TO_ENGLISH } from "./tagalogIngredients.js";

export function foodSearchKey(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/ñ/g, "ny")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ch/g, "ts")
    .replace(/qu/g, "k")
    .replace(/c([eiy])/g, "s$1")
    .replace(/c/g, "k")
    .replace(/ph/g, "f")
    .replace(/f/g, "p")
    .replace(/z/g, "s")
    .replace(/ll/g, "ly")
    .replace(/e/g, "i")
    .replace(/o/g, "u")
    .replace(/[^a-z0-9]+/g, "")
    .replace(/(.)\1+/g, "$1");
}

/** The same key computed in SQL for a column/expression. */
export function foodSearchKeySql(expr) {
  let e = `LOWER(COALESCE(${expr}, ''))`;
  e = `REPLACE(${e}, 'ñ', 'ny')`;
  e = `TRANSLATE(${e}, 'áàâäãåéèêëíìîïóòôöõúùûüý', 'aaaaaaeeeeiiiiooooouuuuy')`;
  e = `REPLACE(${e}, 'ch', 'ts')`;
  e = `REPLACE(${e}, 'qu', 'k')`;
  e = `REGEXP_REPLACE(${e}, 'c([eiy])', 's\\1', 'g')`;
  e = `REPLACE(${e}, 'c', 'k')`;
  e = `REPLACE(${e}, 'ph', 'f')`;
  e = `REPLACE(${e}, 'f', 'p')`;
  e = `REPLACE(${e}, 'z', 's')`;
  e = `REPLACE(${e}, 'll', 'ly')`;
  e = `TRANSLATE(${e}, 'eo', 'iu')`;
  e = `REGEXP_REPLACE(${e}, '[^a-z0-9]+', '', 'g')`;
  e = `REGEXP_REPLACE(${e}, '(.)\\1+', '\\1', 'g')`;
  return e;
}

const ENGLISH_TO_TAGALOG = Object.entries(TAGALOG_TO_ENGLISH).reduce((map, [tagalog, english]) => {
  if (tagalog.includes("(")) return map;
  (map[english] ||= []).push(tagalog);
  return map;
}, {});

/**
 * The query plus Tagalog/English equivalents ("baboy" → also "pork",
 * "sinigang na baboy" → also "sinigang na pork"), as food keys.
 */
export function foodSearchVariants(term) {
  const clean = String(term ?? "").toLowerCase().trim().replace(/\s+/g, " ");
  const phrases = new Set([clean]);
  const swap = (from, to) => {
    if (!from || !to || from === to) return;
    const re = new RegExp(`(^|\\s)${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\s|$)`, "g");
    if (re.test(clean)) phrases.add(clean.replace(re, `$1${to}`));
  };
  for (const [tagalog, english] of Object.entries(TAGALOG_TO_ENGLISH)) {
    if (tagalog.includes("(")) continue;
    swap(tagalog, english);
  }
  for (const [english, tagalogs] of Object.entries(ENGLISH_TO_TAGALOG)) {
    for (const tagalog of tagalogs) swap(english, tagalog);
  }
  const keys = [...phrases].map(foodSearchKey).filter((k) => k.length >= 3);
  return [...new Set(keys)].slice(0, 8);
}

/**
 * Postgres regex matching any variant against a food key, e.g. "(letson)".
 * Keys only contain [a-z0-9], so no escaping is needed. null when the
 * query is too short to match loosely.
 */
export function foodSearchPattern(term) {
  const variants = foodSearchVariants(term);
  return variants.length ? `(${variants.join("|")})` : null;
}
