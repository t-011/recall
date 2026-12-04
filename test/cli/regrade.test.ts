import { beforeEach, describe, expect, test } from "vitest";
import { writeSetting } from "../../src/db/settings.js";
import type { IdeaScore } from "../../src/grading/grader.js";
import { testApp, type TestApp } from "../support/app.js";
import { graderFinds, ideasFound, tutorSays, usageLimitMessage, usageLimitReached } from "../support/claude.js";
import { insertAttempt } from "../support/history.js";
import { idOf, queueIdeas, recall, saveDataStructures } from "../support/library.js";

const firstAnswer = "The first item in is the first one out, and both ends are cheap to use.";

let app: TestApp;

beforeEach(() => {
  app = testApp();
  saveDataStructures(app.db, new Date("2026-12-01T09:00:00"));
});

async function reviewQueues(yourAnswerToTheGrade: "accept" | "not asked") {
  app.claudeReplies.push(
    ideasFound(queueIdeas),
    tutorSays("What do you remember about queues?"),
    tutorSays("Why would a printer want that order?"),
    graderFinds(["recalled", "recalled", "prompted"], "You explained the order and the cost of both ends."),
  );
  app.answers.push(firstAnswer, "/done", ...(yourAnswerToTheGrade === "accept" ? [""] : []));
  expect(await recall(app, "review")).toBe(0);
}

function scriptRegrade(scores: IdeaScore[]) {
  app.claudeReplies.push(graderFinds(scores, `Missed: ${queueIdeas[2]} (p. 13)`));
}

function gradeRows() {
  return app.db.prepare("select rating, given_by, grader from grade order by id").all();
}

describe("recall regrade", () => {
  test("grades the stored session again, shows the old grade beside the new, and says your grade still decides", async () => {
    await reviewQueues("accept");
    scriptRegrade(["recalled", "prompted", "missed"]);

    expect(await recall(app, "regrade", "1")).toBe(0);

    expect(app.printed).toEqual([
      "Regraded attempt 1 on Queues with socratic-rubric-1. Before is the grade socratic-rubric-1 gave on 2026-12-04.",
      "",
      "  before    now",
      "  Good      Hard      grade",
      `  recalled  recalled  ${queueIdeas[0]}`,
      `  recalled  prompted  ${queueIdeas[1]}`,
      `  prompted  missed    ${queueIdeas[2]}`,
      "",
      `Missed: ${queueIdeas[2]} (p. 13)`,
      "",
      "Your own grade, Good, still decides the schedule.",
    ]);
    expect(gradeRows()).toEqual([
      { rating: 3, given_by: "grader", grader: "socratic-rubric-1" },
      { rating: 3, given_by: "you", grader: null },
      { rating: 2, given_by: "grader", grader: "socratic-rubric-1" },
    ]);
    expect(app.sentToClaude.at(-1)?.stdin).toContain(`Student: ${firstAnswer}`);
    await recall(app, "status");
    expect(app.printed[1]).toBe("Next due after today: 2026-12-07, in 3 days.");
  });

  test("with no grade of yours the new grade decides, and the due date it moves is shown", async () => {
    writeSetting(app.db, "grade-override", "off");
    await reviewQueues("not asked");
    scriptRegrade(["recalled", "prompted", "missed"]);

    expect(await recall(app, "regrade", "1")).toBe(0);

    expect(app.printed.at(-1)).toBe("Next review of Queues: 2026-12-06, in 2 days, moved from 2026-12-07.");
  });

  test("Claude Code failing adds no grade and says why", async () => {
    await reviewQueues("accept");
    app.claudeReplies.push(usageLimitReached());

    expect(await recall(app, "regrade", "1")).toBe(1);

    expect(app.warned).toEqual([
      `recall: Claude Code stopped with this error: ${usageLimitMessage}`,
      "No new grade was added, so attempt 1 keeps the grades it had.",
    ]);
    expect(gradeRows()).toHaveLength(2);
  });

  test("refuses an attempt that was never graded, without asking Claude", async () => {
    const quit = insertAttempt(app.db, {
      node: idOf(app, "Queues"),
      startedAt: new Date("2026-12-04T08:00:00"),
      ended: { at: new Date("2026-12-04T08:05:00"), outcome: "quit" },
    });

    expect(await recall(app, "regrade", String(quit))).toBe(1);

    expect(app.warned).toEqual([`recall: attempt ${quit} was quit before it was graded, so it has no grade. Run "recall history" to see which attempts were graded.`]);
    expect(app.sentToClaude).toEqual([]);
  });
});
