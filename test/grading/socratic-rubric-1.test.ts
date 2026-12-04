import { expect, test } from "vitest";
import type { IdeaScore } from "../../src/grading/grader.js";
import { ratingNames } from "../../src/grading/rating.js";
import { ratingFor } from "../../src/grading/socratic-rubric-1/rubric.js";

const cases: [scores: IdeaScore[], expected: keyof typeof ratingNames, why: string][] = [
  [["recalled", "recalled", "recalled", "recalled"], 4, "every idea recalled unprompted is Easy"],
  [["recalled", "recalled", "prompted", "prompted"], 3, "no idea missed and half recalled is Good"],
  [["recalled", "prompted", "prompted", "prompted"], 2, "no idea missed but most only prompted is Hard"],
  [["recalled", "recalled", "recalled", "missed"], 2, "one idea missed is Hard, however well the rest went"],
  [["recalled", "prompted", "missed", "missed"], 2, "half the ideas reached is Hard"],
  [["recalled", "missed", "missed", "missed"], 1, "fewer than half reached is Again"],
  [["missed", "missed", "missed"], 1, "nothing reached is Again"],
];

test.each(cases)("%j rates %i: %s", (scores, expected) => {
  expect(ratingFor(scores)).toBe(expected);
});
