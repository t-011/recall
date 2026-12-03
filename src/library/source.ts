import type { SourceId } from "./ids.js";

export interface Source {
  id: SourceId;
  reader: string;
  sha256: string;
  fileName: string;
  title: string;
  ingestedAt: Date;
}
