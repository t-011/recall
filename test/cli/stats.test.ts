import { beforeEach, describe, expect, test } from "vitest";
import type { Rating } from "../../src/grading/rating.js";
import type { AttemptOutcome } from "../../src/reviews/attempt.js";
import { testApp, type TestApp } from "../support/app.js";
import { insertApiCall, insertAttempt, insertGrade } from "../support/history.js";
import { appWithBooks, idOf, recall } from "../support/library.js";

let app: TestApp;

beforeEach(() => {
  app = appWithBooks();
});

function attempt(title: string, startedAt: string, outcome: AttemptOutcome, costMicrousd: number, grades: { grader?: Rating; you?: Rating } = {}) {
  const started = new Date(startedAt);
  const ended = new Date(started.getTime() + 10 * 60_000);
  const id = insertAttempt(app.db, { node: idOf(app, title), startedAt: started, ended: { at: ended, outcome } });
  if (grades.grader !== undefined) insertGrade(app.db, { attempt: id, at: ended, rating: grades.grader, givenBy: "grader", grader: "socratic-rubric-1" });
  if (grades.you !== undefined) insertGrade(app.db, { attempt: id, at: ended, rating: grades.you, givenBy: "you" });
  insertApiCall(app.db, { at: started, costMicrousd, attempt: id });
  return id;
}

function section(title: string): string[] {
  const start = app.printed.indexOf(title);
  const end = app.printed.indexOf("", start);
  return app.printed.slice(start, end === -1 ? undefined : end);
}

describe("recall stats on a small known history", () => {
  beforeEach(async () => {
    attempt("Recursion", "2026-10-01T09:00:00", "finished", 100_000, { grader: 1, you: 1 });
    attempt("Selection sort", "2026-11-28T09:00:00", "finished", 60_000, { grader: 3, you: 3 });
    attempt("Big O notation", "2026-12-01T09:00:00", "finished", 50_000, { grader: 3, you: 1 });
    const breadthFirst = attempt("Breadth-first search", "2026-12-02T09:00:00", "finished", 40_000, { grader: 2, you: 3 });
    insertGrade(app.db, { attempt: breadthFirst, at: new Date("2026-12-03T12:00:00"), rating: 3, givenBy: "grader", grader: "socratic-rubric-2" });
    attempt("Dijkstra", "2026-12-03T09:00:00", "finished", 50_000, { grader: 3 });
    attempt("Dijkstra", "2026-12-03T10:00:00", "quit", 20_000);
    attempt("Big O notation", "2026-12-04T08:00:00", "capped", 30_000);
    attempt("Selection sort", "2026-12-04T08:30:00", "failed", 10_000);

    await recall(app, "tree", "rename", String(idOf(app, "Big O notation")), "Big O");
    await recall(app, "tree", "split", String(idOf(app, "Binary search")), "3");
    await recall(app, "tree", "archive", String(idOf(app, "Recursion")));
    await recall(app, "tree", "add", "grokking", "16-16", "Index");

    expect(await recall(app, "stats")).toBe(0);
  });

  test("spend: today's against the cap, the last 7 days from Nov 28, all time, and the average over the 5 graded reviews", () => {
    expect(section("Spend")).toEqual([
      "Spend",
      "  today              $0.04 of the $2.00 daily cap",
      "  last 7 days        $0.26",
      "  all time           $0.36",
      "  per graded review  $0.06 on average over 5 reviews",
    ]);
  });

  test("reviews: each outcome, the share not rated Again since Nov 5 and in all, and how many are due on each of 7 days", () => {
    expect(section("Reviews")).toEqual([
      "Reviews",
      "  attempts     5 graded, 1 capped, 1 quit, 1 failed (Claude refused, was unreachable or answered in the wrong shape)",
      "  retention    75% (3 of 4) not rated Again in the last 30 days, 60% (3 of 5) all time",
      "  reviews due  today 2, Sat 1, Sun 1, Mon 0, Tue 0, Wed 0, Thu 0",
    ]);
  });

  test("grader against you: agreement and the count of each grader rating against yours, for each grader", () => {
    expect(section("Grader against you")).toEqual([
      "Grader against you",
      "  socratic-rubric-1: you agreed on 50% (2 of 4) of the reviews you both graded.",
      "    grader  you: Again  Hard  Good  Easy",
      "    Again            1     0     0     0",
      "    Hard             0     0     1     0",
      "    Good             1     0     1     0",
      "    Easy             0     0     0     0",
      "  socratic-rubric-2: you agreed on 100% (1 of 1) of the reviews you both graded.",
      "    grader  you: Again  Hard  Good  Easy",
      "    Again            0     0     0     0",
      "    Hard             0     0     0     0",
      "    Good             0     0     1     0",
      "    Easy             0     0     0     0",
    ]);
  });

  test("ingest against you: per book, the share of ingested concepts renamed, split, merged or archived, and the concepts added by hand", () => {
    expect(section("Ingest against you")).toEqual([
      "Ingest against you",
      "  Grokking Basics  75% (3 of 4) of ingested concepts changed: 1 renamed, 1 split, 0 merged, 1 archived; 1 added by hand",
      "  Graph Notes      0% (0 of 2) of ingested concepts changed: 0 renamed, 0 split, 0 merged, 0 archived; 0 added by hand",
    ]);
  });

  test("schedule: default weights and how many graded reviews until the first tuning", () => {
    expect(section("Schedule")).toEqual(["Schedule", "  weights      FSRS default weights", "  next tuning  at 100 graded reviews, 95 to go"]);
  });
});

describe("recall stats", () => {
  test("counts concepts archived with their group, and each merged concept once however many edits touched it", async () => {
    await recall(app, "tree", "merge", String(idOf(app, "Binary search")), String(idOf(app, "Big O notation")));
    await recall(app, "tree", "rename", String(idOf(app, "Binary search")), "Searching basics");
    await recall(app, "tree", "archive", String(idOf(app, "Sorting")));

    await recall(app, "stats");

    expect(section("Ingest against you")[1]).toBe(
      "  Grokking Basics  75% (3 of 4) of ingested concepts changed: 0 renamed, 0 split, 2 merged, 1 archived; 0 added by hand",
    );
  });

  test("after tuning it shows the reviews the weights were tuned on and when the next tuning comes", async () => {
    app.db.prepare("insert into fsrs_weights (at, review_count, weights) values (?, ?, ?)").run(0, 120, JSON.stringify(Array.from({ length: 21 }, () => 1)));

    await recall(app, "stats");

    expect(section("Schedule")).toEqual(["Schedule", "  weights      tuned on 120 graded reviews", "  next tuning  at 240 graded reviews, 240 to go"]);
  });

  test("with books but no reviews yet it says so in each section that needs them", async () => {
    expect(await recall(app, "stats")).toBe(0);

    expect(section("Spend").at(-1)).toBe("  per graded review  no graded reviews yet");
    expect(section("Reviews")).toEqual([
      "Reviews",
      "  attempts     0 graded, 0 capped, 0 quit, 0 failed",
      "  retention    no graded reviews yet",
      "  reviews due  today 0, Sat 0, Sun 0, Mon 0, Tue 0, Wed 0, Thu 0",
    ]);
    expect(section("Grader against you")).toEqual(["Grader against you", "  No review has both your grade and the grader's yet."]);
  });

  test("with no books it says how to add one", async () => {
    const empty = testApp();

    expect(await recall(empty, "stats")).toBe(0);

    expect(empty.printed).toEqual(['No books yet. Add one with "recall ingest <file.pdf>".']);
  });
});
