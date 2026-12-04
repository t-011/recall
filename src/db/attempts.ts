import type { ProposedGrade } from "../grading/grader.js";
import type { Rating } from "../grading/rating.js";
import type { NodeId } from "../library/ids.js";
import { type AttemptId, attemptId, type AttemptOutcome } from "../reviews/attempt.js";
import type { Json } from "../reviews/kind.js";
import type { Db } from "./open.js";

export interface GraderGrade extends ProposedGrade {
  grader: string;
  at: Date;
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
