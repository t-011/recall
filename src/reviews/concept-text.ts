import type { Concept } from "../library/concept.js";

export function conceptText(concept: Concept): string {
  const pages = concept.pages === null ? "" : `, pages ${concept.pages.first}–${concept.pages.last}`;
  return [
    `"${concept.title}" from ${concept.bookTitle}${pages}. Its text follows, with a [page N] line wherever a printed page starts.`,
    "",
    "<text>",
    concept.textWithPages,
    "</text>",
  ].join("\n");
}
