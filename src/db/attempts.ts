import { z } from "zod";
import { type ProposedGrade, type ScoredIdea, scoredIdea } from "../grading/grader.js";
import { rating, type Rating } from "../grading/rating.js";
import type { GradePair } from "../insight/grader-agreement.js";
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

export interface StoredGraderGrade {
  rating: Rating;
  grader: string;
  at: Date;
  ideas: ScoredIdea[];
}

interface AttemptBasics {
  id: AttemptId;
  concept: TitledNode;
  kind: string;
}

export type StoredAttempt =
  | (AttemptBasics & { outcome: "finished"; record: Json | null; graderGrade: StoredGraderGrade; yours: Rating | null })
  | (AttemptBasics & { outcome: Exclude<AttemptOutcome, "finished"> | null });

const storedJson = z
  .string()
  .transform((text): unknown => JSON.parse(text))
  .pipe(z.json());

const storedAttemptRow = z.object({
  id: attemptId,
  conceptId: nodeId,
  conceptTitle: z.string(),
  kind: z.string(),
  outcome: attemptOutcome.nullable(),
  record: storedJson.nullable(),
  yours: rating.nullable(),
});

const storedIdeaScores = z
  .string()
  .transform((text): unknown => JSON.parse(text))
  .pipe(z.array(scoredIdea));

const graderGradeRow = z.object({
  rating,
  grader: z.string(),
  at: z.number().int().transform((ms) => new Date(ms)),
  ideas: storedIdeaScores.nullable().transform((ideas) => ideas ?? []),
});

const ideaScoresRow = z.object({ conceptId: nodeId, ideas: storedIdeaScores });

export function readIdeaScoresByConcept(db: Db): Map<NodeId, ScoredIdea[][]> {
  const rows = z.array(ideaScoresRow).parse(
    db
      .prepare(
        `select conceptId, ideas from (
           select attempt.node_id as conceptId, attempt.ended_at as endedAt, attempt.id,
             (select idea_scores from grade where grade.attempt_id = attempt.id and given_by = 'grader'
              order by grade.at desc, grade.id desc limit 1) as ideas
           from attempt where attempt.outcome = 'finished'
         )
         where ideas is not null
         order by endedAt desc, id desc`,
      )
      .all(),
  );
  const byConcept = new Map<NodeId, ScoredIdea[][]>();
  for (const { conceptId, ideas } of rows) byConcept.set(conceptId, [...(byConcept.get(conceptId) ?? []), ideas]);
  return byConcept;
}

export function readAttempt(db: Db, id: AttemptId): StoredAttempt | undefined {
  const row = storedAttemptRow.optional().parse(
    db
      .prepare(
        `select attempt.id, attempt.node_id as conceptId, node.title as conceptTitle, attempt.kind, attempt.outcome, attempt.record,
           ${latestRating("you")} as yours
         from attempt join node on node.id = attempt.node_id where attempt.id = ?`,
      )
      .get(id),
  );
  if (row === undefined) return undefined;
  const basics = { id: row.id, concept: { id: row.conceptId, title: row.conceptTitle }, kind: row.kind };
  if (row.outcome !== "finished") return { ...basics, outcome: row.outcome };
  const graderGrade = graderGradeRow.optional().parse(
    db
      .prepare(
        `select rating, grader, at, idea_scores as ideas from grade
         where attempt_id = ? and given_by = 'grader' order by at desc, id desc limit 1`,
      )
      .get(id),
  );
  if (graderGrade === undefined) throw new Error(`attempt ${id} is finished but has no grade from a grader`);
  return { ...basics, outcome: "finished", record: row.record, graderGrade, yours: row.yours };
}

const gradePairRow = z.object({ grader: z.string(), graders: rating, yours: rating });

export function readGradePairs(db: Db): GradePair[] {
  return z.array(gradePairRow).parse(
    db
      .prepare(
        `select grader, graders, yours from (
           select graded.grader,
             (select rating from grade where grade.attempt_id = attempt.id and given_by = 'grader' and grade.grader = graded.grader
              order by grade.at desc, grade.id desc limit 1) as graders,
             ${latestRating("you")} as yours
           from (select distinct attempt_id, grader from grade where given_by = 'grader') as graded
           join attempt on attempt.id = graded.attempt_id
           where attempt.outcome = 'finished'
         )
         where yours is not null`,
      )
      .all(),
  );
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
  db.transaction(() => {
    writeEnding(db, id, { outcome: "finished", record: finished.record, at: finished.at });
    saveGraderGrade(db, id, finished.grade);
  })();
}

export function saveGraderGrade(db: Db, id: AttemptId, grade: GraderGrade): void {
  db.prepare("insert into grade (attempt_id, at, rating, given_by, grader, feedback, idea_scores) values (?, ?, ?, 'grader', ?, ?, ?)").run(
    id,
    grade.at.getTime(),
    grade.rating,
    grade.grader,
    grade.feedback,
    JSON.stringify(grade.ideas),
  );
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
