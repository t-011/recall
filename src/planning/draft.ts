import type { LineRange } from "../sources/book.js";
import type { NonEmpty } from "./proposal.js";

export interface Piece {
  kind: "concept";
  title: string;
  lines: LineRange;
  chars: number;
  merges: boolean;
  holdsIntro: boolean;
}

export interface Folder {
  kind: "group";
  title: string;
  children: NonEmpty<Draft>;
}

export type Draft = Piece | Folder;

export function joinedChars(a: Piece, b: Piece): number {
  return a.chars + 1 + b.chars;
}

export function spanning(a: Piece, b: Piece): LineRange {
  return { first: a.lines.first, last: b.lines.last };
}
