import { CapReached, type Claude } from "../claude/claude.js";
import { ClaudeFailure } from "../claude/failure.js";
import { endAttempt, finishAttempt, openAttempt, saveYourGrade } from "../db/attempts.js";
import { countReviews, readConceptHistories, readWeights, saveWeights } from "../db/history.js";
import { readIdeas, saveIdeas } from "../db/ideas.js";
import type { Db } from "../db/open.js";
import { readSettings } from "../db/settings.js";
import type { ProposedGrade } from "../grading/grader.js";
import { rating, type Rating, ratingNames } from "../grading/rating.js";
import type { Concept } from "../library/concept.js";
import type { CalendarDate } from "../schedule/calendar.js";
import { nextReviewOn } from "../schedule/replay.js";
import { shouldTune, tuneWeights } from "../schedule/tuning.js";
import type { AttemptId } from "./attempt.js";
import { findIdeas, type Idea } from "./ideas.js";
import type { ReviewKind, Session } from "./kind.js";

export interface ReviewTerminal {
  print(text: string): void;
  ask(question: string): Promise<string | null>;
}

export interface Attempt {
  db: Db;
  claude: Claude;
  terminal: ReviewTerminal;
  now(): Date;
  kind: ReviewKind;
  concept: Concept;
}

export type AttemptResult =
  | { outcome: "graded"; attemptId: AttemptId; rating: Rating; dueOn: CalendarDate; tunedOnReviews: number | null }
  | { outcome: "capped"; attemptId: AttemptId; cap: CapReached }
  | { outcome: "quit"; attemptId: AttemptId }
  | { outcome: "failed"; attemptId: AttemptId; failure: ClaudeFailure };

type Reviewed =
  | { outcome: "graded"; grade: ProposedGrade }
  | { outcome: "capped"; cap: CapReached }
  | { outcome: "quit" }
  | { outcome: "failed"; failure: ClaudeFailure };

export const sessionCommands = { finish: "/done", quit: "/quit" } as const;

export async function runAttempt(attempt: Attempt): Promise<AttemptResult> {
  const { db, terminal, now, concept } = attempt;
  const attemptId = openAttempt(db, { conceptId: concept.id, kind: attempt.kind.name, at: now() });
  const reviewed = await tutorAndGrade(attempt, attemptId);
  if (reviewed.outcome !== "graded") return { ...reviewed, attemptId };
  showGrade(terminal, reviewed.grade);
  const yours = readSettings(db).gradeOverride ? await askForYourRating(terminal, reviewed.grade.rating) : null;
  if (yours !== null) saveYourGrade(db, attemptId, { rating: yours, at: now() });
  const tunedOnReviews = await tuneWhenDue(db, now());
  return { outcome: "graded", attemptId, rating: yours ?? reviewed.grade.rating, dueOn: dueOnAfterReview(db, concept), tunedOnReviews };
}

async function tutorAndGrade({ db, claude, terminal, now, kind, concept }: Attempt, attemptId: AttemptId): Promise<Reviewed> {
  let session: Session | undefined;
  try {
    const ideas = await keyIdeas(db, claude, concept, attemptId);
    session = await kind.start({ concept, ideas }, claude, attemptId);
    if ((await converse(session, terminal)) === "quit") {
      endAttempt(db, attemptId, { outcome: "quit", record: session.record(), at: now() });
      return { outcome: "quit" };
    }
    const endedAt = now();
    terminal.print("\nGrading...");
    const grade = await kind.grader.grade({ concept, ideas, record: session.record() }, claude, attemptId);
    finishAttempt(db, attemptId, { record: session.record(), at: endedAt, grade: { ...grade, grader: kind.grader.name, at: now() } });
    return { outcome: "graded", grade };
  } catch (error) {
    const record = session?.record() ?? null;
    if (error instanceof CapReached) {
      endAttempt(db, attemptId, { outcome: "capped", record, at: now() });
      return { outcome: "capped", cap: error };
    }
    if (!(error instanceof ClaudeFailure)) throw error;
    endAttempt(db, attemptId, { outcome: "failed", record, at: now() });
    return { outcome: "failed", failure: error };
  }
}

async function keyIdeas(db: Db, claude: Claude, concept: Concept, attemptId: AttemptId): Promise<Idea[]> {
  const stored = readIdeas(db, concept.id);
  if (stored.length > 0) return stored;
  return saveIdeas(db, concept.id, await findIdeas(claude, concept, attemptId));
}

async function converse(session: Session, terminal: ReviewTerminal): Promise<"finished" | "quit"> {
  terminal.print(`\n${session.opening}`);
  for (;;) {
    const answer = (await terminal.ask("> "))?.trim();
    if (answer === undefined || answer === sessionCommands.quit) return "quit";
    if (answer === sessionCommands.finish) return "finished";
    if (answer === "") continue;
    const said = await session.answer(answer);
    if (said.text !== "") terminal.print(`\n${said.text}`);
    if (said.finished) return "finished";
  }
}

function showGrade(terminal: ReviewTerminal, grade: ProposedGrade): void {
  terminal.print(`\nGrade: ${ratingNames[grade.rating]}`);
  terminal.print(grade.feedback);
  terminal.print("");
  for (const idea of grade.ideas) terminal.print(`  ${idea.score.padEnd(8)}  ${idea.text}`);
  terminal.print("");
}

async function askForYourRating(terminal: ReviewTerminal, proposed: Rating): Promise<Rating | null> {
  for (;;) {
    const answer = await terminal.ask(`Press Enter to accept ${ratingNames[proposed]}, or type 1-4 for your own grade: `);
    if (answer === null) return null;
    if (answer.trim() === "") return proposed;
    const typed = rating.safeParse(Number(answer.trim()));
    if (typed.success) return typed.data;
    terminal.print("Type 1 for Again, 2 for Hard, 3 for Good or 4 for Easy, or press Enter to accept.");
  }
}

async function tuneWhenDue(db: Db, now: Date): Promise<number | null> {
  const reviewCount = countReviews(db);
  if (!shouldTune(reviewCount, readWeights(db))) return null;
  saveWeights(db, { weights: await tuneWeights(readConceptHistories(db)), reviewCount, at: now });
  return reviewCount;
}

function dueOnAfterReview(db: Db, concept: Concept): CalendarDate {
  const reviews = readConceptHistories(db).find((each) => each.id === concept.id)?.reviews ?? [];
  const dueOn = nextReviewOn(reviews, readWeights(db).weights);
  if (dueOn === null) throw new Error(`${concept.title} has no graded review to schedule from`);
  return dueOn;
}
