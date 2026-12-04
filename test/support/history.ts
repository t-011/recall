import { randomUUID } from "node:crypto";
import type { Db } from "../../src/db/open.js";
import type { IdeaScore } from "../../src/grading/grader.js";
import type { Rating } from "../../src/grading/rating.js";
import { type NodeId, nodeId, type SourceId, sourceId } from "../../src/library/ids.js";
import { type AttemptId, attemptId, type AttemptOutcome } from "../../src/reviews/attempt.js";

export function insertSource(db: Db, ingestedAt: Date): SourceId {
  const inserted = db
    .prepare("insert into source (reader, sha256, file_name, title, ingested_at) values ('pdf', ?, 'book.pdf', 'Book', ?)")
    .run(randomUUID(), ingestedAt.getTime());
  return sourceId.parse(Number(inserted.lastInsertRowid));
}

export function insertNode(
  db: Db,
  node: { source: SourceId; parent?: NodeId; position: number; kind: "group" | "concept"; archivedAt?: Date },
): NodeId {
  const inserted = db
    .prepare("insert into node (source_id, parent_id, position, kind, title, archived_at) values (?, ?, ?, ?, ?, ?)")
    .run(node.source, node.parent ?? null, node.position, node.kind, `${node.kind} ${node.position}`, node.archivedAt?.getTime() ?? null);
  return nodeId.parse(Number(inserted.lastInsertRowid));
}

export function insertLineage(db: Db, ancestor: NodeId, descendant: NodeId): void {
  db.prepare("insert into lineage (ancestor_id, descendant_id) values (?, ?)").run(ancestor, descendant);
}

export function insertAttempt(db: Db, attempt: { node: NodeId; startedAt: Date; ended?: { at: Date; outcome: AttemptOutcome } }): AttemptId {
  const inserted = db
    .prepare("insert into attempt (node_id, kind, started_at, ended_at, outcome) values (?, 'socratic', ?, ?, ?)")
    .run(attempt.node, attempt.startedAt.getTime(), attempt.ended?.at.getTime() ?? null, attempt.ended?.outcome ?? null);
  return attemptId.parse(Number(inserted.lastInsertRowid));
}

export function insertGrade(
  db: Db,
  grade: { attempt: AttemptId; at: Date; rating: Rating; givenBy: "grader" | "you"; grader?: string; ideas?: IdeaScore[] },
): void {
  const ideaScores = grade.ideas?.map((score, index) => ({ id: index + 1, text: `idea ${index + 1}`, score }));
  db.prepare("insert into grade (attempt_id, at, rating, given_by, grader, idea_scores) values (?, ?, ?, ?, ?, ?)").run(
    grade.attempt,
    grade.at.getTime(),
    grade.rating,
    grade.givenBy,
    grade.givenBy === "grader" ? (grade.grader ?? "socratic") : null,
    ideaScores === undefined ? null : JSON.stringify(ideaScores),
  );
}

export function insertReview(db: Db, review: { node: NodeId; endedAt: Date; rating: Rating; minutes?: number; ideas?: IdeaScore[] }): AttemptId {
  const startedAt = new Date(review.endedAt.getTime() - (review.minutes ?? 5) * 60_000);
  const attempt = insertAttempt(db, { node: review.node, startedAt, ended: { at: review.endedAt, outcome: "finished" } });
  insertGrade(db, { attempt, at: review.endedAt, rating: review.rating, givenBy: "grader", ...(review.ideas === undefined ? {} : { ideas: review.ideas }) });
  return attempt;
}

export function insertApiCall(db: Db, call: { at: Date; costMicrousd: number; attempt?: AttemptId }): void {
  db.prepare(
    `insert into api_call (at, attempt_id, purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd)
     values (?, ?, 'tutor', 'claude-opus-5-5', 0, 0, 0, 0, ?)`,
  ).run(call.at.getTime(), call.attempt ?? null, call.costMicrousd);
}
