import { beforeEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { CapReached } from "../../src/claude/claude.js";
import type { MessageRequest } from "../../src/claude/request.js";
import { readConceptHistories } from "../../src/db/history.js";
import { writeSetting } from "../../src/db/settings.js";
import type { Concept } from "../../src/library/concept.js";
import { runAttempt } from "../../src/reviews/runner.js";
import { socraticTutor, studentTurnLimit } from "../../src/reviews/socratic/kind.js";
import { testApp, type TestApp } from "../support/app.js";
import { claudeDeclines, graderFinds, ideasFound, textSentIn, tutorSays } from "../support/claude.js";
import { queueIdeas, saveDataStructures } from "../support/library.js";

const opening = "What do you remember about queues?";
const firstAnswer = "The first item in is the first one out, and both ends are cheap to use.";

let app: TestApp;
let queues: Concept;

beforeEach(() => {
  app = testApp();
  ({ queues } = saveDataStructures(app.db, new Date("2026-12-01T09:00:00")));
});

function review() {
  return runAttempt({ db: app.db, claude: app.claude(), terminal: app.terminal, now: app.now, kind: socraticTutor, concept: queues });
}

const attemptRow = z.object({
  id: z.number(),
  node_id: z.number(),
  kind: z.string(),
  outcome: z.string().nullable(),
  record: z
    .string()
    .nullable()
    .transform((text): unknown => (text === null ? null : JSON.parse(text))),
});

function attempts() {
  return z.array(attemptRow).parse(app.db.prepare("select id, node_id, kind, outcome, record from attempt order by id").all());
}

function grades() {
  return app.db.prepare("select attempt_id, rating, given_by, grader, feedback, idea_scores from grade order by id").all();
}

function spendPurposes() {
  return app.db.prepare("select purpose from api_call order by id").pluck().all();
}

function tutorRequests(): MessageRequest[] {
  return app.sentToClaude.filter((request) => request.tools !== undefined);
}

function systemText(request: MessageRequest | undefined): string {
  return z.array(z.object({ text: z.string() })).parse(request?.system)[0]?.text ?? "";
}

function transcript(...lines: [speaker: "tutor" | "student", text: string][]) {
  return { transcript: lines.map(([speaker, text]) => ({ speaker, text })) };
}

describe("a graded session", () => {
  test("finds the key ideas, tutors, grades by the rubric, stores both grades and gives the next due date", async () => {
    app.claudeReplies.push(
      ideasFound(queueIdeas),
      tutorSays(opening),
      tutorSays("Why would a printer want that order?"),
      tutorSays("Who else needs that order?"),
      graderFinds(["recalled", "recalled", "prompted"], "You explained the order and the cost of both ends."),
    );
    app.answers.push(firstAnswer, "So the jobs come out in the order they were sent.", "/done", "");

    const result = await review();

    expect(result).toMatchObject({ outcome: "graded", rating: 3, dueOn: "2026-12-07", tunedOnReviews: null });
    const [attempt] = attempts();
    expect(attempt).toEqual({
      id: result.attemptId,
      node_id: queues.id,
      kind: "socratic",
      outcome: "finished",
      record: transcript(
        ["tutor", opening],
        ["student", firstAnswer],
        ["tutor", "Why would a printer want that order?"],
        ["student", "So the jobs come out in the order they were sent."],
        ["tutor", "Who else needs that order?"],
      ),
    });
    const ideaScores = JSON.stringify(
      queueIdeas.map((text, index) => ({ id: index + 1, text, score: index < 2 ? "recalled" : "prompted" })),
    );
    expect(grades()).toEqual([
      {
        attempt_id: result.attemptId,
        rating: 3,
        given_by: "grader",
        grader: "socratic-rubric-1",
        feedback: "You explained the order and the cost of both ends.",
        idea_scores: ideaScores,
      },
      { attempt_id: result.attemptId, rating: 3, given_by: "you", grader: null, feedback: null, idea_scores: null },
    ]);
    expect(spendPurposes()).toEqual(["ideas", "tutor", "tutor", "tutor", "grader"]);
    expect(app.db.prepare("select distinct attempt_id from api_call").pluck().all()).toEqual([result.attemptId]);
  });

  test("ends when the tutor calls its end tool, without asking for another answer", async () => {
    app.claudeReplies.push(
      ideasFound(queueIdeas),
      tutorSays(opening),
      tutorSays("That covers it. Your grade comes next.", { endsSession: true }),
      graderFinds(["recalled", "recalled", "recalled"], "All three ideas, unprompted."),
    );
    app.answers.push(firstAnswer, "");

    const result = await review();

    expect(result).toMatchObject({ outcome: "graded", rating: 4 });
    expect(app.questions.filter((question) => question === "> ")).toHaveLength(1);
    expect(app.printed).toContain("\nThat covers it. Your grade comes next.");
  });

  test("never sends a blank answer to the tutor", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Go on."), graderFinds(["missed", "missed", "missed"], "Nothing yet."));
    app.answers.push("", "   ", firstAnswer, "/done", "");

    await review();

    expect(tutorRequests().map((request) => request.messages.at(-1)?.content)).toEqual([expect.any(String), firstAnswer]);
  });

  test(`ends after answer ${studentTurnLimit} without sending it to the tutor, and the grader still sees it`, async () => {
    const answers = Array.from({ length: studentTurnLimit }, (_, index) => `answer ${index + 1}`);
    app.claudeReplies.push(
      ideasFound(queueIdeas),
      tutorSays(opening),
      ...answers.slice(1).map((_, index) => tutorSays(`question ${index + 2}`)),
      graderFinds(["prompted", "prompted", "prompted"], "Every idea needed a push."),
    );
    app.answers.push(...answers, "");

    const result = await review();

    expect(result).toMatchObject({ outcome: "graded", rating: 2 });
    expect(tutorRequests()).toHaveLength(studentTurnLimit);
    expect(app.questions.filter((question) => question === "> ")).toHaveLength(studentTurnLimit);
    expect(textSentIn(app.sentToClaude.at(-1))).toContain(`Student: answer ${studentTurnLimit}`);
    expect(attempts()[0]?.record).toMatchObject({ transcript: expect.arrayContaining([{ speaker: "student", text: `answer ${studentTurnLimit}` }]) });
  });
});

describe("the grader", () => {
  test("sees the concept, its ideas and the transcript as plain text, but never the tutor's prompt or thinking", async () => {
    app.claudeReplies.push(
      ideasFound(queueIdeas),
      tutorSays(opening, { thinking: "the student skipped the cost of the ends" }),
      tutorSays("What does adding at the back cost?", { thinking: "probe the second idea next" }),
      tutorSays("Who would want that order?"),
      graderFinds(["recalled", "prompted", "missed"], "You had the order."),
    );
    app.answers.push(firstAnswer, "Constant time.", "/done", "");

    await review();

    const graderRequest = app.sentToClaude.at(-1);
    const sentToGrader = textSentIn(graderRequest);
    const tutorSystem = systemText(tutorRequests()[0]);
    expect(graderRequest?.tools).toBeUndefined();
    expect(systemText(graderRequest)).not.toBe(tutorSystem);
    for (const instruction of tutorSystem.split("\n").filter((line) => line.startsWith("- "))) expect(sentToGrader).not.toContain(instruction);
    expect(sentToGrader).not.toContain("the student skipped the cost of the ends");
    expect(sentToGrader).not.toContain("probe the second idea next");
    const prompt = String(graderRequest?.messages[0]?.content);
    for (const idea of queueIdeas) expect(prompt).toContain(idea);
    expect(prompt).toContain("[page 13]\nAdding at the back and removing from the front both take constant time.");
    expect(prompt).toContain(`Tutor: ${opening}\n\nStudent: ${firstAnswer}\n\nTutor: What does adding at the back cost?\n\nStudent: Constant time.\n\nTutor: Who would want that order?`);
  });
});

describe("key ideas", () => {
  test("are found on a concept's first review, stored, and reused by the next review", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Go on."), graderFinds(["recalled", "recalled", "recalled"], "All three."));
    app.answers.push(firstAnswer, "/done", "");
    await review();
    app.setNow(new Date("2026-12-11T09:00:00"));
    app.claudeReplies.push(tutorSays(opening), tutorSays("Go on."), graderFinds(["recalled", "recalled", "recalled"], "All three again."));
    app.answers.push(firstAnswer, "/done", "");

    const second = await review();

    expect(second).toMatchObject({ outcome: "graded" });
    expect(spendPurposes()).toEqual(["ideas", "tutor", "tutor", "grader", "tutor", "tutor", "grader"]);
    expect(app.db.prepare("select text from idea order by position").pluck().all()).toEqual(queueIdeas);
    const secondTutorPrompt = systemText(tutorRequests().at(-1));
    for (const idea of queueIdeas) expect(secondTutorPrompt).toContain(idea);
  });

  test("keep the first six when Claude finds more", async () => {
    const seven = ["One.", "Two.", "Three.", "Four.", "Five.", "Six.", "Seven."];
    app.claudeReplies.push(ideasFound(seven), tutorSays(opening));

    await review();

    expect(app.db.prepare("select text from idea order by position").pluck().all()).toEqual(seven.slice(0, 6));
  });
});

describe("a session that ends without a grade", () => {
  test("/quit stores the attempt as quit with what was said, and the concept stays due", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Why that order?"));
    app.answers.push(firstAnswer, "/quit");

    const result = await review();

    expect(result).toEqual({ outcome: "quit", attemptId: expect.any(Number) });
    expect(attempts()[0]).toMatchObject({
      outcome: "quit",
      record: transcript(["tutor", opening], ["student", firstAnswer], ["tutor", "Why that order?"]),
    });
    expect(grades()).toEqual([]);
    expect(spendPurposes()).toEqual(["ideas", "tutor", "tutor"]);
    expect(readConceptHistories(app.db).find((concept) => concept.id === queues.id)?.reviews).toEqual([]);
  });

  test("closing the input quits the same way", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening));

    const result = await review();

    expect(result.outcome).toBe("quit");
    expect(attempts()[0]).toMatchObject({ outcome: "quit", record: transcript(["tutor", opening]) });
  });

  test("the daily cap reached mid-session stores the attempt as capped with the answer it could not send", async () => {
    writeSetting(app.db, "daily-cap", "0.03");
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Why that order?"), tutorSays("Never sent."));
    app.answers.push(firstAnswer, "Fairness.", "/done");

    const result = await review();

    expect(result).toMatchObject({ outcome: "capped", cap: expect.any(CapReached) });
    expect(result.outcome === "capped" && result.cap).toMatchObject({ spentMicrousd: 30_000, capMicrousd: 30_000 });
    expect(attempts()[0]).toMatchObject({
      outcome: "capped",
      record: transcript(["tutor", opening], ["student", firstAnswer], ["tutor", "Why that order?"], ["student", "Fairness."]),
    });
    expect(grades()).toEqual([]);
    expect(readConceptHistories(app.db).find((concept) => concept.id === queues.id)?.reviews).toEqual([]);
  });

  test("the daily cap reached when grading stores the finished conversation as capped, with no grade", async () => {
    writeSetting(app.db, "daily-cap", "0.03");
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Why that order?"), graderFinds(["recalled", "recalled", "recalled"], "Never sent."));
    app.answers.push(firstAnswer, "/done");

    const result = await review();

    expect(result.outcome).toBe("capped");
    expect(attempts()[0]).toMatchObject({
      outcome: "capped",
      record: transcript(["tutor", opening], ["student", firstAnswer], ["tutor", "Why that order?"]),
    });
    expect(grades()).toEqual([]);
    expect(spendPurposes()).toEqual(["ideas", "tutor", "tutor"]);
  });

  test("Claude declining mid-session stores the attempt as failed with what was said, and the concept stays due", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), claudeDeclines());
    app.answers.push(firstAnswer);

    const result = await review();

    expect(result).toMatchObject({ outcome: "failed", failure: { message: "Claude declined this request, and so did its fallback model" } });
    expect(attempts()[0]).toMatchObject({ outcome: "failed", record: transcript(["tutor", opening], ["student", firstAnswer]) });
    expect(grades()).toEqual([]);
    expect(readConceptHistories(app.db).find((concept) => concept.id === queues.id)?.reviews).toEqual([]);
  });

  test("a grader answer that leaves an idea unscored stores the finished conversation as failed, with no grade", async () => {
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays(opening), tutorSays("Why that order?"), graderFinds(["recalled", "recalled"], "One idea short."));
    app.answers.push(firstAnswer, "/done");

    const result = await review();

    expect(result.outcome).toBe("failed");
    expect(result.outcome === "failed" && result.failure.message).toContain("Claude's answer did not have the shape recall asked for.");
    expect(attempts()[0]).toMatchObject({
      outcome: "failed",
      record: transcript(["tutor", opening], ["student", firstAnswer], ["tutor", "Why that order?"]),
    });
    expect(grades()).toEqual([]);
  });

  test("the daily cap reached before the tutor's first question stores a capped attempt with no record", async () => {
    writeSetting(app.db, "daily-cap", "0.01");
    app.claudeReplies.push(ideasFound(queueIdeas), tutorSays("Never sent."));

    const result = await review();

    expect(result.outcome).toBe("capped");
    expect(attempts()[0]).toMatchObject({ outcome: "capped", record: null });
  });
});
