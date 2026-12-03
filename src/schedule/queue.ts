import type { NodeId } from "../library/ids.js";
import { type CalendarDate, calendarDateOf, daysBetween } from "./calendar.js";
import { nextReviewOn } from "./replay.js";
import type { ConceptHistory } from "./review.js";
import type { FsrsWeights } from "./weights.js";

export type ScheduledConcept = { kind: "new"; id: NodeId } | { kind: "reviewed"; id: NodeId; dueOn: CalendarDate };

type ReviewedConcept = Extract<ScheduledConcept, { kind: "reviewed" }>;

export interface ReviewStatus {
  dueToday: number;
  newConcepts: number;
  nextDueOn: CalendarDate | null;
}

export function scheduleConcepts(conceptsInBookOrder: readonly ConceptHistory[], weights: FsrsWeights): ScheduledConcept[] {
  return conceptsInBookOrder.map(({ id, reviews }) => {
    const dueOn = nextReviewOn(reviews, weights);
    return dueOn === null ? { kind: "new", id } : { kind: "reviewed", id, dueOn };
  });
}

export function pickNext(schedule: readonly ScheduledConcept[], now: Date): NodeId | null {
  const today = calendarDateOf(now);
  const daysOverdue = (concept: ReviewedConcept) => daysBetween(concept.dueOn, today);
  const [mostOverdue] = reviewedConcepts(schedule)
    .filter((concept) => daysOverdue(concept) >= 0)
    .toSorted((a, b) => daysOverdue(b) - daysOverdue(a));
  const firstNew = schedule.find((concept) => concept.kind === "new");
  return (mostOverdue ?? firstNew)?.id ?? null;
}

export function reviewStatus(schedule: readonly ScheduledConcept[], now: Date): ReviewStatus {
  const today = calendarDateOf(now);
  const dueDates = reviewedConcepts(schedule).map((concept) => concept.dueOn);
  return {
    dueToday: dueDates.filter((dueOn) => dueOn <= today).length,
    newConcepts: schedule.filter((concept) => concept.kind === "new").length,
    nextDueOn: dueDates.filter((dueOn) => dueOn > today).toSorted()[0] ?? null,
  };
}

function reviewedConcepts(schedule: readonly ScheduledConcept[]): ReviewedConcept[] {
  return schedule.filter((concept) => concept.kind === "reviewed");
}
