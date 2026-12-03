import type { LineRange } from "../sources/book.js";

export type NonEmpty<T> = [T, ...T[]];

export interface ProposedGroup {
  kind: "group";
  title: string;
  children: NonEmpty<ProposedNode>;
}

export interface ProposedConcept {
  kind: "concept";
  title: string;
  lines: LineRange;
}

export type ProposedNode = ProposedGroup | ProposedConcept;

export function nonEmpty<T>(items: readonly T[]): NonEmpty<T> | undefined {
  const [first, ...rest] = items;
  return first === undefined ? undefined : [first, ...rest];
}
