export interface LineRange {
  first: number;
  last: number;
}

export interface PageRange {
  first: number;
  last: number;
}

export interface BookLine {
  text: string;
  pages: PageRange | null;
}

export interface Section {
  title: string;
  lines: LineRange;
  children: Section[];
}

export interface Book {
  title: string | null;
  lines: BookLine[];
  pageLabels: string[] | null;
  sections: Section[];
}

export interface PrintedPages {
  first: string;
  last: string;
}

export type ReadResult = { kind: "read"; book: Book } | { kind: "rejected"; reason: string };

export interface Reader {
  name: string;
  reads(fileName: string): boolean;
  read(bytes: Uint8Array): Promise<ReadResult>;
}

export function linesIn(lines: readonly BookLine[], range: LineRange): BookLine[] {
  return lines.slice(range.first, range.last + 1);
}

export function textOf(lines: readonly BookLine[]): string {
  return lines.map((line) => line.text).join("\n");
}

export function printedPages(lines: readonly BookLine[], labelOf: PageLabeller): PrintedPages | null {
  const first = lines[0]?.pages?.first;
  const last = lines.at(-1)?.pages?.last;
  if (first === undefined || last === undefined) return null;
  return { first: printedLabel(first, labelOf), last: printedLabel(last, labelOf) };
}

export function textWithPageMarks(lines: readonly BookLine[], labelOf: PageLabeller): string {
  return lines
    .flatMap((line, index) => {
      const page = line.pages?.first;
      const startsPage = page !== undefined && page !== lines[index - 1]?.pages?.first;
      return startsPage ? [`[page ${printedLabel(page, labelOf)}]`, line.text] : [line.text];
    })
    .join("\n");
}

type PageLabeller = (page: number) => string | undefined;

function printedLabel(page: number, labelOf: PageLabeller): string {
  return labelOf(page) ?? String(page + 1);
}
