import type { BookLine, ReadResult, Section } from "../book.js";
import { anchorHeadings, type AnchoredHeading } from "./anchors.js";
import { bodyLines, trailingBackMatterStart } from "./body.js";
import type { PdfDocument } from "./document.js";
import { findFurniture, runningHeadTitles } from "./furniture.js";
import { headingsOf, type Heading } from "./headings.js";
import { printedPageLabels } from "./page-labels.js";
import { readPage } from "./pages.js";

const noBookmarks = "its bookmarks do not outline the book. recall needs a PDF whose bookmarks list its chapters and sections.";
const noText = "most of its pages have no text, so it looks scanned. recall does not read scanned PDFs.";

const fewestKeptHeadings = 3;
const fewestCharsOnTextPage = 20;

export function bookFromPdf(document: PdfDocument): ReadResult {
  const headings = headingsOf(document);
  const kept = headings.filter((heading) => !heading.dropped);
  if (kept.length < fewestKeptHeadings || pagesSpanned(headings) * 2 < document.pages.length) return { kind: "rejected", reason: noBookmarks };

  const pageLabels = printedPageLabels(document);
  const pages = document.pages.map((lines, i) => readPage(lines, pageLabels[i] ?? ""));
  const anchored = anchorHeadings(headings, pages);
  const furniture = findFurniture(pages, anchored, runningHeadTitles(headings));
  const textPages = pages.filter((page, i) => page.lines.filter((_, j) => !furniture[i]?.has(j)).join("").length >= fewestCharsOnTextPage);
  if (textPages.length * 2 < pages.length) return { kind: "rejected", reason: noText };

  const end = trailingBackMatterStart(pages, anchored.at(-1)?.start ?? { page: 0, line: 0 });
  const ownLines = anchored.map((heading, index) => bodyLines(pages, furniture, heading.start, anchored[index + 1]?.start ?? end));
  const lines: BookLine[] = [];
  const sections = nestSections(anchored, ownLines, lines);
  if (sections.length === 0) return { kind: "rejected", reason: noBookmarks };
  return { kind: "read", book: { title: document.title, lines, pageLabels, sections } };
}

function pagesSpanned(headings: Heading[]): number {
  const pages = headings.map((heading) => heading.page);
  return Math.max(...pages) - Math.min(...pages) + 1;
}

function nestSections(headings: AnchoredHeading[], ownLines: BookLine[][], lines: BookLine[]): Section[] {
  let next = 0;
  const siblingsAt = (depth: number): Section[] => {
    const sections: Section[] = [];
    for (let heading = headings[next]; heading?.depth === depth; heading = headings[next]) {
      const first = lines.length;
      if (!heading.dropped) for (const line of ownLines[next] ?? []) lines.push(line);
      next += 1;
      const children = siblingsAt(depth + 1);
      const last = lines.length - 1;
      if (last >= first) sections.push({ title: heading.title, lines: { first, last }, children });
    }
    return sections;
  };
  return siblingsAt(0);
}
