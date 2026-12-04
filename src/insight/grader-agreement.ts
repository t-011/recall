import type { Rating } from "../grading/rating.js";

export interface GradePair {
  grader: string;
  graders: Rating;
  yours: Rating;
}

export interface GraderAgreement {
  grader: string;
  agreed: number;
  total: number;
  counts: Record<Rating, Record<Rating, number>>;
}

export function graderAgreement(pairs: readonly GradePair[]): GraderAgreement[] {
  const graders = [...new Set(pairs.map((pair) => pair.grader))].toSorted();
  return graders.map((grader) => {
    const theirs = pairs.filter((pair) => pair.grader === grader);
    return {
      grader,
      agreed: theirs.filter((pair) => pair.graders === pair.yours).length,
      total: theirs.length,
      counts: byRating((graders) => byRating((yours) => theirs.filter((pair) => pair.graders === graders && pair.yours === yours).length)),
    };
  });
}

function byRating<Value>(valueFor: (rating: Rating) => Value): Record<Rating, Value> {
  return { 1: valueFor(1), 2: valueFor(2), 3: valueFor(3), 4: valueFor(4) };
}
