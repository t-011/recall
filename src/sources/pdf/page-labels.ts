import type { PdfDocument } from "./document.js";
import { edgeIndexes } from "./pages.js";

const edgeInteger = /(?<![\d.])\d{1,4}(?![\d.])/g;

export function printedPageLabels({ pages, labels }: PdfDocument): string[] {
  if (labels !== null) return pages.map((_, i) => labels[i] ?? String(i + 1));
  const offset = votedPageOffset(pages);
  return pages.map((_, i) => String(i + 1 + offset));
}

function votedPageOffset(pages: string[][]): number {
  const votes = new Map<number, number>();
  pages.forEach((lines, index) => {
    const offsets = new Set<number>();
    for (const edge of edgeIndexes(lines.length)) {
      for (const match of lines[edge]?.matchAll(edgeInteger) ?? []) offsets.add(Number(match[0]) - (index + 1));
    }
    for (const offset of offsets) votes.set(offset, (votes.get(offset) ?? 0) + 1);
  });
  let best = { offset: 0, votes: 0 };
  for (const [offset, count] of votes) {
    if (count > best.votes || (count === best.votes && Math.abs(offset) < Math.abs(best.offset))) best = { offset, votes: count };
  }
  return best.offset;
}
