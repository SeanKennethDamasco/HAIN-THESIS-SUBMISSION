/**
 * Single shared list of blocked (foul) words — edit this file to update
 * every check in the app (meal plan titles, custom meal types, Ino chat).
 *
 * Food words that happen to be slang elsewhere ("leche" as in leche flan,
 * "hayop") are intentionally left out so dish names aren't rejected.
 */
export const BLOCKED_WORDS = [
  // Filipino — single words
  "putangina", "putang ina", "puta", "gago", "gaga", "bobo", "boba", "tanga", "ulol", "pakyu", "punyeta", "inutil",
  "letse", "pisti", "lintik", "hindot", "kantot", "jakol", "tite", "puke", "bilat", "pepe",
  "tarantado", "hunghang", "bwisit", "putcha", "pota", "yawa", "bogo", "tang ina", "tangina",
  "tang ina mo", "putang ina mo", "gago ka", "tanga ka", "ulol ka", "bobo ka",
  // English
  "fuck", "shit", "asshole", "bitch", "bastard", "cunt", "dick", "pussy", "cock",
  "motherfucker", "nigger", "faggot", "retard",
];

const normalize = (text: string) => text.toLowerCase().trim().replace(/\s+/g, " ");

/**
 * Whole-word check for short fields like titles, so "Petite Meals" or
 * "Peacock Week" aren't flagged. Also catches spaced-out spellings
 * ("t a n g i n a") and common suffixes ("fucking", "shitty").
 */
export function containsBlockedWord(text: string): boolean {
  const lower = normalize(text);
  if (!lower) return false;
  const words = lower.split(/[^a-z]+/).filter(Boolean);
  const joined = words.join(" ");
  const squashed = words.join("");

  return BLOCKED_WORDS.some((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^| )${escaped}(ing|ed|er|ers|s|t?y)?( |$)`).test(joined)) return true;
    // Spaced-out spelling: every "word" is a single letter.
    if (words.length > 2 && words.every((w) => w.length === 1)) {
      return squashed.includes(word.replace(/\s/g, ""));
    }
    return false;
  });
}

/**
 * Looser substring check for free-form chat, where catching disguised
 * words matters more than the occasional false positive.
 */
export function containsBlockedSubstring(text: string): boolean {
  const lower = normalize(text);
  const noSpaces = lower.replace(/\s/g, "");
  return BLOCKED_WORDS.some(
    (word) => lower.includes(word) || noSpaces.includes(word.replace(/\s/g, "")),
  );
}

export const BLOCKED_WORD_MESSAGE = "Please remove inappropriate language.";
