import { useEffect, useState } from "react";
import { containsBlockedWord } from "../constants/blockedWords";
import { feedApi } from "../api/feedApi";
import { levenshtein } from "./ingredientMatch";

/**
 * Checks a recipe post's title: clean words, and at least one word the app
 * knows as a dish or food ("Adobong Baboy", "Leche Flan"). Same rules and
 * messages as the server (server/src/utils/foodNames.js validateDishTitle),
 * which checks again when the post is shared.
 */

export const MAX_DISH_TITLE_LENGTH = 80;

/** Lowercase words of 3+ letters ("Lola's Pancit" → ["lola", "pancit"]). */
const nameWords = (name: string) =>
  name
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 3);

const singular = (word: string) => {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("oes")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
};

// As written, singular, and without the Tagalog linker "-ng" ("adobong" → "adobo").
const wordForms = (word: string) => {
  const forms = new Set([word, singular(word)]);
  if (word.length > 5 && word.endsWith("ng")) forms.add(word.slice(0, -2));
  return [...forms];
};

/** Closest known word to a misspelled one ("adbo" → "adobo"), or null. */
function suggestDishWord(word: string, dishWords: Set<string>): string | null {
  if (word.length < 4) return null;
  const maxDistance = word.length <= 5 ? 1 : 2;
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const candidate of dishWords) {
    if (candidate[0] !== word[0] || Math.abs(candidate.length - word.length) > maxDistance) continue;
    const d = levenshtein(word, candidate);
    if (d <= maxDistance && d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Error message for a recipe title, or null if it's fine. Without
 * `dishWords` (not loaded yet / offline) only the word and character rules
 * run — the server still checks the rest.
 */
export function validateDishTitle(rawTitle: string, dishWords?: Set<string> | null): string | null {
  const title = rawTitle.trim();
  if (!title) return "Please add a dish title.";
  if (containsBlockedWord(title)) return "Please use an appropriate dish title.";
  if (!/^[\p{L}\p{N}\s'’().,&!-]+$/u.test(title)) return "Use letters and numbers only. No emoji or symbols.";
  if ((title.match(/\p{L}/gu) || []).length < 3) return "Dish title is too short.";
  if (title.length > MAX_DISH_TITLE_LENGTH) {
    return `Dish title is too long (${MAX_DISH_TITLE_LENGTH} characters max).`;
  }
  if (dishWords && dishWords.size > 0) {
    const words = nameWords(title);
    const known = words.some((w) => wordForms(w).some((f) => dishWords.has(f)));
    if (!known) {
      const suggestion = words.map((w) => suggestDishWord(w, dishWords)).find(Boolean);
      return suggestion
        ? `"${title}" doesn't look like a dish name. Did you mean "${suggestion[0].toUpperCase()}${suggestion.slice(1)}"?`
        : `"${title}" doesn't look like a dish name. Check the spelling, or use its common name (e.g. "Chicken Adobo").`;
    }
  }
  return null;
}

/** The dish vocabulary from the server (cached on the phone), or null until loaded. */
export function useDishWords(): Set<string> | null {
  const [words, setWords] = useState<Set<string> | null>(null);
  useEffect(() => {
    let active = true;
    feedApi
      .getDishWords()
      .then((list) => {
        if (active) setWords(new Set(list));
      })
      .catch(() => {
        // Offline on first use — the server checks when the post is shared.
      });
    return () => {
      active = false;
    };
  }, []);
  return words;
}
