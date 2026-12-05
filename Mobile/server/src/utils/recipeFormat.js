/**
 * Cooking-time and instruction formatting for recipes and saved suggestions.
 * Moved out of routes/meals.js unchanged.
 */

// Understands both raw DB values ("310 minutes", "310") and the hour-based
// display format produced by formatCookingTimeDisplay ("5 hr 10 min"), so
// reformatting cooking_time for display doesn't break the total-minutes
// figure persisted to the DB.
export function parseMinutes(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  const str = String(value || "").toLowerCase();
  if (!str) return null;

  const hourMatch = str.match(/(\d+(?:\.\d+)?)\s*(?:hr|hour)/);
  const minMatch = str.match(/(\d+)\s*min/);
  if (hourMatch || minMatch) {
    const hours = hourMatch ? parseFloat(hourMatch[1]) : 0;
    const mins = minMatch ? parseInt(minMatch[1], 10) : 0;
    return Math.round(hours * 60 + mins);
  }

  const plainMatch = str.match(/\d+/);
  return plainMatch ? parseInt(plainMatch[0], 10) : null;
}

// "5 hr 10 min" / "1 hr" / "45 min" style, matching the mobile app's
// formatDuration convention. Falls back to the raw value if it can't be
// parsed as a duration at all (e.g. an already-odd DB value).
export function formatCookingTimeDisplay(rawCookingTime) {
  const totalMinutes = parseMinutes(rawCookingTime);
  if (totalMinutes == null || totalMinutes <= 0) return rawCookingTime;

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} hr`;
  return `${hours} hr ${mins} min`;
}

export function formatInstructions(instructions, fallback) {
  if (Array.isArray(instructions) && instructions.length > 0) {
    return instructions.map((step, i) => `${i + 1}. ${String(step)}`).join("\n");
  }
  return fallback || "Follow the recipe details shown in the app.";
}
