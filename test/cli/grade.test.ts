import { beforeEach, describe, expect, test } from "vitest";
import { writeSetting } from "../../src/db/settings.js";
import type { Concept } from "../../src/library/concept.js";
import { testApp, type TestApp } from "../support/app.js";
import { insertAttempt, insertGrade, insertReview } from "../support/history.js";
import { recall, saveDataStructures } from "../support/library.js";

const thisMorning = new Date("2026-12-04T08:00:00");

let app: TestApp;
let queues: Concept;

beforeEach(() => {
  app = testApp();
  ({ queues } = saveDataStructures(app.db, new Date("2026-11-30T09:00:00")));
});

function gradeRows() {
  return app.db.prepare("select attempt_id, rating, given_by from grade order by id").all();
}

function reviewOfQueuesAcceptedAsGood() {
  const attempt = insertReview(app.db, { node: queues.id, endedAt: thisMorning, rating: 3 });
  insertGrade(app.db, { attempt, at: thisMorning, rating: 3, givenBy: "you" });
  return attempt;
}

describe("recall grade", () => {
  test("your grade replaces the one that decided the schedule, and the due date moves with it", async () => {
    const attempt = reviewOfQueuesAcceptedAsGood();

    expect(await recall(app, "grade", String(attempt), "1")).toBe(0);

    expect(app.printed).toEqual([
      "Attempt 1 on Queues now has your grade, Again. The grader gave Good.",
      "Next review of Queues: 2026-12-05, tomorrow, moved from 2026-12-07.",
    ]);
    expect(gradeRows()).toEqual([
      { attempt_id: 1, rating: 3, given_by: "grader" },
      { attempt_id: 1, rating: 3, given_by: "you" },
      { attempt_id: 1, rating: 1, given_by: "you" },
    ]);
    await recall(app, "status");
    expect(app.printed[1]).toBe("Next due after today: 2026-12-05, tomorrow.");
  });

  test("overrides a grade the grader gave alone", async () => {
    const attempt = insertReview(app.db, { node: queues.id, endedAt: thisMorning, rating: 1 });

    expect(await recall(app, "grade", String(attempt), "2")).toBe(0);

    expect(app.printed).toEqual([
      "Attempt 1 on Queues now has your grade, Hard. The grader gave Again.",
      "Next review of Queues: 2026-12-06, in 2 days, moved from 2026-12-05.",
    ]);
  });

  test("a due date moved into the past says how long ago it was", async () => {
    const attempt = insertReview(app.db, { node: queues.id, endedAt: new Date("2026-12-01T09:00:00"), rating: 3 });

    await recall(app, "grade", String(attempt), "1");

    expect(app.printed.at(-1)).toBe("Next review of Queues: 2026-12-02, 2 days ago, moved from 2026-12-04.");
  });

  test("says when the grade moves no due date", async () => {
    const attempt = reviewOfQueuesAcceptedAsGood();

    expect(await recall(app, "grade", String(attempt), "3")).toBe(0);

    expect(app.printed.at(-1)).toBe("No due date moved.");
  });

  test("moves the due date of every concept that inherits the attempt through a split", async () => {
    const attempt = reviewOfQueuesAcceptedAsGood();
    await recall(app, "tree", "split", String(queues.id), "3");

    await recall(app, "grade", String(attempt), "1");

    expect(app.printed.slice(1)).toEqual([
      "Next review of Queues (1 of 2): 2026-12-05, tomorrow, moved from 2026-12-07.",
      "Next review of Queues (2 of 2): 2026-12-05, tomorrow, moved from 2026-12-07.",
    ]);
  });

  test("is refused with how to turn it on when grade-override is off, and changes nothing", async () => {
    const attempt = reviewOfQueuesAcceptedAsGood();
    writeSetting(app.db, "grade-override", "off");

    expect(await recall(app, "grade", String(attempt), "1")).toBe(1);

    expect(app.warned).toEqual([
      "recall: grade-override is off, so the grader's grades stand. To give your own, turn it on with: recall config grade-override on",
    ]);
    expect(gradeRows()).toHaveLength(2);
  });

  test("refuses an attempt that was never graded or does not exist", async () => {
    const quit = insertAttempt(app.db, { node: queues.id, startedAt: thisMorning, ended: { at: thisMorning, outcome: "quit" } });
    const open = insertAttempt(app.db, { node: queues.id, startedAt: thisMorning });

    expect(await recall(app, "grade", String(quit), "3")).toBe(1);
    expect(app.warned).toEqual([`recall: attempt ${quit} was quit before it was graded, so it has no grade. Run "recall history" to see which attempts were graded.`]);

    expect(await recall(app, "grade", String(open), "3")).toBe(1);
    expect(app.warned).toEqual([`recall: attempt ${open} has not ended, so it has no grade. Run "recall history" to see which attempts were graded.`]);

    expect(await recall(app, "grade", "99", "3")).toBe(1);
    expect(app.warned).toEqual(['recall: there is no attempt 99. Run "recall history" to see every attempt id.']);
    expect(gradeRows()).toEqual([]);
  });

  test("shows its usage for a grade outside 1 to 4 or a missing one", async () => {
    const attempt = reviewOfQueuesAcceptedAsGood();

    expect(await recall(app, "grade", String(attempt), "5")).toBe(2);
    expect(app.warned).toEqual(['recall: "5" is not a grade. Give 1 for Again, 2 for Hard, 3 for Good or 4 for Easy.', "usage: recall grade <attempt-id> <1-4>"]);

    expect(await recall(app, "grade", String(attempt))).toBe(2);
    expect(app.warned).toEqual(["usage: recall grade <attempt-id> <1-4>"]);
  });
});
