import { expect, test } from "vitest";
import { type NodeId, nodeId } from "../../src/library/ids.js";
import { pickNext, reviewStatus, scheduleConcepts } from "../../src/schedule/queue.js";
import type { ConceptHistory, Review } from "../../src/schedule/review.js";
import { defaultWeights } from "../../src/schedule/weights.js";

const today = new Date("2026-12-04T09:00:00");

function graded(endedAt: string | Date): Review {
  return { endedAt: new Date(endedAt), rating: 3, durationMs: 300_000 };
}

function concept(id: number, reviews: Review[] = []): ConceptHistory {
  return { id: nodeId.parse(id), reviews };
}

function reviewEverythingDue(concepts: ConceptHistory[], now: Date): NodeId[] {
  const picked: NodeId[] = [];
  let history = concepts;
  for (let next = pickNext(scheduleConcepts(history, defaultWeights), now); next !== null; next = pickNext(scheduleConcepts(history, defaultWeights), now)) {
    const reviewed = next;
    picked.push(reviewed);
    history = history.map((each) => (each.id === reviewed ? { ...each, reviews: [...each.reviews, graded(now)] } : each));
  }
  return picked;
}

const bookInOrder = [
  concept(10),
  concept(11, [graded("2026-11-25T21:00:00")]),
  concept(12),
  concept(13, [graded("2026-11-20T18:00:00")]),
  concept(14, [graded("2026-11-25T08:00:00")]),
  concept(15, [graded("2026-12-04T07:00:00")]),
];

test("a concept graded today is not offered again until its due date, and is offered on that date", () => {
  const schedule = scheduleConcepts([concept(1, [graded(today)])], defaultWeights);

  expect(pickNext(schedule, today)).toBeNull();
  expect(pickNext(schedule, new Date("2026-12-06T23:59:00"))).toBeNull();
  expect(pickNext(schedule, new Date("2026-12-07T00:01:00"))).toBe(1);
});

test("overdue concepts come first, most overdue first and ties in book order, then new concepts in book order", () => {
  expect(reviewEverythingDue(bookInOrder, today)).toEqual([13, 11, 14, 10, 12]);
});

test("nothing is offered when nothing is due and nothing is new", () => {
  const allGradedToday = [concept(1, [graded(today)]), concept(2, [graded(today)])];

  expect(pickNext(scheduleConcepts(allGradedToday, defaultWeights), today)).toBeNull();
  expect(pickNext([], today)).toBeNull();
});

test("status counts what is due today and new, and says when the next concept comes due", () => {
  expect(reviewStatus(scheduleConcepts(bookInOrder, defaultWeights), today)).toEqual({
    dueToday: 3,
    newConcepts: 2,
    nextDueOn: "2026-12-07",
  });
});
