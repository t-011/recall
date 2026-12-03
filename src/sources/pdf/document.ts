import { getDocument, type PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { z } from "zod";

export interface Bookmark {
  title: string;
  page: number;
  children: Bookmark[];
}

export interface PdfDocument {
  title: string | null;
  pages: string[][];
  labels: string[] | null;
  bookmarks: Bookmark[];
}

interface OutlineItem {
  title: string;
  dest: string | unknown[] | null;
  items: OutlineItem[];
}

const outlineItems: z.ZodType<OutlineItem[]> = z.array(
  z.object({
    title: z.string(),
    dest: z.union([z.string(), z.array(z.unknown()), z.null()]),
    items: z.lazy(() => outlineItems),
  }),
);

const pageReference = z.object({ num: z.number(), gen: z.number() });

const documentInfo = z.object({ Title: z.string().optional() });

export async function readPdfDocument(bytes: Uint8Array): Promise<PdfDocument> {
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const document = await loading.promise;
  try {
    const pages: string[][] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if ("str" in item) text += item.hasEOL ? `${item.str}\n` : item.str;
      }
      pages.push(text.split("\n").map(collapseSpaces).filter((line) => line !== ""));
      page.cleanup();
    }
    return {
      title: await titleOf(document),
      pages,
      labels: await document.getPageLabels(),
      bookmarks: await bookmarksOf(document, outlineItems.parse((await document.getOutline()) ?? [])),
    };
  } finally {
    await loading.destroy();
  }
}

function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

async function titleOf(document: PDFDocumentProxy): Promise<string | null> {
  const { info, metadata } = await document.getMetadata();
  const candidates = [z.string().nullish().catch(null).parse(metadata?.get("dc:title")), documentInfo.catch({}).parse(info).Title];
  return candidates.map((title) => collapseSpaces(title ?? "")).find((title) => title !== "") ?? null;
}

async function bookmarksOf(document: PDFDocumentProxy, items: OutlineItem[]): Promise<Bookmark[]> {
  const bookmarks: Bookmark[] = [];
  for (const item of items) {
    const children = await bookmarksOf(document, item.items);
    const page = (await destinationPage(document, item.dest)) ?? children[0]?.page;
    if (page !== undefined) bookmarks.push({ title: collapseSpaces(item.title), page, children });
  }
  return bookmarks;
}

async function destinationPage(document: PDFDocumentProxy, dest: OutlineItem["dest"]): Promise<number | undefined> {
  try {
    const explicit: unknown[] | null = typeof dest === "string" ? await document.getDestination(dest) : dest;
    const target = explicit?.[0];
    if (typeof target === "number") return target;
    const reference = pageReference.safeParse(target);
    return reference.success ? await document.getPageIndex(reference.data) : undefined;
  } catch {
    return undefined;
  }
}
