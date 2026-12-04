import { type PastAttempt, readGradePairs, readPastAttempts } from "../../db/attempts.js";
import { readTreeEdits } from "../../db/edits.js";
import { countReviews, readConceptHistories, readWeights } from "../../db/history.js";
import { readBookTrees } from "../../db/library.js";
import { spentSince, todaysSpend } from "../../db/spend.js";
import { type Rating, ratingNames } from "../../grading/rating.js";
import { graderAgreement } from "../../insight/grader-agreement.js";
import { changeKinds, ingestChanges } from "../../insight/ingest-changes.js";
import type { BookTree } from "../../library/tree.js";
import { addDays, type CalendarDate, calendarDateOf } from "../../schedule/calendar.js";
import { scheduleConcepts } from "../../schedule/queue.js";
import { reviewsForNextTuning } from "../../schedule/tuning.js";
import { type App, type Command, UsageError } from "../command.js";
import { columns, dollars, noBooksYet, plural } from "../format.js";

const ratings = [1, 2, 3, 4] as const satisfies readonly Rating[];

export const statsCommand: Command = {
  name: "stats",
  usage: "stats",
  summary: "show spend, reviews and retention, how the grader and ingest compare with you, and the schedule's tuning",
  async run(app, args) {
    if (args.length > 0) throw new UsageError();
    const books = readBookTrees(app.db);
    if (books.length === 0) {
      app.terminal.print(noBooksYet);
      return 0;
    }
    const attempts = readPastAttempts(app.db);
    const sections = [spend(app, attempts), reviews(app, attempts), graderAgainstYou(app), ingestAgainstYou(app, books), schedule(app)];
    sections.forEach((lines, index) => {
      if (index > 0) app.terminal.print("");
      for (const line of lines) app.terminal.print(line);
    });
    return 0;
  },
};

function spend(app: App, attempts: readonly PastAttempt[]): string[] {
  const { spentMicrousd, capMicrousd } = todaysSpend(app.db, app.now());
  const graded = attempts.filter((attempt) => attempt.outcome === "finished");
  const gradedCost = graded.reduce((total, attempt) => total + attempt.costMicrousd, 0);
  return section("Spend", [
    ["today", `${dollars(spentMicrousd)} of the ${dollars(capMicrousd)} daily cap`],
    ["last 7 days", dollars(spentSince(app.db, startOfDaysAgo(app.now(), 6)))],
    ["all time", dollars(spentSince(app.db, new Date(0)))],
    ["per graded review", graded.length === 0 ? "no graded reviews yet" : `${dollars(gradedCost / graded.length)} on average over ${plural(graded.length, "review")}`],
  ]);
}

function reviews(app: App, attempts: readonly PastAttempt[]): string[] {
  const count = (outcome: PastAttempt["outcome"]) => attempts.filter((attempt) => attempt.outcome === outcome).length;
  const failed = count("failed");
  const outcomes = `${count("finished")} graded, ${count("capped")} capped, ${count("quit")} quit, ${failed} failed`;
  const graded = attempts.flatMap(({ outcome, grade, startedAt }) => (outcome === "finished" && grade !== null ? [{ startedAt, rating: grade.rating }] : []));
  const lastThirtyDays = graded.filter((review) => review.startedAt >= startOfDaysAgo(app.now(), 29));
  const retention =
    graded.length === 0
      ? "no graded reviews yet"
      : `${notRatedAgain(lastThirtyDays)} not rated Again in the last 30 days, ${notRatedAgain(graded)} all time`;
  return section("Reviews", [
    ["attempts", failed === 0 ? outcomes : `${outcomes} (Claude refused, was unreachable or answered in the wrong shape)`],
    ["retention", retention],
    ["reviews due", reviewsDueThisWeek(app)],
  ]);
}

function notRatedAgain(reviews: readonly { rating: Rating }[]): string {
  return share(reviews.filter((review) => review.rating !== 1).length, reviews.length);
}

function reviewsDueThisWeek(app: App): string {
  const today = calendarDateOf(app.now());
  const dueDates = scheduleConcepts(readConceptHistories(app.db), readWeights(app.db).weights).flatMap((concept) =>
    concept.kind === "reviewed" ? [concept.dueOn] : [],
  );
  const days = Array.from({ length: 7 }, (_, offset) => addDays(today, offset));
  return days
    .map((day) => {
      const due = dueDates.filter((dueOn) => (day === today ? dueOn <= day : dueOn === day)).length;
      return `${day === today ? "today" : weekdayOf(day)} ${due}`;
    })
    .join(", ");
}

function graderAgainstYou(app: App): string[] {
  const agreements = graderAgreement(readGradePairs(app.db));
  if (agreements.length === 0) return ["Grader against you", "  No review has both your grade and the grader's yet."];
  return [
    "Grader against you",
    ...agreements.flatMap(({ grader, agreed, total, counts }) => [
      `  ${grader}: you agreed on ${share(agreed, total)} of the reviews you both graded.`,
      ...columns(
        [["grader", "you: Again", "Hard", "Good", "Easy"], ...ratings.map((graders) => [ratingNames[graders], ...ratings.map((yours) => String(counts[graders][yours]))])],
        [1, 2, 3, 4],
      ).map((line) => `    ${line}`),
    ]),
  ];
}

function ingestAgainstYou(app: App, books: readonly BookTree[]): string[] {
  const rows = books.map((book) => {
    const edits = readTreeEdits(app.db, book.source.id).map((logged) => logged.edit);
    const { ingested, changed, byKind, added } = ingestChanges(book, edits);
    const kinds = changeKinds.map((kind) => `${byKind[kind]} ${kind}`).join(", ");
    return [book.source.title, `${share(changed, ingested)} of ingested concepts changed: ${kinds}; ${added} added by hand`];
  });
  return ["Ingest against you", ...columns(rows).map((line) => `  ${line}`)];
}

function schedule(app: App): string[] {
  const current = readWeights(app.db);
  const nextAt = reviewsForNextTuning(current);
  const toGo = nextAt - countReviews(app.db);
  return section("Schedule", [
    ["weights", current.kind === "default" ? "FSRS default weights" : `tuned on ${plural(current.reviewCount, "graded review")}`],
    ["next tuning", toGo > 0 ? `at ${nextAt} graded reviews, ${toGo} to go` : "after your next graded review"],
  ]);
}

function section(title: string, rows: [label: string, value: string][]): string[] {
  return [title, ...columns(rows).map((line) => `  ${line}`)];
}

function share(part: number, whole: number): string {
  return whole === 0 ? "0 of 0" : `${Math.round((100 * part) / whole)}% (${part} of ${whole})`;
}

function startOfDaysAgo(now: Date, days: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
}

function weekdayOf(date: CalendarDate): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}
