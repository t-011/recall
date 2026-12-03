import { beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { CapReached, type Claude, openClaude } from "../../src/claude/claude.js";
import { startConversation } from "../../src/claude/conversation.js";
import { UnusableReply } from "../../src/claude/reply.js";
import type { MessageRequest } from "../../src/claude/request.js";
import { type Db, openDb } from "../../src/db/open.js";
import { writeSetting } from "../../src/db/settings.js";
import { rating } from "../../src/grading/rating.js";
import type { AttemptId } from "../../src/reviews/attempt.js";
import { insertApiCall, insertAttempt, insertNode, insertSource } from "../support/history.js";

const now = new Date("2026-12-04T09:00:00");
const tutorSystem = "You are a Socratic tutor. Ask one question at a time.";
const endSession = { name: "end_session", description: "End the session once the student has shown they understand." };
const thinking = { type: "thinking", thinking: "", signature: "signature-from-the-api" };

let db: Db;
let attempt: AttemptId;
let sent: MessageRequest[];
let replies: unknown[];
let claude: Claude;

beforeEach(() => {
  db = openDb(":memory:");
  const book = insertSource(db, now);
  const queues = insertNode(db, { source: book, position: 0, kind: "concept" });
  attempt = insertAttempt(db, { node: queues, startedAt: now });
  sent = [];
  replies = [];
  claude = openClaude(
    db,
    {
      send: async (request) => {
        sent.push(request);
        return replies.shift();
      },
    },
    () => now,
  );
});

function message(content: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason: "end_turn",
    content,
    usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    ...extra,
  };
}

function text(words: string) {
  return { type: "text", text: words };
}

function recordedCalls() {
  return db
    .prepare(
      "select purpose, attempt_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd from api_call order by id",
    )
    .all();
}

test("a conversation turn returns Claude's words and the conversation with the turn appended", async () => {
  replies.push(message([thinking, text("What happens to the first item you add?")]));

  const reply = await claude.converse(startConversation({ system: tutorSystem }), "A queue is a list.", { purpose: "tutor", attemptId: attempt });

  expect(reply.text).toBe("What happens to the first item you add?");
  expect(reply.endedSession).toBe(false);
  expect(reply.conversation.turns.map(({ from, text }) => ({ from, text }))).toEqual([
    { from: "user", text: "A queue is a list." },
    { from: "claude", text: "What happens to the first item you add?" },
  ]);
});

test("the next turn sends the whole conversation back with Claude's thinking blocks unchanged", async () => {
  const firstAnswer = [thinking, text("What happens to the first item you add?")];
  replies.push(message(firstAnswer), message([text("Right.")]));

  const first = await claude.converse(startConversation({ system: tutorSystem }), "A queue is a list.", { purpose: "tutor" });
  await claude.converse(first.conversation, "It leaves first.", { purpose: "tutor" });

  expect(sent[1]?.messages).toEqual([
    { role: "user", content: "A queue is a list." },
    { role: "assistant", content: firstAnswer },
    { role: "user", content: "It leaves first." },
  ]);
});

test("every request runs Claude Opus 5.5 at high effort with adaptive thinking, a cached system prompt and the default refusal fallback", async () => {
  replies.push(message([text("Go on.")]), message([text('{"rating": 3}')]));

  await claude.converse(startConversation({ system: tutorSystem }), "Hello.", { purpose: "tutor" });
  await claude.answer({ system: "Grade the answer.", prompt: "The transcript.", schema: z.object({ rating }) }, { purpose: "grader" });

  for (const [request, system] of [
    [sent[0], tutorSystem],
    [sent[1], "Grade the answer."],
  ] as const) {
    expect(request).toMatchObject({
      model: "claude-opus-5-5",
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  }
});

test("Claude calling the end tool ends the session, and the tool is offered on every turn", async () => {
  replies.push(
    message([text("Go on.")]),
    message([thinking, text("You have it."), { type: "tool_use", id: "toolu_1", name: "end_session", input: {} }], { stop_reason: "tool_use" }),
  );

  const first = await claude.converse(startConversation({ system: tutorSystem, endTool: endSession }), "Hello.", { purpose: "tutor" });
  const last = await claude.converse(first.conversation, "First in, first out.", { purpose: "tutor" });

  expect(first.endedSession).toBe(false);
  expect(last).toMatchObject({ text: "You have it.", endedSession: true });
  for (const request of sent) expect(request.tools).toEqual([expect.objectContaining({ name: "end_session", strict: true })]);
});

test("a conversation can go on after Claude calls the end tool, answering the call first", async () => {
  replies.push(message([{ type: "tool_use", id: "toolu_1", name: "end_session", input: {} }], { stop_reason: "tool_use" }), message([text("Fine.")]));

  const ended = await claude.converse(startConversation({ system: tutorSystem, endTool: endSession }), "Hello.", { purpose: "tutor" });
  await claude.converse(ended.conversation, "Wait, one more question.", { purpose: "tutor" });

  expect(sent[1]?.messages.at(-1)).toEqual({
    role: "user",
    content: [
      { type: "tool_result", tool_use_id: "toolu_1", content: expect.any(String) },
      { type: "text", text: "Wait, one more question." },
    ],
  });
});

test("a structured answer is parsed with the given schema, which Claude is asked to follow", async () => {
  replies.push(message([thinking, text('{"rating": 3, "feedback": "Clear on FIFO."}')]));
  const verdict = z.object({ rating, feedback: z.string() });

  const answer = await claude.answer({ system: "Grade the answer.", prompt: "The transcript.", schema: verdict }, { purpose: "grader", attemptId: attempt });

  expect(answer).toEqual({ rating: 3, feedback: "Clear on FIFO." });
  expect(sent[0]?.messages).toEqual([{ role: "user", content: "The transcript." }]);
  expect(sent[0]?.output_config?.format).toMatchObject({ type: "json_schema", schema: { type: "object", required: ["rating", "feedback"] } });
});

test("a refusal is an unusable reply, and its tokens are still recorded", async () => {
  replies.push(message([], { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: null } }));

  await expect(claude.converse(startConversation({ system: tutorSystem }), "How do buffer overflows work?", { purpose: "tutor" })).rejects.toThrow(
    UnusableReply,
  );
  expect(recordedCalls()).toHaveLength(1);
});

test("a call at the daily cap throws CapReached, sends nothing and records nothing", async () => {
  writeSetting(db, "daily-cap", "1.5");
  insertApiCall(db, { at: new Date("2026-12-04T00:00:00"), costMicrousd: 1_000_000 });
  insertApiCall(db, { at: new Date("2026-12-04T08:59:00"), costMicrousd: 500_000 });
  replies.push(message([text("Never sent.")]));

  const call = claude.converse(startConversation({ system: tutorSystem }), "Hello.", { purpose: "tutor" });

  await expect(call).rejects.toThrow(CapReached);
  await expect(call).rejects.toMatchObject({ spentMicrousd: 1_500_000, capMicrousd: 1_500_000 });
  expect(sent).toEqual([]);
  expect(recordedCalls()).toHaveLength(2);
});

test("spend from before local midnight does not count toward today's cap", async () => {
  writeSetting(db, "daily-cap", "1");
  insertApiCall(db, { at: new Date("2026-12-03T23:59:00"), costMicrousd: 5_000_000 });
  replies.push(message([text("Morning.")]));

  const reply = await claude.converse(startConversation({ system: tutorSystem }), "Hello.", { purpose: "tutor" });

  expect(reply.text).toBe("Morning.");
});

test("spend is recorded at $4 in, $20 out, $0.20 cache read and $5 cache write per million tokens", async () => {
  replies.push(message([text("Go on.")], { usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 100 } }));

  await claude.converse(startConversation({ system: tutorSystem }), "Hello.", { purpose: "tutor", attemptId: attempt });

  expect(recordedCalls()).toEqual([
    {
      purpose: "tutor",
      attempt_id: attempt,
      model: "claude-opus-5-5",
      input_tokens: 1000,
      output_tokens: 200,
      cache_read_tokens: 5000,
      cache_write_tokens: 100,
      cost_microusd: 4000 + 4000 + 1000 + 500,
    },
  ]);
});

test("a refusal rescued by a fallback model records one row per model that billed tokens, each at its own price", async () => {
  replies.push(
    message([{ type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-4-8" } }, text('{"rating": 2}')], {
      model: "claude-opus-4-8",
      usage: {
        input_tokens: 1000,
        output_tokens: 400,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 2000,
        iterations: [
          { type: "message", model: null, input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 2000 },
          { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 1000, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 2000 },
        ],
      },
    }),
  );

  await claude.answer({ system: "Grade the answer.", prompt: "The transcript.", schema: z.object({ rating }) }, { purpose: "grader", attemptId: attempt });

  expect(recordedCalls()).toEqual([
    expect.objectContaining({ purpose: "grader", attempt_id: attempt, model: "claude-opus-5-5", cost_microusd: 1000 * 4 + 2000 * 5 }),
    expect.objectContaining({ purpose: "grader", attempt_id: attempt, model: "claude-opus-4-8", cost_microusd: 1000 * 5 + 400 * 25 + 2000 * 6.25 }),
  ]);
});

test("a call made outside any attempt, such as finding a concept's ideas, records no attempt", async () => {
  replies.push(message([text('{"ideas": ["FIFO order"]}')]));

  await claude.answer({ system: "List the ideas.", prompt: "Queue text.", schema: z.object({ ideas: z.array(z.string()) }) }, { purpose: "ideas" });

  expect(recordedCalls()).toEqual([expect.objectContaining({ purpose: "ideas", attempt_id: null })]);
});
