import type { ScoredIdea } from "../grading/grader.js";
import type { TitledNode } from "../library/edits.js";
import type { NodeId } from "../library/ids.js";
import { type BookTree, type ConceptNode, studiedTree, type TreeNode } from "../library/tree.js";
import { conceptSize } from "../planning/concept-size.js";
import type { IdeaId } from "../reviews/ideas.js";
import type { LineRange } from "../sources/book.js";

export const gradedReviewsToJudgeBy = 3;
export const smallConceptChars = conceptSize.min;
export const mergedConceptMaxChars = conceptSize.max;

export interface ConceptEvidence {
  chars: number;
  scoresNewestFirst: readonly (readonly ScoredIdea[])[];
}

export type IdeaGroup = "recalled" | "struggled";

export type Suggestion =
  | { kind: "split"; concept: TitledNode; leading: IdeaGroup; ideas: [leading: number, trailing: number]; atLine: number }
  | { kind: "merge"; concepts: [TitledNode, TitledNode] };

type Evidence = ReadonlyMap<NodeId, ConceptEvidence>;
type Reliability = IdeaGroup | "mixed";

export function suggestChanges(books: readonly BookTree[], evidence: Evidence): Suggestion[] {
  return books.flatMap((book) => amongSiblings(studiedTree(book.tree), evidence));
}

export function involves(suggestion: Suggestion, concept: NodeId): boolean {
  return suggestion.kind === "split" ? suggestion.concept.id === concept : suggestion.concepts.some((each) => each.id === concept);
}

function amongSiblings(siblings: readonly TreeNode[], evidence: Evidence): Suggestion[] {
  const [node, ...rest] = siblings;
  if (node === undefined) return [];
  if (node.kind === "group") return [...amongSiblings(node.children, evidence), ...amongSiblings(rest, evidence)];
  const [next, ...afterNext] = rest;
  if (next?.kind === "concept" && canMerge(evidence.get(node.id), evidence.get(next.id))) {
    return [{ kind: "merge", concepts: [titled(node), titled(next)] }, ...amongSiblings(afterNext, evidence)];
  }
  return [...splitOf(node, evidence.get(node.id)), ...amongSiblings(rest, evidence)];
}

function splitOf(concept: ConceptNode, evidence: ConceptEvidence | undefined): Suggestion[] {
  const recent = recentScores(evidence);
  const atLine = middleLine(concept.spans);
  if (recent === undefined || atLine === undefined) return [];
  const [leading, trailing, ...more] = runs((recent[0] ?? []).map((idea) => reliability(idea.id, recent)));
  if (leading === undefined || trailing === undefined || more.length > 0) return [];
  if (leading.group === "mixed" || trailing.group === "mixed") return [];
  return [{ kind: "split", concept: titled(concept), leading: leading.group, ideas: [leading.count, trailing.count], atLine }];
}

function canMerge(first: ConceptEvidence | undefined, second: ConceptEvidence | undefined): boolean {
  if (first === undefined || second === undefined) return false;
  return smallAndRecalled(first) && smallAndRecalled(second) && first.chars + second.chars <= mergedConceptMaxChars;
}

function smallAndRecalled(evidence: ConceptEvidence): boolean {
  const recent = recentScores(evidence);
  return (
    evidence.chars < smallConceptChars &&
    recent !== undefined &&
    recent.every((scores) => scores.length > 0 && scores.every((idea) => idea.score === "recalled"))
  );
}

function recentScores(evidence: ConceptEvidence | undefined): readonly (readonly ScoredIdea[])[] | undefined {
  if (evidence === undefined || evidence.scoresNewestFirst.length < gradedReviewsToJudgeBy) return undefined;
  return evidence.scoresNewestFirst.slice(0, gradedReviewsToJudgeBy);
}

function reliability(idea: IdeaId, recent: readonly (readonly ScoredIdea[])[]): Reliability {
  const scores = recent.map((scored) => scored.find((each) => each.id === idea)?.score);
  if (scores.every((score) => score === "recalled")) return "recalled";
  if (scores.every((score) => score === "prompted" || score === "missed")) return "struggled";
  return "mixed";
}

function runs(reliabilities: readonly Reliability[]): { group: Reliability; count: number }[] {
  return reliabilities.reduce<{ group: Reliability; count: number }[]>((found, group) => {
    const last = found.at(-1);
    return last?.group === group ? [...found.slice(0, -1), { group, count: last.count + 1 }] : [...found, { group, count: 1 }];
  }, []);
}

function middleLine(spans: readonly LineRange[]): number | undefined {
  const lines = spans.flatMap(({ first, last }) => Array.from({ length: last - first + 1 }, (_, offset) => first + offset));
  return lines.length < 2 ? undefined : lines[Math.floor(lines.length / 2)];
}

function titled(node: TreeNode): TitledNode {
  return { id: node.id, title: node.title };
}
