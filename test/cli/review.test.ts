import { beforeEach, describe, expect, test } from "vitest";
import { commands } from "../../src/cli/commands/index.js";
import { runCli } from "../../src/cli/run.js";
import { readWeights } from "../../src/db/history.js";
import { saveIdeas } from "../../src/db/ideas.js";
import { writeSetting } from "../../src/db/settings.js";
import type { IdeaScore } from "../../src/grading/grader.js";
import { testApp, type TestApp } from "../support/app.js";
import { claudeCodeMissing, graderFinds, ideasFound, tutorSays, usageLimitMessage, usageLimitReached } from "../support/claude.js";
import { insertNode, insertReview, insertSource } from "../support/history.js";
import { idOf, queueIdeas, saveDataStructures } from "../support/library.js";

const opening = "What do you remember about queues?";
const firstAnswer = "The first item in is the first one out, and both ends are cheap to use.";
const header = [
  "Queues (Data Structures, pp. 12–13)",
  "Answer in your own words. Type /done for your grade, or /quit to stop without one.",
];
const acceptGood = "Press Enter to accept Good, or type 1-4 for your own grade: ";

let app: TestApp;

beforeEach(() => {
  app = testApp();
  saveDataStructures(app.db, new Date("2026-12-01T09:00:00"));
});

function review() {
  return runCli(["review"], app, commands);
}

function scriptOneExchange(scores: IdeaScore[] = ["recalled", "recalled", "prompted"]) {
  app.claudeReplies.push(
    ideasFound(queueIdeas),
    tutorSays(opening),
    tutorSays("Why would a printer want that order?"),
    graderFinds(scores, "You explained the order and the cost of both ends."),
  );
}

function grades() {
  return app.db.prepare("select rating, given_by from grade order by id").all();
}

describe("recall review", () => {
  test("shows the concept, its book and pages, then the session, the grade and the next due date", async () => {
    scriptOneExchange();
    app.answers.push(firstAnswer, "/done", "");

    expect(await review()).toBe(0);

    expect(app.printed).toEqual([
      ...header,
      `\n${opening}`,
      "\nWhy would a printer want that order?",
      "\nGrading...",
      "\nGrade: Good",
      "You explained the order and the cost of both ends.",
      "",
      `  recalled  ${queueIdeas[0]}`,
      `  recalled  ${queueIdeas[1]}`,
      `  prompted  ${queueIdeas[2]}`,
      "",
      "Next review of Queues: 2026-12-07, in 3 days.",
    ]);
    expect(app.questions).toEqual(["> ", "> ", acceptGood]);
    expect(grades()).toEqual([
      { rating: 3, given_by: "grader" },
      { rating: 3, given_by: "you" },
    ]);
  });

  test("your own grade is stored beside the grader's, and the next due date follows yours", async () => {
    scriptOneExchange();
    app.answers.push(firstAnswer, "/done", "7", "1");

    expect(await review()).toBe(0);

    expect(app.questions.slice(-2)).toEqual([acceptGood, acceptGood]);
    expect(app.printed).toContain("Type 1 for Again, 2 for Hard, 3 for Good or 4 for Easy, or press Enter to accept.");
    expect(app.printed.at(-1)).toBe("Next review of Queues: 2026-12-05, tomorrow.");
    expect(grades()).toEqual([
      { rating: 3, given_by: "grader" },
      { rating: 1, given_by: "you" },
    ]);
  });

  test("with grade-override off it keeps the grader's grade without asking", async () => {
    writeSetting(app.db, "grade-override", "off");
    scriptOneExchange();
    app.answers.push(firstAnswer, "/done");

    expect(await review()).toBe(0);

    expect(app.questions).toEqual(["> ", "> "]);
    expect(grades()).toEqual([{ rating: 3, given_by: "grader" }]);
    expect(app.printed.at(-1)).toBe("Next review of Queues: 2026-12-07, in 3 days.");
  });

  test("/quit stops without a grade and leaves the concept due", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening));
    app.answers.push("/quit");

    expect(await review()).toBe(0);

    expect(app.printed.at(-1)).toBe("\nStopped without a grade, so Queues stays due.");
    expect(grades()).toEqual([]);
  });

  test("Claude Code failing mid-session passes on what it said, that the concept stays due, and where the answers are saved", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), usageLimitReached());
    app.answers.push(firstAnswer);

    expect(await review()).toBe(1);

    expect(app.warned).toEqual([
      `recall: Claude Code stopped with this error: ${usageLimitMessage}`,
      "The review stopped before it was graded, so Queues stays due. What you said is saved with attempt 1.",
    ]);
    expect(grades()).toEqual([]);
  });

  test("Claude Code failing while grading says so after Grading..., and adds no grade", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Why would a printer want that order?"), usageLimitReached());
    app.answers.push(firstAnswer, "/done");

    expect(await review()).toBe(1);

    expect(app.printed.at(-1)).toBe("\nGrading...");
    expect(app.warned[0]).toBe(`recall: Claude Code stopped with this error: ${usageLimitMessage}`);
    expect(grades()).toEqual([]);
  });

  test("a concept graded today is not offered again: the next review takes the next concept, then nothing is due", async () => {
    scriptOneExchange();
    app.answers.push(firstAnswer, "/done", "");
    await review();
    app.claudeReplies.push(
      ideasFound(["A stack hands back the item added most recently.", "Both ends of a stack are the same end.", "Undo uses a stack."]),
      tutorSays("What do you remember about stacks?"),
      graderFinds(["recalled", "recalled", "recalled"], "All of it."),
    );
    app.answers.push("/done", "");
    app.printed.length = 0;

    await review();
    expect(app.printed[0]).toBe("Stacks (Data Structures, p. 14)");

    const requestsSoFar = app.sentToClaude.length;
    app.printed.length = 0;
    expect(await review()).toBe(0);
    expect(app.printed).toEqual(["Nothing is due. The next concept comes due on 2026-12-07, in 3 days."]);
    expect(app.sentToClaude).toHaveLength(requestsSoFar);
  });

  test("after a graded review that completes a pattern, suggests splitting the concept, with the command", async () => {
    const queues = idOf(app, "Queues");
    saveIdeas(app.db, queues, queueIdeas);
    insertReview(app.db, { node: queues, endedAt: new Date("2026-11-20T09:00:00"), rating: 1, ideas: ["recalled", "recalled", "missed"] });
    insertReview(app.db, { node: queues, endedAt: new Date("2026-11-21T09:00:00"), rating: 1, ideas: ["recalled", "recalled", "prompted"] });
    app.claudeReplies.push(tutorSays(opening), graderFinds(["recalled", "recalled", "missed"], "You missed who a queue suits."));
    app.answers.push("/done", "");

    expect(await review()).toBe(0);

    expect(app.printed.at(-2)).toMatch(/^Next review of Queues: /);
    expect(app.printed.at(-1)).toBe(
      `Split Queues (${queues})? On each of your last 3 reviews you recalled its first 2 ideas and needed help with the other 1. ` +
        `recall cannot tell where in the text they divide, so this cuts it at its middle line: recall tree split ${queues} 3`,
    );
  });

  test("keeps quiet about suggestions for other concepts", async () => {
    const stacks = idOf(app, "Stacks");
    for (const day of [1, 2, 3]) {
      insertReview(app.db, { node: stacks, endedAt: new Date(2026, 11, day, 9), rating: 4, ideas: ["recalled", "missed"] });
    }
    scriptOneExchange();
    app.answers.push(firstAnswer, "/done", "");

    expect(await review()).toBe(0);

    expect(app.printed[0]).toBe("Queues (Data Structures, pp. 12–13)");
    expect(app.printed.at(-1)).toMatch(/^Next review of Queues: /);
    await runCli(["suggest"], app, commands);
    expect(app.printed.at(-1)).toMatch(/^Split Stacks /);
  });

  test("says how to add a book when there are none", async () => {
    const empty = testApp();

    expect(await runCli(["review"], empty, commands)).toBe(0);

    expect(empty.printed).toEqual(['No books yet. Add one with "recall ingest <file.pdf>".']);
  });

  test("with claude not installed it says to install Claude Code and log in, and the concept stays due", async () => {
    app.claudeReplies.push(claudeCodeMissing);

    expect(await review()).toBe(1);

    expect(app.warned[0]).toBe("recall: Claude Code is not installed, so recall cannot reach Claude. Install Claude Code, then run claude once to log in.");
    expect(app.warned[1]).toMatch(/^The review stopped before it was graded, so Queues stays due\./);
    expect(grades()).toEqual([]);
  });

  test("tunes the schedule after the review that brings the count to 100, and says so", async () => {
    const shelf = insertSource(app.db, new Date("2026-10-01T09:00:00"));
    for (let position = 0; position < 50; position++) {
      const studied = insertNode(app.db, { source: shelf, position, kind: "concept" });
      insertReview(app.db, { node: studied, endedAt: new Date("2026-11-01T09:00:00"), rating: 3 });
      insertReview(app.db, { node: studied, endedAt: new Date("2026-11-04T09:00:00"), rating: ((position % 4) + 1) as 1 | 2 | 3 | 4 });
    }
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays("What do you remember?"), graderFinds(["recalled", "recalled", "recalled"], "All of it."));
    app.answers.push("/done", "");

    expect(await review()).toBe(0);

    expect(app.printed.at(-1)).toBe("The schedule was tuned to your 101 reviews.");
    expect(readWeights(app.db)).toMatchObject({ kind: "tuned", reviewCount: 101 });
  });
});
