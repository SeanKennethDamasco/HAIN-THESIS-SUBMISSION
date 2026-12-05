/**
 * Ino's replies sometimes come back with markdown ("Try **Dinengdeng**",
 * "- item", "# Title"). These helpers turn that into clean text:
 *
 *   inoSegments(text) → [{ text, bold?, italic? }] to render with real bold
 *   plainInoText(text) → the same words with no markers (speech, copy)
 */

export type InoSegment = { text: string; bold?: boolean; italic?: boolean };

/** Removes markdown that has no place in a short reply, keeping **bold** and *italic*. */
export function tidyInoText(raw: string): string {
  return String(raw ?? "")
    .replace(/```[a-z]*\n?|```/gi, "") // code fences
    .replace(/`([^`]*)`/g, "$1") // inline code
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1") // [text](link)
    .replace(/^\s{0,3}#{1,6}\s+/gm, "") // # headings
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "") // bullets / numbered lists
    .replace(/__([^_]+)__/g, "**$1**") // __bold__ → **bold**
    .replace(/\*{3,}/g, "**")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Splits a reply into plain, bold and italic runs. Unmatched markers are dropped. */
export function inoSegments(raw: string): InoSegment[] {
  const text = tidyInoText(raw);
  const out: InoSegment[] = [];
  // *italic* only from single stars, so a stray "**" is never read as italic.
  const re = /\*\*([^*]+?)\*\*|(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const pushPlain = (s: string) => {
    const clean = s.replace(/\*/g, "").replace(/ {2,}/g, " ");
    if (clean) out.push({ text: clean });
  };
  while ((m = re.exec(text))) {
    pushPlain(text.slice(last, m.index));
    if (m[1] != null) out.push({ text: m[1], bold: true });
    else out.push({ text: m[2], italic: true });
    last = re.lastIndex;
  }
  pushPlain(text.slice(last));
  return out;
}

/** The reply as plain words, for text-to-speech and copying. */
export function plainInoText(raw: string): string {
  return inoSegments(raw)
    .map((s) => s.text)
    .join("")
    .trim();
}
