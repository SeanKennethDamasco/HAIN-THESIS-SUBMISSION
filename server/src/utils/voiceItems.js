// Which animal a cut comes from decides diets (pork liver vs chicken liver
// for Halal), so it must not be lost. If the model shortened "atay ng
// baboy" to "Atay", put the animal back from what was said.
const ANIMAL_WORDS =
  "baboy|baka|manok|kambing|kalabaw|pato|tupa|isda|pork|beef|chicken|goat|lamb|mutton|duck|fish|carabao";
const HAS_ANIMAL = new RegExp(`\\b(${ANIMAL_WORDS})\\b`, "i");
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function keepAnimalWord(name, said) {
  if (HAS_ANIMAL.test(name)) return name;
  const food = escapeRegExp(name.toLowerCase());
  // "atay ng baboy", "giniling na baka", "liver of pork"
  const after = said.match(new RegExp(`\\b${food}\\s+(ng|na|nang|of)\\s+(${ANIMAL_WORDS})\\b`, "i"));
  if (after) return `${name} ${after[1].toLowerCase()} ${after[2].toLowerCase()}`;
  // "pork liver", "chicken atay"
  const before = said.match(new RegExp(`\\b(${ANIMAL_WORDS})\\s+${food}\\b`, "i"));
  if (before) {
    const animal = before[1].toLowerCase();
    return `${animal[0].toUpperCase()}${animal.slice(1)} ${name.toLowerCase()}`;
  }
  return name;
}
