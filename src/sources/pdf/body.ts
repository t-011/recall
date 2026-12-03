import type { BookLine, PageRange } from "../book.js";
import type { Position } from "./anchors.js";
import { edgeLineCount, type Page } from "./pages.js";
import { isFrontOrBackMatter } from "./titles.js";

const lineEndHyphen = /\p{L}[-\u00AD\u2010]$/u;
const lowercaseStart = /^\p{Ll}/u;

interface PagedLine extends BookLine {
  pages: PageRange;
}

export function bodyLines(pages: Page[], furniture: Set<number>[], start: Position, end: Position): PagedLine[] {
  const lines: PagedLine[] = [];
  for (let pageIndex = start.page; pageIndex <= end.page; pageIndex++) {
    const page = pages[pageIndex];
    if (page === undefined) break;
    const from = pageIndex === start.page ? start.line : 0;
    const to = pageIndex === end.page ? end.line : page.lines.length;
    for (let i = from; i < to; i++) {
      const text = page.lines[i];
      if (text === undefined || furniture[pageIndex]?.has(i)) continue;
      lines.push({ text, pages: { first: pageIndex, last: pageIndex } });
    }
  }
  return joinHyphenatedWords(lines);
}

function joinHyphenatedWords(lines: PagedLine[]): PagedLine[] {
  const joined: PagedLine[] = [];
  for (const line of lines) {
    const previous = joined.at(-1);
    if (previous !== undefined && lineEndHyphen.test(previous.text) && lowercaseStart.test(line.text)) {
      joined[joined.length - 1] = {
        text: previous.text.slice(0, -1) + line.text,
        pages: { first: previous.pages.first, last: line.pages.last },
      };
    } else {
      joined.push(line);
    }
  }
  return joined;
}

export function trailingBackMatterStart(pages: Page[], lastAnchor: Position): Position {
  for (let pageIndex = lastAnchor.page + 1; pageIndex < pages.length; pageIndex++) {
    const page = pages[pageIndex];
    const top = page?.normalized
      .slice(0, edgeLineCount)
      .findIndex((line, i) => !page.pageNumberLines.has(i) && isFrontOrBackMatter(line));
    if (top !== undefined && top >= 0) return { page: pageIndex, line: top };
  }
  return { page: pages.length, line: 0 };
}
