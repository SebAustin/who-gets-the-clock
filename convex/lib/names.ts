/** Characters nobody can see that could disguise text or reverse the text around it. */
const HIDDEN = /[\p{Cc}\u00AD\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu;

/** Invisible too, but some scripts and emoji need them, so they stay in the name. */
const JOINERS = /[\u200C\u200D]/g;

export function tidyText(text: string): string {
  const visible = text.normalize("NFC").replace(/\s+/g, " ").replace(HIDDEN, "");
  return visible.replace(/ {2,}/g, " ").trim();
}

/** The same for longer text, where line breaks mean something. */
export function tidyParagraphs(text: string): string {
  const lines = text.split(/\r\n?|\n/).map(tidyText);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Two names with the same key look the same on screen. An empty key means no name. */
export function nameKey(name: string): string {
  return name.replace(JOINERS, "").toLowerCase();
}
