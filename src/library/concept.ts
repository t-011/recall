import type { PrintedPages } from "../sources/book.js";
import type { NodeId, SourceId } from "./ids.js";

export interface Concept {
  id: NodeId;
  sourceId: SourceId;
  title: string;
  path: string[];
  pages: PrintedPages | null;
  text: string;
}
