import type { Anchor } from "./anchors.js";
import type { Heading } from "./headings.js";
import type { Page } from "./pages.js";
import { isChapterLabel, leadingNumbering, titleForms } from "./titles.js";

const shortestRunningHeadTitle = 4;
const sectionMark = /\d\.\d|§\s?\d/;
const sectionNumberOrEnd = /^(?:$| \d)/;

export function runningHeadTitles(headings: Heading[]): string[] {
  const titles = headings
    .filter((heading) => !heading.dropped)
    .flatMap((heading) => titleForms(heading.title))
    .filter((title) => title.length >= shortestRunningHeadTitle);
  return [...new Set(titles)];
}

export function findFurniture(pages: Page[], anchors: Anchor[], titles: string[]): Set<number>[] {
  const headingLines = pages.map(() => new Set<number>());
  for (const { start, headingLines: lines } of anchors) {
    for (const line of lines) headingLines[start.page]?.add(line);
  }
  const stamps = findStamps(pages);
  return pages.map((page, index) => {
    const furniture = new Set(page.pageNumberLines);
    for (const i of page.edges) {
      if (headingLines[index]?.has(i)) continue;
      const normalized = page.normalized[i] ?? "";
      if (isChapterLabel(normalized)) continue;
      const raw = page.lines[i] ?? "";
      if (stamps.has(raw) || echoesTitle(raw, normalized, titles)) furniture.add(i);
    }
    return furniture;
  });
}

function findStamps(pages: Page[]): Set<string> {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const line of new Set(page.edges.map((i) => page.lines[i] ?? ""))) counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count * 2 > pages.length).map(([line]) => line));
}

function echoesTitle(raw: string, normalized: string, titles: string[]): boolean {
  const sectioned = sectionMark.test(raw);
  const numbering = leadingNumbering.exec(normalized)?.[0] ?? "";
  const rest = normalized.slice(numbering.length);
  return titles.some((title) => {
    if (rest.startsWith(title) && numbering !== "") return sectioned || rest === title;
    return sectioned && normalized.startsWith(title) && sectionNumberOrEnd.test(normalized.slice(title.length));
  });
}
