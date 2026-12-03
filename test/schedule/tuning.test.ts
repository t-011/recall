import { expect, test } from "vitest";
import { shouldTune } from "../../src/schedule/tuning.js";
import { type CurrentWeights, defaultWeights } from "../../src/schedule/weights.js";

const untuned: CurrentWeights = { kind: "default", weights: defaultWeights };
const tunedAtOneHundred: CurrentWeights = { kind: "tuned", weights: defaultWeights, reviewCount: 100 };
const tunedAtTwoHundred: CurrentWeights = { kind: "tuned", weights: defaultWeights, reviewCount: 200 };

test("weights are first tuned after 100 reviews, as the Anki FSRS FAQ advises", () => {
  expect(shouldTune(0, untuned)).toBe(false);
  expect(shouldTune(99, untuned)).toBe(false);
  expect(shouldTune(100, untuned)).toBe(true);
});

test("weights are tuned again each time the review count doubles, as the Anki FSRS FAQ advises", () => {
  expect(shouldTune(199, tunedAtOneHundred)).toBe(false);
  expect(shouldTune(200, tunedAtOneHundred)).toBe(true);
  expect(shouldTune(399, tunedAtTwoHundred)).toBe(false);
  expect(shouldTune(400, tunedAtTwoHundred)).toBe(true);
});
