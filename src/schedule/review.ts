import type { Rating } from "../grading/rating.js";
import type { NodeId } from "../library/ids.js";

export interface Review {
  endedAt: Date;
  rating: Rating;
  durationMs: number;
}

export interface ConceptHistory {
  id: NodeId;
  reviews: readonly Review[];
}

export function inTimeOrder(reviews: readonly Review[]): Review[] {
  return reviews.toSorted((a, b) => a.endedAt.getTime() - b.endedAt.getTime());
}
