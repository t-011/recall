import { expect, test } from "vitest";
import type { Rating } from "../../src/grading/rating.js";
import { calendarDateOf, daysBetween } from "../../src/schedule/calendar.js";
import { nextReviewOn } from "../../src/schedule/replay.js";
import type { Review } from "../../src/schedule/review.js";
import { defaultWeights, type FsrsWeights, fsrsWeights } from "../../src/schedule/weights.js";

const thursdayMorning = new Date("2026-12-04T09:00:00");

function review(endedAt: Date, rating: Rating): Review {
  return { endedAt, rating, durationMs: 300_000 };
}

function daysUntilDue(reviewedAt: Date, rating: Rating, weights: FsrsWeights = defaultWeights): number | null {
  const dueOn = nextReviewOn([review(reviewedAt, rating)], weights);
  return dueOn === null ? null : daysBetween(calendarDateOf(reviewedAt), dueOn);
}

test("a first review graded Again, Hard or Good is due 1, 2 or 3 days later", () => {
  expect(nextReviewOn([review(thursdayMorning, 1)], defaultWeights)).toBe("2026-12-05");
  expect(nextReviewOn([review(thursdayMorning, 2)], defaultWeights)).toBe("2026-12-06");
  expect(nextReviewOn([review(thursdayMorning, 3)], defaultWeights)).toBe("2026-12-07");
});

test("a first review graded Easy is due 8 days later, spread from 6 to 10 days by fuzz", () => {
  const reviewTimes = Array.from({ length: 60 }, (_, index) => new Date(Date.parse("2026-12-04T09:00:00Z") + index * 25_201_000));
  const intervals = reviewTimes.map((reviewedAt) => daysUntilDue(reviewedAt, 4) ?? 0).toSorted((a, b) => a - b);

  expect(new Set(intervals)).toEqual(new Set([6, 7, 8, 9, 10]));
  expect(intervals[intervals.length / 2]).toBe(8);
});

test("the same history gives the same due date on every read", () => {
  const history = [review(thursdayMorning, 4), review(new Date("2026-12-12T20:00:00"), 3)];
  const reads = Array.from({ length: 5 }, () => nextReviewOn(history, defaultWeights));

  expect(new Set(reads).size).toBe(1);
});

test("reviews replay in time order whatever order they arrive in", () => {
  const first = review(thursdayMorning, 3);
  const second = review(new Date("2026-12-07T10:00:00"), 1);

  expect(nextReviewOn([second, first], defaultWeights)).toBe(nextReviewOn([first, second], defaultWeights));
});

test("a concept with no reviews has no due date", () => {
  expect(nextReviewOn([], defaultWeights)).toBeNull();
});

test("new weights change the next interval: Easy starting at one day lands a day after Good", () => {
  const easyStartsAtOneDay = fsrsWeights.parse(defaultWeights.map((weight, index) => (index === 3 ? 1 : weight)));

  expect(daysUntilDue(thursdayMorning, 4, defaultWeights)).toBeGreaterThanOrEqual(6);
  expect(daysUntilDue(thursdayMorning, 4, easyStartsAtOneDay)).toBe(4);
});
