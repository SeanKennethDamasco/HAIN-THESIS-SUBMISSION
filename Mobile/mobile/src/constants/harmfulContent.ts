/**
 * Instant check for violent "food" posts: a cooking or eating verb applied to
 * a person, child or pet — "nagluto ako ng baby", "I cook bata", "kinain ko
 * yung aso", "adobong aso", "cooked my dog". English, Tagalog and Taglish.
 *
 * Kept narrow on purpose so normal posts pass:
 *   - real foods named after them: baby back ribs, baby squid, baby corn…
 *   - family captions: "cooked FOR my baby", "cooking WITH my kids" (the
 *     verb must act on the person/pet directly, only articles in between)
 * The AI review (services/postModeration.js) catches everything subtler.
 * Copy of server/src/utils/harmfulContent.js (the server has the final say) — keep them in sync.
 */

// People and pets (singular/plural, English and Filipino).
const NOUN =
  "(?:baby|babies|bebe|sanggol|bata|mga bata|tao|human|humans|person|people|child|children|kid|kids|anak|aso|dog|dogs|puppy|puppies|tuta|pusa|cat|cats|kitten|kittens|kuting)";

// Words after the noun that make it a real food or a harmless phrase.
const FOOD_AFTER =
  "(?!\\s+(?:back|ribs?|squid|pusit|corn|carrots?|potato(?:e)?s?|spinach|bok|octopus|shrimps?|kangkong|pechay|tomato(?:e)?s?|onions?|lettuce|kale|cucumbers?|eggplants?|peppers?|food|formula|cereal|puree|meals?|menu|lunch|snacks?|favorites?|favourites?|friendly|approved|sized?|s)\\b)";

const EN_VERB =
  "(?:cook|cooks|cooked|cooking|fry|fries|fried|frying|boil|boils|boiled|boiling|grill|grilled|grilling|roast|roasted|roasting|bake|baked|baking|eat|eats|ate|eating|eaten|chop|chopped|kill|killed|slaughter|slaughtered|butcher|butchered)";
const EN_ARTICLE = "(?:\\s+(?:a|an|the|my|our|your|some|this|that|his|her|their))?";

// Tagalog focus decides which marker points at what was cooked/eaten:
//   actor focus  (nagluto, kumain…): "nagluto ako NG baby"  — ng = the thing cooked
//                                    ("kumain ANG bata ng adobo" = the child ate: fine)
//   object focus (niluto, kinain…):  "niluto ko ANG/YUNG bata" — ang/yung = the thing cooked
//                                    ("kinain NG bata ang adobo" = the child ate it: fine)
const TL_ACTOR_VERB =
  "(?:nagluto|magluto|nagluluto|magluluto|nagprito|magprito|naglaga|maglaga|nag-ihaw|nagihaw|mag-ihaw|kumain|kakain|kumakain|pumatay|kumatay)";
const TL_OBJECT_VERB =
  "(?:niluto|niluluto|lutuin|lulutuin|iluto|iluluto|prinito|pinirito|iprito|piprituhin|nilaga|nilagang|inihaw|iihawin|ihawin|kinain|kakainin|kinakain|kainin|kinatay|katayin|kakatayin|pinatay|patayin|ginisa|gisahin|inadobo)";
const TL_PRONOUN = "(?:\\s+(?:ako|ko|kami|namin|tayo|natin|siya|niya|sila|nila|mo|ka|kayo|ninyo|nyo))?";
const TL_OBJECT_OF_ACTOR = "\\s+(?:ng|nang)(?:\\s+mga)?";
const TL_OBJECT_OF_OBJECT = "\\s+(?:ang|yung|iyong|ung|si)(?:\\s+mga)?";

const DISH_BEFORE =
  "(?:adobong|adobo|sinigang na|sinigang|nilagang|pritong|inihaw na|lechon na|lechong|tinolang|kalderetang|kaldereta|sisig na|pinaksiw na|paksiw na)";
const DISH_AFTER = "(?:adobo|soup|stew|curry|steak|bbq|barbecue|sisig|sinigang|tinola|kaldereta|lechon|burger|meat)";

const PATTERNS = [
  // "cook bata", "cooked a baby", "ate my dog"
  new RegExp(`\\b${EN_VERB}${EN_ARTICLE}\\s+${NOUN}\\b${FOOD_AFTER}`, "g"),
  // "nagluto ako ng baby", "kumain kami ng aso"
  new RegExp(`\\b${TL_ACTOR_VERB}${TL_PRONOUN}${TL_OBJECT_OF_ACTOR}\\s+${NOUN}\\b${FOOD_AFTER}`, "g"),
  // "niluto ko ang bata", "kinain ko yung aso"
  new RegExp(`\\b${TL_OBJECT_VERB}${TL_PRONOUN}${TL_OBJECT_OF_OBJECT}\\s+${NOUN}\\b${FOOD_AFTER}`, "g"),
  // "adobong aso", "sinigang na bata"
  new RegExp(`\\b${DISH_BEFORE}\\s+${NOUN}\\b${FOOD_AFTER}`, "g"),
  // "dog adobo", "baby soup", "human meat"
  new RegExp(`\\b${NOUN}\\s+${DISH_AFTER}\\b`, "g"),
];

function normalize(text: string): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-zñ\s-]/g, " ")
    // "nag luto" / "mag luto" / "nag prito" → "nagluto", "magluto", "nagprito"
    .replace(/\b(nag|mag|na|ni|i)\s+(luto|prito|ihaw|laga|gisa)\b/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** The harmful phrases found (empty when the text is fine). */
export function findHarmfulPhrases(text: string): string[] {
  const t = normalize(text);
  if (!t) return [];
  const found = new Set<string>();
  for (const re of PATTERNS) {
    re.lastIndex = 0;
    for (const m of t.matchAll(re)) found.add(m[0].trim());
  }
  return [...found];
}
