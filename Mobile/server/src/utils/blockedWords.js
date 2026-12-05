/**
 * Blocked (foul) words for names users type in — pantry ingredient names.
 * Server copy of mobile/src/constants/blockedWords.ts: keep the two lists in
 * sync (the app checks instantly; the server has the final say, since the
 * app's check can be bypassed).
 *
 * Food words that happen to be slang elsewhere ("leche" as in leche flan,
 * "hayop", "suso" the snail, "itlog", "abnoy") are intentionally left out so
 * real ingredients aren't rejected.
 */
export const BLOCKED_WORDS = [
  // Filipino
  "putangina", "putang ina", "tangina", "tang ina", "tngina", "tangna", "kingina", "kinangina",
  "tang ina mo", "putang ina mo", "pakshet", "pakingshet", "puta", "pota", "potah", "putcha",
  "pucha", "gago", "gaga", "gagu", "gago ka", "bobo", "boba", "bobo ka", "tanga", "tanga ka",
  "ulol", "ulul", "olol", "ulol ka", "pakyu", "pakyo", "punyeta", "inutil", "letse", "lintik",
  "lintek", "pisti", "hindot", "kantot", "iyot", "jakol", "salsal", "tite", "titi", "etits",
  "burat", "bayag", "puke", "pekpek", "bilat", "pepe", "kiki", "tamod", "libog", "utong",
  "tarantado", "hunghang", "bwisit", "bwiset", "yawa", "bogo", "kupal", "ungas", "engot",
  "timang", "tae", "ebak", "jebs", "pokpok",
  // English
  "fuck", "fck", "fuk", "fucker", "motherfucker", "shit", "sht", "bullshit", "crap", "piss",
  "asshole", "ass", "dumbass", "jackass", "bitch", "bastard", "cunt", "dick", "dickhead",
  "pussy", "cock", "prick", "twat", "wanker", "whore", "slut", "nigger", "nigga", "faggot",
  "fag", "retard", "penis", "vagina", "boobs", "tits", "porn", "sex", "horny", "cum", "semen",
  "anal", "dildo", "poop", "feces", "pee", "urine", "vomit",
];

// Undo common letter swaps ("sh1t", "f@ck", "t4e") before checking.
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" };

const normalize = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[013457@$!]/g, (c) => LEET[c])
    .trim()
    .replace(/\s+/g, " ");

/**
 * Whole-word check, so "Petite" or "Peacock" aren't flagged. Also catches
 * spaced-out spellings ("t a e") and common suffixes ("fucking", "shitty").
 */
export function containsBlockedWord(text) {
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
 * The blocked words found in a text (as written in BLOCKED_WORDS), so the
 * app can show the user exactly what to remove. Same rules as
 * containsBlockedWord: whole words plus common endings, and spaced-out
 * spellings ("t a e").
 */
export function findBlockedWords(text) {
  const lower = normalize(text);
  if (!lower) return [];
  const words = lower.split(/[^a-z]+/).filter(Boolean);
  const joined = words.join(" ");
  const spacedOut = words.length > 2 && words.every((w) => w.length === 1) ? words.join("") : null;
  return BLOCKED_WORDS.filter((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^| )${escaped}(ing|ed|er|ers|s|t?y)?( |$)`).test(joined)) return true;
    return spacedOut ? spacedOut.includes(word.replace(/\s/g, "")) : false;
  });
}
