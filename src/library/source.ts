import type { SourceId } from "./ids.js";

export interface Source {
  id: SourceId;
  reader: string;
  sha256: string;
  fileName: string;
  title: string;
  ingestedAt: Date;
}

export function sourceMatches(source: Source, query: string): boolean {
  return [source.title, source.fileName].some((name) => name.toLowerCase().includes(query.toLowerCase()));
}
