/**
 * Word-level ingredient matching, shared by AI meal suggestions (meals.js)
 * and AI meal plan generation (mealPlan.js).
 *
 * hasWordOverlap — loose: "fish" matches "fish sauce". Right for ALLERGEN
 *   and disliked-food checks (fish sauce does contain fish).
 * isSameIngredient — strict: also requires that neither side adds a word
 *   that makes it a different product ("fish" ≠ "fish sauce", "chicken" ≠
 *   "chicken broth", "rice" ≠ "rice vinegar"). Right for PANTRY matching —
 *   having fish doesn't mean you have fish sauce, and vice versa.
 */

// Strip parenthetical translations like "sibuyas (onion)" and split into a
// lowercase word set — used for whole-word matching so short terms ("egg")
// don't false-match inside longer words ("eggplant").
export function tokenize(str) {
  let text = String(str || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ");
  for (const [pattern, joined] of SPLIT_COMPOUNDS) text = text.replace(pattern, joined);
  return new Set(
    text
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(singular),
  );
}

// Plural → singular so "tomatoes"/"tomato" and "eggs"/"egg" are the same
// word: "-oes" → "-o", otherwise a trailing "s" (not "ss", words of 4+
// letters). Applied to both sides of every comparison, so it only has to be
// consistent, not grammatically perfect.
// Tagalog words that end in "s" but aren't plurals — "gatas" (milk) must
// not become "gata" (coconut milk).
const NOT_PLURAL = new Set(["gatas"]);

// Plurals the "-s" rule gets wrong ("leaves" → "leave", not "leaf").
const IRREGULAR_PLURALS = { leaves: "leaf", loaves: "loaf", halves: "half" };

// One-word foods that recipes often write as two words. Joined back into
// one word before splitting, so "Egg Plants" is the word "eggplant" — not
// "egg" + "plant", which made having eggs count as having eggplant.
const SPLIT_COMPOUNDS = [
  [/\begg[\s-]*plants?\b/g, "eggplant"],
  [/\bpine[\s-]+apples?\b/g, "pineapple"],
  [/\bwater[\s-]+melons?\b/g, "watermelon"],
  [/\bwater[\s-]+chestnuts?\b/g, "waterchestnut"],
  [/\bpepper[\s-]+corns?\b/g, "peppercorn"],
  [/\blemon[\s-]+grass\b/g, "lemongrass"],
  [/\bbutter[\s-]+nut\b/g, "butternut"],
  [/\bbutter[\s-]+milk\b/g, "buttermilk"],
  [/\bstraw[\s-]+berr(y|ies)\b/g, "strawberry"],
  [/\bblue[\s-]+berr(y|ies)\b/g, "blueberry"],
];

function singular(word) {
  if (NOT_PLURAL.has(word)) return word;
  if (IRREGULAR_PLURALS[word]) return IRREGULAR_PLURALS[word];
  if (word.length > 4 && word.endsWith("oes")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

// Standard edit-distance (insert/delete/substitute) between two lowercase
// words. Used only as a fuzzy fallback for word matching — bounded to short
// ingredient words, so the O(len*len) cost never matters in practice.
export function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1]);
    }
    prev = curr;
  }
  return prev[n];
}

// Fuzzy matching is a fallback for small spelling variants of the SAME word
// — plurals and typos like "cabbage"/"cabbages" or "chilli"/"chili": at most
// 1 letter different, same first letter, words of 5+ letters. It used to
// allow 2 letters, which matched unrelated words — "bihon" matched "hipon",
// "dahon" and "bacon", and "tomato" matched "potato" — so dishes showed
// pantry items they don't use. Translations between languages ("karot" →
// "carrot", "baka" → "beef") are what tagalogToEnglish is for.
const FUZZY_MIN_WORD_LENGTH = 5;
const FUZZY_MAX_DISTANCE = 1;

function wordMatches(word, longerSet) {
  if (longerSet.has(word)) return true;
  if (word.length < FUZZY_MIN_WORD_LENGTH) return false;
  for (const candidate of longerSet) {
    if (candidate.length < FUZZY_MIN_WORD_LENGTH) continue;
    if (candidate[0] !== word[0]) continue;
    if (levenshtein(word, candidate) <= FUZZY_MAX_DISTANCE) return true;
  }
  return false;
}

// True if every word of the shorter phrase appears as a whole word (or a
// close spelling variant, see wordMatches) in the longer phrase — e.g.
// "onion" vs "red onion" matches, "egg" vs "eggplant" and "nut" vs "coconut"
// do not (word-boundary safe, unlike .includes()).
export function hasWordOverlap(a, b) {
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  const [shorter, longer] = tokensA.size <= tokensB.size ? [tokensA, tokensB] : [tokensB, tokensA];
  for (const word of shorter) {
    if (!wordMatches(word, longer)) return false;
  }
  return true;
}

// Words that turn an ingredient into a different product when added to it:
// "fish" + "sauce", "chicken" + "broth", "pork" + "blood", "isda" +
// "bagoong". Singular forms (tokenize() already singularizes).
const DIFFERENT_PRODUCT_WORDS = new Set([
  // processed / derived products
  "sauce", "paste", "powder", "powdered", "broth", "stock", "bouillon", "cube", "granule",
  "extract", "essence", "flavor", "flavoring", "seasoning", "oil", "vinegar", "wine", "flour",
  "starch", "noodle", "paper", "milk", "cream", "syrup", "flake", "chip", "jam", "jelly",
  "rind",
  "puree", "wash", "washing", "shell", "husk", "cake",
  // "coconut milk" isn't milk, "bell/chili pepper" isn't (black) pepper
  "coconut", "bell", "chili", "chilli", "cayenne", "bonnet", "sili",
  // parts that aren't the main meat / vegetable
  "blood", "liver", "gizzard", "intestine", "tripe", "feet", "fat", "lard", "skin", "bone",
  "bile", "lung", "kidney", "tongue", "tendon", "heart",
  // Filipino
  "bagoong", "patis", "sabaw", "gata", "dugo", "atay", "balat", "taba", "buto", "apdo",
  "tuwalya", "baga", "bato", "dila", "bituka", "puso",
  "suka", "gatas", "niyog", // "suka ng bigas" = rice vinegar, "gatas ng niyog" = coconut milk
  // other foods made from / named after the base ingredient
  "sprout", "blossom", "crumb", "wrapper", "nugget", "ball", "ketchup", "catsup",
  "dressing", "mayonnaise", "butter", "corned",
]);

// Two-word names that are a different food from either word alone, where
// the extra word is too common to list above ("salted butter" is still
// butter, but "salted egg" isn't egg). Matched on singular word sets.
const DIFFERENT_PRODUCT_PHRASES = [
  "salted egg", "century egg", "quail egg", "duck egg", "egg roll",
  "sweet potato", "green onion", "spring onion",
  "banana leaf", "peanut butter",
].map((phrase) => phrase.split(" "));

function containsPhrase(tokens, phraseWords) {
  return phraseWords.every((w) => tokens.has(w));
}

/**
 * Strict pantry match: every word of the shorter name is in the longer one
 * (see hasWordOverlap) AND no extra word makes it a different product.
 * "chicken" ↔ "chicken thighs" ✓, "fish" ↔ "fish fillet" ✓,
 * "fish" ↔ "fish sauce" ✗, "chicken" ↔ "chicken broth" ✗.
 */
export function isSameIngredient(a, b) {
  if (!hasWordOverlap(a, b)) return false;
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  const extraWords = [
    ...[...tokensA].filter((w) => !tokensB.has(w)),
    ...[...tokensB].filter((w) => !tokensA.has(w)),
  ];
  if (extraWords.some((w) => DIFFERENT_PRODUCT_WORDS.has(w))) return false;
  // "egg" ↔ "salted egg": only one side is the two-word product.
  return !DIFFERENT_PRODUCT_PHRASES.some(
    (phrase) => containsPhrase(tokensA, phrase) !== containsPhrase(tokensB, phrase),
  );
}
