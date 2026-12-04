import type { LineRange } from "../sources/book.js";

export function holdsLine(spans: readonly LineRange[], line: number): boolean {
  return spans.some((span) => span.first <= line && line <= span.last);
}

export function splitSpansAt(spans: readonly LineRange[], line: number): [LineRange[], LineRange[]] {
  const before = spans.flatMap((span) => (span.first >= line ? [] : [{ first: span.first, last: Math.min(span.last, line - 1) }]));
  const after = spans.flatMap((span) => (span.last < line ? [] : [{ first: Math.max(span.first, line), last: span.last }]));
  return [before, after];
}

export function joinSpans(spans: readonly LineRange[]): LineRange[] {
  return spans
    .toSorted((a, b) => a.first - b.first)
    .reduce<LineRange[]>((joined, span) => {
      const previous = joined.at(-1);
      if (previous === undefined || span.first > previous.last + 1) return [...joined, span];
      return [...joined.slice(0, -1), { first: previous.first, last: Math.max(previous.last, span.last) }];
    }, []);
}

export function describeLines(spans: readonly LineRange[]): string {
  return spans.map(({ first, last }) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`)).join(", ");
}
