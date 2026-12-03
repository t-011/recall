import { type Card, createEmptyCard, fsrs, Rating as FsrsRating, type Grade } from "ts-fsrs";
import type { Rating } from "../grading/rating.js";
import { addDays, type CalendarDate, calendarDateOf } from "./calendar.js";
import { inTimeOrder, type Review } from "./review.js";
import type { FsrsWeights } from "./weights.js";

const fsrsGrades = {
  1: FsrsRating.Again,
  2: FsrsRating.Hard,
  3: FsrsRating.Good,
  4: FsrsRating.Easy,
} as const satisfies Record<Rating, Grade>;

export function nextReviewOn(reviews: readonly Review[], weights: FsrsWeights): CalendarDate | null {
  const inOrder = inTimeOrder(reviews);
  const [first] = inOrder;
  const last = inOrder.at(-1);
  if (first === undefined || last === undefined) return null;
  const scheduler = fsrs({ w: weights, enable_short_term: false, enable_fuzz: true });
  const card = inOrder.reduce<Card>(
    (card, review) => scheduler.next(card, review.endedAt, fsrsGrades[review.rating]).card,
    createEmptyCard(first.endedAt),
  );
  return addDays(calendarDateOf(last.endedAt), card.scheduled_days);
}
