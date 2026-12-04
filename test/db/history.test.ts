import { beforeEach, expect, test } from "vitest";
import { countReviews, readConceptHistories, readWeights, saveWeights } from "../../src/db/history.js";
import { type Db, openDb } from "../../src/db/open.js";
import type { NodeId, SourceId } from "../../src/library/ids.js";
import { defaultWeights, fsrsWeights } from "../../src/schedule/weights.js";
import { insertAttempt, insertGrade, insertLineage, insertNode, insertReview, insertSource } from "../support/history.js";

const monday = new Date("2026-11-30T09:00:00");
const tuesday = new Date("2026-12-01T09:00:00");
const wednesday = new Date("2026-12-02T09:00:00");

let db: Db;
let book: SourceId;

beforeEach(() => {
  db = openDb(":memory:");
  book = insertSource(db, monday);
});

function concept(position: number, archivedAt?: Date): NodeId {
  return insertNode(db, { source: book, position, kind: "concept", ...(archivedAt === undefined ? {} : { archivedAt }) });
}

function minutesAfter(moment: Date, minutes: number): Date {
  return new Date(moment.getTime() + minutes * 60_000);
}

function reviewsOf(id: NodeId) {
  return readConceptHistories(db).find((each) => each.id === id)?.reviews;
}

test("concepts come in book order: books in the order they were ingested, then each tree walked by position", () => {
  const laterBook = insertSource(db, wednesday);
  const fromLaterBook = insertNode(db, { source: laterBook, position: 0, kind: "concept" });
  const chapterTwo = insertNode(db, { source: book, position: 1, kind: "group" });
  const chapterOne = insertNode(db, { source: book, position: 0, kind: "group" });
  const twoA = insertNode(db, { source: book, parent: chapterTwo, position: 0, kind: "concept" });
  const oneB = insertNode(db, { source: book, parent: chapterOne, position: 1, kind: "concept" });
  const oneA = insertNode(db, { source: book, parent: chapterOne, position: 0, kind: "concept" });
  const oneSection = insertNode(db, { source: book, parent: chapterOne, position: 2, kind: "group" });
  const oneSectionA = insertNode(db, { source: book, parent: oneSection, position: 0, kind: "concept" });

  expect(readConceptHistories(db).map((each) => each.id)).toEqual([oneA, oneB, oneSectionA, twoA, fromLaterBook]);
});

test("archived concepts, and every concept inside an archived group, are not scheduled", () => {
  const kept = concept(0);
  concept(1, monday);
  const archivedChapter = insertNode(db, { source: book, position: 2, kind: "group", archivedAt: monday });
  insertNode(db, { source: book, parent: archivedChapter, position: 0, kind: "concept" });

  expect(readConceptHistories(db)).toEqual([{ id: kept, reviews: [] }]);
});

test("a concept's reviews are its finished attempts in time order, each at the moment it ended", () => {
  const studied = concept(0);
  insertReview(db, { node: studied, endedAt: wednesday, rating: 3, minutes: 7 });
  insertReview(db, { node: studied, endedAt: monday, rating: 1, minutes: 4 });

  expect(reviewsOf(studied)).toEqual([
    { endedAt: monday, rating: 1, durationMs: 4 * 60_000 },
    { endedAt: wednesday, rating: 3, durationMs: 7 * 60_000 },
  ]);
});

test("your grade overrides the grader's, even when the grader graded again later", () => {
  const studied = concept(0);
  const attempt = insertAttempt(db, { node: studied, startedAt: monday, ended: { at: minutesAfter(monday, 10), outcome: "finished" } });
  insertGrade(db, { attempt, at: minutesAfter(monday, 11), rating: 2, givenBy: "grader" });
  insertGrade(db, { attempt, at: minutesAfter(monday, 12), rating: 4, givenBy: "you" });
  insertGrade(db, { attempt, at: minutesAfter(monday, 13), rating: 1, givenBy: "grader" });

  expect(reviewsOf(studied)?.map((review) => review.rating)).toEqual([4]);
});

test("the latest grade counts when the same giver grades an attempt twice", () => {
  const byGrader = concept(0);
  const byYou = concept(1);
  const gradedTwice = insertAttempt(db, { node: byGrader, startedAt: monday, ended: { at: minutesAfter(monday, 10), outcome: "finished" } });
  insertGrade(db, { attempt: gradedTwice, at: minutesAfter(monday, 11), rating: 2, givenBy: "grader" });
  insertGrade(db, { attempt: gradedTwice, at: minutesAfter(monday, 12), rating: 3, givenBy: "grader" });
  const overriddenTwice = insertAttempt(db, { node: byYou, startedAt: monday, ended: { at: minutesAfter(monday, 10), outcome: "finished" } });
  insertGrade(db, { attempt: overriddenTwice, at: minutesAfter(monday, 11), rating: 4, givenBy: "you" });
  insertGrade(db, { attempt: overriddenTwice, at: minutesAfter(monday, 12), rating: 1, givenBy: "you" });

  expect(reviewsOf(byGrader)?.map((review) => review.rating)).toEqual([3]);
  expect(reviewsOf(byYou)?.map((review) => review.rating)).toEqual([1]);
});

test("failed, quit and unfinished attempts are not reviews, even when graded", () => {
  const studied = concept(0);
  const failed = insertAttempt(db, { node: studied, startedAt: monday, ended: { at: minutesAfter(monday, 5), outcome: "failed" } });
  const quit = insertAttempt(db, { node: studied, startedAt: tuesday, ended: { at: minutesAfter(tuesday, 5), outcome: "quit" } });
  const open = insertAttempt(db, { node: studied, startedAt: wednesday });
  for (const attempt of [failed, quit, open]) insertGrade(db, { attempt, at: wednesday, rating: 3, givenBy: "you" });
  insertReview(db, { node: studied, endedAt: minutesAfter(wednesday, 30), rating: 2 });

  expect(reviewsOf(studied)?.map((review) => review.endedAt)).toEqual([minutesAfter(wednesday, 30)]);
  expect(countReviews(db)).toBe(1);
});

test("a split concept inherits its parent's reviews, and a split of the split inherits both", () => {
  const parent = concept(0, tuesday);
  const child = concept(1, wednesday);
  const sibling = concept(2);
  const grandchild = concept(3);
  insertLineage(db, parent, child);
  insertLineage(db, parent, sibling);
  insertLineage(db, child, grandchild);
  insertReview(db, { node: parent, endedAt: monday, rating: 3 });
  insertReview(db, { node: child, endedAt: tuesday, rating: 2 });
  insertReview(db, { node: grandchild, endedAt: wednesday, rating: 4 });

  expect(reviewsOf(grandchild)?.map((review) => review.endedAt)).toEqual([monday, tuesday, wednesday]);
  expect(reviewsOf(sibling)?.map((review) => review.endedAt)).toEqual([monday]);
  expect(countReviews(db)).toBe(3);
});

test("a concept merged from two splits of one parent counts the parent's review once", () => {
  const parent = concept(0, monday);
  const left = concept(1, tuesday);
  const right = concept(2, tuesday);
  const merged = concept(3);
  insertLineage(db, parent, left);
  insertLineage(db, parent, right);
  insertLineage(db, left, merged);
  insertLineage(db, right, merged);
  insertReview(db, { node: parent, endedAt: monday, rating: 3 });
  insertReview(db, { node: right, endedAt: tuesday, rating: 1 });

  expect(reviewsOf(merged)?.map((review) => review.endedAt)).toEqual([monday, tuesday]);
});

test("weights are the defaults until tuned, then the newest saved weights", () => {
  expect(readWeights(db)).toEqual({ kind: "default", weights: defaultWeights });

  const firstTuning = fsrsWeights.parse(defaultWeights.map((weight) => weight * 1.1));
  const secondTuning = fsrsWeights.parse(defaultWeights.map((weight) => weight * 0.9));
  saveWeights(db, { weights: firstTuning, reviewCount: 100, at: monday });
  saveWeights(db, { weights: secondTuning, reviewCount: 200, at: tuesday });

  expect(readWeights(db)).toEqual({ kind: "tuned", weights: secondTuning, reviewCount: 200 });
});
