import { isChapterLabel, normalize } from "./titles.js";

export const edgeLineCount = 2;

export interface Page {
  lines: string[];
  normalized: string[];
  edges: number[];
  pageNumberLines: Set<number>;
}

export function readPage(lines: string[], label: string): Page {
  const normalized = lines.map(normalize);
  const edges = edgeIndexes(lines.length);
  const carriesLabel = pageNumberPattern(label);
  const pageNumberLines = new Set(edges.filter((i) => carriesLabel.test(lines[i] ?? "") && !isChapterLabel(normalized[i] ?? "")));
  return { lines, normalized, edges, pageNumberLines };
}

export function edgeIndexes(count: number): number[] {
  const indexes = new Set<number>();
  for (let i = 0; i < Math.min(edgeLineCount, count); i++) {
    indexes.add(i);
    indexes.add(count - 1 - i);
  }
  return [...indexes];
}

function pageNumberPattern(label: string): RegExp {
  if (label === "") return /$^/;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return /^\d+$/.test(label)
    ? new RegExp(`^${escaped}(?![\\d.,/])|(?<![\\d.,/])${escaped}$`)
    : new RegExp(`^${escaped}(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])${escaped}$`, "iu");
}
