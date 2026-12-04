import { beforeEach, expect, test } from "vitest";
import { readWeights } from "../../src/db/history.js";
import { testApp, type TestApp } from "../support/app.js";
import { insertNode, insertReview, insertSource } from "../support/history.js";
import { appWithBooks, idOf, recall } from "../support/library.js";

let app: TestApp;

beforeEach(() => {
  app = withoutClaude(testApp());
});

function withoutClaude(tuning: TestApp): TestApp {
  tuning.claude = () => {
    throw new Error("tuning must not call Claude");
  };
  return tuning;
}

function gradedReviews(count: number): void {
  const shelf = insertSource(app.db, new Date("2026-10-01T09:00:00"));
  for (let position = 0; position < count / 2; position++) {
    const concept = insertNode(app.db, { source: shelf, position, kind: "concept" });
    insertReview(app.db, { node: concept, endedAt: new Date("2026-11-01T09:00:00"), rating: 3 });
    insertReview(app.db, { node: concept, endedAt: new Date("2026-11-04T09:00:00"), rating: ((position % 4) + 1) as 1 | 2 | 3 | 4 });
  }
}

test("below 100 graded reviews it says how many more are needed and keeps the default weights", async () => {
  gradedReviews(98);

  expect(await recall(app, "tune")).toBe(1);

  expect(app.warned).toEqual([
    "recall: tuning needs 100 graded reviews and you have 98, 2 short. recall tunes by itself at 100, and until then the schedule uses the FSRS default weights.",
  ]);
  expect(readWeights(app.db).kind).toBe("default");
});

test("at 100 graded reviews it tunes the schedule now, saves the weights, and says when it tunes again", async () => {
  gradedReviews(100);

  expect(await recall(app, "tune")).toBe(0);

  expect(app.printed).toEqual(["Tuned the schedule to your 100 graded reviews. recall tunes it again by itself at 200."]);
  expect(readWeights(app.db)).toMatchObject({ kind: "tuned", reviewCount: 100 });
  expect(app.sentToClaude).toEqual([]);
});

test("tunes a concept merged from two that were reviewed on the same day", async () => {
  app = withoutClaude(appWithBooks());
  gradedReviews(96);
  for (const title of ["Binary search", "Big O notation"]) {
    insertReview(app.db, { node: idOf(app, title), endedAt: new Date("2026-11-10T09:00:00"), rating: 3 });
    insertReview(app.db, { node: idOf(app, title), endedAt: new Date("2026-11-20T09:00:00"), rating: 3 });
  }
  await recall(app, "tree", "merge", String(idOf(app, "Binary search")), String(idOf(app, "Big O notation")));

  expect(await recall(app, "tune")).toBe(0);

  expect(readWeights(app.db)).toMatchObject({ kind: "tuned", reviewCount: 100 });
});

test("takes no arguments", async () => {
  expect(await recall(app, "tune", "now")).toBe(2);
  expect(app.warned).toEqual(["usage: recall tune"]);
});
