import { z } from "zod";
import { readAttempt, saveYourGrade, type StoredAttempt } from "../../db/attempts.js";
import { readConceptHistories, readWeights } from "../../db/history.js";
import { readConcept } from "../../db/library.js";
import type { Db } from "../../db/open.js";
import { readSettings } from "../../db/settings.js";
import { rating, type Rating, ratingNames } from "../../grading/rating.js";
import type { NodeId } from "../../library/ids.js";
import { type AttemptId, attemptId, type AttemptOutcome } from "../../reviews/attempt.js";
import type { CalendarDate } from "../../schedule/calendar.js";
import { scheduleConcepts } from "../../schedule/queue.js";
import { type App, type Command, UsageError } from "../command.js";
import { dateAndDaysAway } from "../format.js";

export type FinishedAttempt = Extract<StoredAttempt, { outcome: "finished" }>;

interface MovedDueDate {
  concept: NodeId;
  was: CalendarDate;
  now: CalendarDate;
}

const whyUngraded = {
  capped: "was stopped by the daily cap before it was graded",
  quit: "was quit before it was graded",
  failed: "failed before it was graded",
} as const satisfies Record<Exclude<AttemptOutcome, "finished">, string>;

export const gradeCommand: Command = {
  name: "grade",
  usage: "grade <attempt-id> <1-4>",
  summary: "set your own grade on a past review, which then decides its schedule",
  async run(app, [id, grade, ...extra]) {
    if (id === undefined || grade === undefined || extra.length > 0) throw new UsageError();
    const attempt = parseAttemptId(id);
    const yours = parseRating(grade);
    if (!readSettings(app.db).gradeOverride) {
      app.terminal.warn("recall: grade-override is off, so the grader's grades stand. To give your own, turn it on with: recall config grade-override on");
      return 1;
    }
    const finished = findFinishedAttempt(app, attempt);
    if (finished === undefined) return 1;
    const moved = dueDatesMovedBy(app.db, () => saveYourGrade(app.db, attempt, { rating: yours, at: app.now() }));
    app.terminal.print(
      `Attempt ${attempt} on ${finished.concept.title} now has your grade, ${ratingNames[yours]}. The grader gave ${ratingNames[finished.graderGrade.rating]}.`,
    );
    reportMovedDueDates(app, moved);
    return 0;
  },
};

export function parseAttemptId(arg: string): AttemptId {
  const parsed = z.string().regex(/^\d+$/).transform(Number).pipe(attemptId).safeParse(arg);
  if (!parsed.success) throw new UsageError(`"${arg}" is not an attempt id. Run "recall history" to see them.`);
  return parsed.data;
}

function parseRating(arg: string): Rating {
  const parsed = z.string().regex(/^\d$/).transform(Number).pipe(rating).safeParse(arg);
  if (!parsed.success) throw new UsageError(`"${arg}" is not a grade. Give 1 for Again, 2 for Hard, 3 for Good or 4 for Easy.`);
  return parsed.data;
}

export function findFinishedAttempt(app: App, id: AttemptId): FinishedAttempt | undefined {
  const attempt = readAttempt(app.db, id);
  if (attempt?.outcome === "finished") return attempt;
  if (attempt === undefined) {
    app.terminal.warn(`recall: there is no attempt ${id}. Run "recall history" to see every attempt id.`);
    return undefined;
  }
  const why = attempt.outcome === null ? "has not ended" : whyUngraded[attempt.outcome];
  app.terminal.warn(`recall: attempt ${id} ${why}, so it has no grade. Run "recall history" to see which attempts were graded.`);
  return undefined;
}

export function dueDatesMovedBy(db: Db, change: () => void): MovedDueDate[] {
  const dueDates = () =>
    new Map(scheduleConcepts(readConceptHistories(db), readWeights(db).weights).flatMap((each) => (each.kind === "reviewed" ? [[each.id, each.dueOn]] : [])));
  const before = dueDates();
  change();
  return [...dueDates()].flatMap(([concept, now]) => {
    const was = before.get(concept);
    return was === undefined || was === now ? [] : [{ concept, was, now }];
  });
}

export function reportMovedDueDates(app: App, moved: readonly MovedDueDate[]): void {
  if (moved.length === 0) app.terminal.print("No due date moved.");
  for (const { concept, was, now } of moved) {
    const scheduled = readConcept(app.db, concept);
    if (scheduled === undefined) throw new Error(`concept ${concept} is scheduled but cannot be read`);
    app.terminal.print(`Next review of ${scheduled.title}: ${dateAndDaysAway(now, app.now())}, moved from ${was}.`);
  }
}
