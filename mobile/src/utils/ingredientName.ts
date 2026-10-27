import { useEffect, useState } from "react";
import { containsBlockedWord } from "../constants/blockedWords";
import { pantryApi } from "../api/pantryApi";

/**
 * Checks that a pantry ingredient name is a real, clean, single food name.
 * Same rules and messages as the server (server/src/utils/foodNames.js),
 * which has the final say — this copy just warns instantly while typing.
 */

export const MAX_INGREDIENT_NAME_LENGTH = 40;

/** Lowercase words of 3+ letters in a name ("Sibuyas (onion)" → ["sibuyas", "onion"]). */
const nameWords = (name: string) =>
  name
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 3);

// "tomatoes" → "tomato", "eggs" → "egg" — so plural and singular both count.
const singular = (word: string) => {
  // "strawberries" → "strawberry", "cherries" → "cherry"
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("oes")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
};

/**
 * Returns an error message for an invalid ingredient name, or null if it's
 * fine. Without `foodWords` (not loaded yet / offline on first use) the
 * "is it food?" check is skipped — the server still runs it.
 */
export function validateIngredientName(
  rawName: string,
  foodWords?: Set<string> | null,
): string | null {
  const name = rawName.trim();
  if (!name) return "Please enter an ingredient name.";
  if (/[,;\n\r]/.test(name)) {
    return 'Add one ingredient at a time. Use "Add another item" to add more.';
  }
  if (containsBlockedWord(name)) return "Please use an appropriate ingredient name.";
  if (!/^[\p{L}\s'’().-]+$/u.test(name)) {
    return "Use letters only. No numbers, emoji or symbols.";
  }
  if ((name.match(/\p{L}/gu) || []).length < 2) return "Ingredient name is too short.";
  if (name.length > MAX_INGREDIENT_NAME_LENGTH) {
    return `Ingredient name is too long (${MAX_INGREDIENT_NAME_LENGTH} characters max).`;
  }
  if (foodWords && foodWords.size > 0) {
    const isFood = nameWords(name).some((w) => foodWords.has(w) || foodWords.has(singular(w)));
    if (!isFood) {
      return `"${name}" doesn't look like a food ingredient. Check the spelling, or use its common name (e.g. "rice", "chicken").`;
    }
  }
  return null;
}

/** The food vocabulary from the server (cached on the phone), or null until loaded. */
export function useFoodWords(): Set<string> | null {
  const [words, setWords] = useState<Set<string> | null>(null);
  useEffect(() => {
    let active = true;
    pantryApi
      .getFoodWords()
      .then((list) => {
        if (active) setWords(new Set(list));
      })
      .catch(() => {
        // Offline on first use — the server checks when the item syncs.
      });
    return () => {
      active = false;
    };
  }, []);
  return words;
}
