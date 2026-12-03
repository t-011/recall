import type { Heading } from "./headings.js";
import type { Page } from "./pages.js";
import { matchesTitle, titleForms } from "./titles.js";

export interface Position {
  page: number;
  line: number;
}

export interface Anchor {
  start: Position;
  headingLines: number[];
}

export type AnchoredHeading = Heading & Anchor;

const headingMaxLines = 4;

export function anchorHeadings(headings: Heading[], pages: Page[]): AnchoredHeading[] {
  let cursor: Position = { page: 0, line: 0 };
  return headings.map((heading) => {
    const found = findPrintedHeading(heading, pages, cursor);
    if (found !== undefined) {
      const opensLaterPage = heading.opensPage && found.start.page > cursor.page;
      cursor = { page: found.start.page, line: (found.headingLines.at(-1) ?? found.start.line) + 1 };
      return { ...heading, ...found, start: opensLaterPage ? { page: found.start.page, line: 0 } : found.start };
    }
    const destination = { page: heading.page, line: 0 };
    cursor = isBefore(destination, cursor) ? cursor : destination;
    return { ...heading, start: cursor, headingLines: [] };
  });
}

function findPrintedHeading(heading: Heading, pages: Page[], cursor: Position): Anchor | undefined {
  const titles = titleForms(heading.title);
  if (titles.length === 0) return undefined;
  for (const pageIndex of [heading.page, heading.page + 1]) {
    const page = pages[pageIndex];
    if (page === undefined || pageIndex < cursor.page) continue;
    const from = pageIndex === cursor.page ? cursor.line : 0;
    for (let first = from; first < page.lines.length; first++) {
      let joined = "";
      for (let last = first; last < Math.min(first + headingMaxLines, page.lines.length); last++) {
        if (page.pageNumberLines.has(last)) break;
        joined = `${joined} ${page.normalized[last] ?? ""}`.trim();
        if (!titles.some((title) => matchesTitle(joined, title))) continue;
        return {
          start: { page: pageIndex, line: first },
          headingLines: Array.from({ length: last - first + 1 }, (_, i) => first + i),
        };
      }
    }
  }
  return undefined;
}

function isBefore(a: Position, b: Position): boolean {
  return a.page < b.page || (a.page === b.page && a.line < b.line);
}
