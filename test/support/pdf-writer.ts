export interface BookmarkSpec {
  title: string;
  page: number;
  namedDestination?: string;
  children?: BookmarkSpec[];
}

export interface LabelRange {
  firstPage: number;
  style: "D" | "r";
  start?: number;
}

export interface PdfSpec {
  pages: string[][];
  bookmarks: BookmarkSpec[];
  labels?: LabelRange[];
  title?: string;
}

export interface ChapterSpec {
  title: string;
  body: string[];
  children?: ChapterSpec[];
}

const linesThatFitOnAPage = 45;

export function chaptersFromNewPages(chapters: ChapterSpec[]): Pick<PdfSpec, "pages" | "bookmarks"> {
  const pages: string[][] = [];
  const place = (chapter: ChapterSpec): BookmarkSpec => {
    const page = pages.length;
    const lines = [chapter.title, ...chapter.body];
    for (let i = 0; i < lines.length; i += linesThatFitOnAPage) pages.push(lines.slice(i, i + linesThatFitOnAPage));
    return { title: chapter.title, page, children: (chapter.children ?? []).map(place) };
  };
  const bookmarks = chapters.map(place);
  return { pages, bookmarks };
}

export function writeAsciiPdf(spec: PdfSpec): Uint8Array {
  const objects: string[] = [];
  const reserve = () => objects.push("");
  const set = (id: number, body: string) => {
    objects[id - 1] = body;
  };

  const catalogId = reserve();
  const pagesId = reserve();
  const fontId = reserve();
  set(fontId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  const pageIds = spec.pages.map((lines) => {
    const stream = `BT /F1 12 Tf 14 TL 72 720 Td ${lines.map((line) => `(${escape(line)}) Tj T*`).join(" ")} ET`;
    const contentId = reserve();
    set(contentId, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = reserve();
    set(
      pageId,
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    return pageId;
  });
  set(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);

  const namedDestinations: string[] = [];
  const destination = (page: number) => `[${pageIds[page]} 0 R /XYZ 0 792 null]`;
  const writeItems = (items: BookmarkSpec[], parentId: number): { first: number; last: number; count: number } => {
    const ids = items.map(() => reserve());
    let count = items.length;
    items.forEach((item, i) => {
      const id = ids[i] ?? 0;
      let body = `/Title (${escape(item.title)}) /Parent ${parentId} 0 R`;
      if (i > 0) body += ` /Prev ${ids[i - 1]} 0 R`;
      if (i < ids.length - 1) body += ` /Next ${ids[i + 1]} 0 R`;
      if (item.namedDestination !== undefined) {
        namedDestinations.push(`(${escape(item.namedDestination)}) ${destination(item.page)}`);
        body += ` /Dest (${escape(item.namedDestination)})`;
      } else {
        body += ` /Dest ${destination(item.page)}`;
      }
      if (item.children?.length) {
        const children = writeItems(item.children, id);
        body += ` /First ${children.first} 0 R /Last ${children.last} 0 R /Count ${children.count}`;
        count += children.count;
      }
      set(id, `<< ${body} >>`);
    });
    return { first: ids[0] ?? 0, last: ids.at(-1) ?? 0, count };
  };
  const outlinesId = reserve();
  const top = writeItems(spec.bookmarks, outlinesId);
  set(outlinesId, `<< /Type /Outlines /First ${top.first} 0 R /Last ${top.last} 0 R /Count ${top.count} >>`);

  let catalog = `/Type /Catalog /Pages ${pagesId} 0 R /Outlines ${outlinesId} 0 R`;
  if (namedDestinations.length > 0) catalog += ` /Names << /Dests << /Names [${namedDestinations.sort().join(" ")}] >> >>`;
  if (spec.labels !== undefined) {
    const ranges = spec.labels.map(
      (range) => `${range.firstPage} << /S /${range.style}${range.start === undefined ? "" : ` /St ${range.start}`} >>`,
    );
    catalog += ` /PageLabels << /Nums [${ranges.join(" ")}] >>`;
  }
  set(catalogId, `<< ${catalog} >>`);

  let infoId: number | undefined;
  if (spec.title !== undefined) {
    infoId = reserve();
    set(infoId, `<< /Title (${escape(spec.title)}) >>`);
  }

  let pdf = "%PDF-1.7\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  const info = infoId === undefined ? "" : ` /Info ${infoId} 0 R`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R${info} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

function escape(text: string): string {
  return text.replace(/[\\()]/g, "\\$&");
}
