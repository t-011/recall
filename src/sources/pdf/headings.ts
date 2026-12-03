import type { Bookmark, PdfDocument } from "./document.js";
import { isFrontOrBackMatter, isTopLevelBackMatter, namesChapter, normalize } from "./titles.js";

export interface Heading {
  title: string;
  page: number;
  depth: number;
  dropped: boolean;
  opensPage: boolean;
}

const romanNumeral = /^[ivxlcdm]+$/i;

export function headingsOf(document: PdfDocument): Heading[] {
  return flatten(document.bookmarks, romanFrontMatter(document), 0, false);
}

function flatten(bookmarks: Bookmark[], romanFront: Set<Bookmark>, depth: number, droppedAbove: boolean): Heading[] {
  return bookmarks.flatMap((bookmark) => {
    const title = normalize(bookmark.title);
    const dropped =
      droppedAbove || romanFront.has(bookmark) || isFrontOrBackMatter(title) || (depth === 0 && isTopLevelBackMatter(title));
    const descendants = flatten(bookmark.children, romanFront, depth + 1, dropped);
    const hasKeptChildren = descendants.some((heading) => heading.depth === depth + 1 && !heading.dropped);
    const opensPage = (depth === 0 || hasKeptChildren) && namesChapter(title);
    return [{ title: bookmark.title, page: bookmark.page, depth, dropped, opensPage }, ...descendants];
  });
}

function romanFrontMatter({ bookmarks, labels }: PdfDocument): Set<Bookmark> {
  const dropped = new Set<Bookmark>();
  if (labels === null) return dropped;
  for (const [index, bookmark] of bookmarks.entries()) {
    if (isFrontOrBackMatter(normalize(bookmark.title))) continue;
    const end = Math.max(bookmark.page + 1, bookmarks[index + 1]?.page ?? labels.length);
    if (!labels.slice(bookmark.page, end).every((label) => romanNumeral.test(label))) break;
    dropped.add(bookmark);
  }
  return dropped;
}
