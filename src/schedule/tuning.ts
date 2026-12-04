import { calendarDateOf, daysBetween } from "./calendar.js";
import { type ConceptHistory, inTimeOrder } from "./review.js";
import { type CurrentWeights, type FsrsWeights, fsrsWeights } from "./weights.js";

export const reviewsBeforeFirstTuning = 100;

export function shouldTune(reviewCount: number, current: CurrentWeights): boolean {
  return reviewCount >= reviewsForNextTuning(current);
}

export function reviewsForNextTuning(current: CurrentWeights): number {
  switch (current.kind) {
    case "default":
      return reviewsBeforeFirstTuning;
    case "tuned":
      return 2 * current.reviewCount;
  }
}

export async function tuneWeights(concepts: readonly ConceptHistory[]): Promise<FsrsWeights> {
  const { computeParameters, FSRSBindingItem, FSRSBindingReview } = await import("@open-spaced-repetition/binding");
  const items = concepts.flatMap(({ reviews }) => {
    const inOrder = inTimeOrder(reviews);
    const steps = inOrder.map((review, index) => {
      const previous = inOrder[index - 1];
      const daysSincePrevious = previous === undefined ? 0 : daysBetween(calendarDateOf(previous.endedAt), calendarDateOf(review.endedAt));
      return new FSRSBindingReview(review.rating, daysSincePrevious);
    });
    return steps.slice(1).map((_, index) => new FSRSBindingItem(steps.slice(0, index + 2)));
  });
  return fsrsWeights.parse(await computeParameters(items, { enableShortTerm: false }));
}
