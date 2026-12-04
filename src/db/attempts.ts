import { z } from "zod";
import type { ProposedGrade } from "../grading/grader.js";
import { rating, type Rating } from "../grading/rating.js";
import type { TitledNode } from "../library/edits.js";
import { nodeId, type NodeId } from "../library/ids.js";
import { type AttemptId, attemptId, type AttemptOutcome, attemptOutcome } from "../reviews/attempt.js";
import type { Json } from "../reviews/kind.js";
import type { Db } from "./open.js";

export interface GraderGrade extends ProposedGrade {
  grader: string;
  at: Date;
}

export type AttemptGrade = { by: "grader"; rating: Rating } | { by: "you"; rating: Rating; graders: Rating | null };

export interface PastAttempt {
  id: AttemptId;
  concept: TitledNode;
  startedAt: Date;
  outcome: AttemptOutcome | null;
  grade: AttemptGrade | null;
  costMicrousd: number;
}

const latestRating = (givenBy: "grader" | "you") =>
  `(select rating from grade where grade.attempt_id = attempt.id and given_by = '${givenBy}' order by grade.at desc, grade.id desc limit 1)`;

const pastAttemptRow = z
  .object({
    id: attemptId,
    conceptId: nodeId,
    conceptTitle: z.string(),
    startedAt: z.number().int(),
    outcome: attemptOutcome.nullable(),
    graders: rating.nullable(),
    yours: rating.nullable(),
    costMicrousd: z.number().int(),
  })
  .transform(
    (row): PastAttempt => ({
      id: row.id,
      concept: { id: row.conceptId, title: row.conceptTitle },
      startedAt: new Date(row.startedAt),
      outcome: row.outcome,
      grade: attemptGrade(row.yours, row.graders),
      costMicrousd: row.costMicrousd,
    }),
  );

export function readPastAttempts(db: Db, onConcept?: NodeId): PastAttempt[] {
  const rows = db
    .prepare(
      `with recursive inherited (node_id) as (
         select @concept
         union
         select lineage.ancestor_id from lineage join inherited on lineage.descendant_id = inherited.node_id
       )
       select attempt.id, attempt.node_id as conceptId, node.title as conceptTitle, attempt.started_at as startedAt, attempt.outcome,
         ${latestRating("grader")} as graders, ${latestRating("you")} as yours,
         (select coalesce(sum(cost_microusd), 0) from api_call where api_call.attempt_id = attempt.id) as costMicrousd
       from attempt join node on node.id = attempt.node_id
       where @concept is null or attempt.node_id in (select node_id from inherited)
       order by attempt.started_at desc, attempt.id desc`,
    )
    .all({ concept: onConcept ?? null });
  return z.array(pastAttemptRow).parse(rows);
}

function attemptGrade(yours: Rating | null, graders: Rating | null): AttemptGrade | null {
  if (yours !== null) return { by: "you", rating: yours, graders };
  return graders === null ? null : { by: "grader", rating: graders };
}

export function openAttempt(db: Db, attempt: { conceptId: NodeId; kind: string; at: Date }): AttemptId {
  const insert = db.prepare("insert into attempt (node_id, kind, started_at) values (?, ?, ?) returning id").pluck();
  return attemptId.parse(insert.get(attempt.conceptId, attempt.kind, attempt.at.getTime()));
}

export function endAttempt(db: Db, id: AttemptId, ending: { outcome: Exclude<AttemptOutcome, "finished">; record: Json | null; at: Date }): void {
  writeEnding(db, id, ending);
}

export function finishAttempt(db: Db, id: AttemptId, finished: { record: Json; at: Date; grade: GraderGrade }): void {
  const { grade } = finished;
  db.transaction(() => {
    writeEnding(db, id, { outcome: "finished", record: finished.record, at: finished.at });
    db.prepare(
      "insert into grade (attempt_id, at, rating, given_by, grader, feedback, idea_scores) values (?, ?, ?, 'grader', ?, ?, ?)",
    ).run(id, grade.at.getTime(), grade.rating, grade.grader, grade.feedback, JSON.stringify(grade.ideas));
  })();
}

export function saveYourGrade(db: Db, id: AttemptId, grade: { rating: Rating; at: Date }): void {
  db.prepare("insert into grade (attempt_id, at, rating, given_by) values (?, ?, ?, 'you')").run(id, grade.at.getTime(), grade.rating);
}

function writeEnding(db: Db, id: AttemptId, ending: { outcome: AttemptOutcome; record: Json | null; at: Date }): void {
  db.prepare("update attempt set ended_at = ?, outcome = ?, record = ? where id = ?").run(
    ending.at.getTime(),
    ending.outcome,
    ending.record === null ? null : JSON.stringify(ending.record),
    id,
  );
}
