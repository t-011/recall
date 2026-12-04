import { beforeEach, describe, expect, test } from "vitest";
import type { Rating } from "../../src/grading/rating.js";
import type { Concept } from "../../src/library/concept.js";
import type { AttemptOutcome } from "../../src/reviews/attempt.js";
import { testApp, type TestApp } from "../support/app.js";
import { insertApiCall, insertAttempt, insertGrade } from "../support/history.js";
import { idOf, recall, saveDataStructures } from "../support/library.js";

let app: TestApp;
let queues: Concept;
let stacks: Concept;

beforeEach(() => {
  app = testApp();
  ({ queues, stacks } = saveDataStructures(app.db, new Date("2026-11-30T09:00:00")));
});

function attempt(concept: Concept, startedAt: string, outcome: AttemptOutcome, grades: { grader?: Rating; you?: Rating } = {}, costs: number[] = []) {
  const started = new Date(startedAt);
  const ended = new Date(started.getTime() + 10 * 60_000);
  const id = insertAttempt(app.db, { node: concept.id, startedAt: started, ended: { at: ended, outcome } });
  if (grades.grader !== undefined) insertGrade(app.db, { attempt: id, at: ended, rating: grades.grader, givenBy: "grader" });
  if (grades.you !== undefined) insertGrade(app.db, { attempt: id, at: ended, rating: grades.you, givenBy: "you" });
  for (const costMicrousd of costs) insertApiCall(app.db, { at: started, costMicrousd, attempt: id });
  return id;
}

function aWeekOfAttempts() {
  attempt(queues, "2026-12-01T09:00:00", "finished", { grader: 3, you: 3 }, [20_000, 30_000]);
  attempt(stacks, "2026-12-02T09:00:00", "quit", {}, [10_000]);
  attempt(queues, "2026-12-03T09:00:00", "finished", { grader: 3, you: 1 }, [40_000]);
  attempt(stacks, "2026-12-03T10:00:00", "failed");
  attempt(stacks, "2026-12-04T08:00:00", "finished", { grader: 2 }, [5_000]);
  attempt(queues, "2026-12-04T08:30:00", "capped", {}, [70_000]);
}

describe("recall history", () => {
  test("lists every attempt newest first, with its date, concept, outcome, deciding grade, who gave it, its cost and its id", async () => {
    aWeekOfAttempts();

    expect(await recall(app, "history")).toBe(0);

    expect(app.printed).toEqual([
      "attempt  date        outcome  grade  given by                      cost  concept",
      "      6  2026-12-04  capped                                       $0.07  Queues",
      "      5  2026-12-04  graded   Hard   the grader                   $0.01  Stacks",
      "      4  2026-12-03  failed                                       $0.00  Stacks",
      "      3  2026-12-03  graded   Again  you, over the grader's Good  $0.04  Queues",
      "      2  2026-12-02  quit                                         $0.01  Stacks",
      "      1  2026-12-01  graded   Good   you and the grader           $0.05  Queues",
    ]);
  });

  test("an attempt that never ended shows as not ended", async () => {
    insertAttempt(app.db, { node: queues.id, startedAt: new Date("2026-12-04T08:00:00") });

    await recall(app, "history");

    expect(app.printed[1]).toMatch(/^ {6}1 {2}2026-12-04 {2}not ended {2}/);
  });

  test("with a concept id it lists only that concept's attempts", async () => {
    aWeekOfAttempts();

    expect(await recall(app, "history", String(queues.id))).toBe(0);

    expect(app.printed.map((line) => line.trim().split(/\s+/)[0])).toEqual(["attempt", "6", "3", "1"]);
  });

  test("a concept split from another lists the attempts it inherits, under the old concept's title", async () => {
    aWeekOfAttempts();
    await recall(app, "tree", "split", String(queues.id), "3");
    const secondHalf = idOf(app, "Queues (2 of 2)");

    expect(await recall(app, "history", String(secondHalf))).toBe(0);

    expect(app.printed.slice(1).map((line) => [line.trim().split(/\s+/)[0], line.split(/\s+/).at(-1)])).toEqual([
      ["6", "Queues"],
      ["3", "Queues"],
      ["1", "Queues"],
    ]);
  });

  test("says so when there are no reviews, for all concepts or for one", async () => {
    expect(await recall(app, "history")).toBe(0);
    expect(app.printed).toEqual(['No reviews yet. Run "recall review" to start.']);

    expect(await recall(app, "history", String(stacks.id))).toBe(0);
    expect(app.printed).toEqual(["No reviews of Stacks yet."]);
  });

  test("refuses an id that is not a concept", async () => {
    expect(await recall(app, "history", "999")).toBe(1);
    expect(app.warned).toEqual(['recall: there is no concept with id 999. Run "recall tree --all" to see every id.']);

    expect(await recall(app, "history", "queues")).toBe(2);
    expect(app.warned).toEqual(['recall: "queues" is not an id. Run "recall tree" to see the id of every part.', "usage: recall history [<concept-id>]"]);
  });
});
