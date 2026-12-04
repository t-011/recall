import { beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { type Claude, openClaude } from "../../src/claude/claude.js";
import { startConversation } from "../../src/claude/conversation.js";
import { UnusableReply } from "../../src/claude/reply.js";
import type { MessageRequest } from "../../src/claude/request.js";
import { rating } from "../../src/grading/rating.js";

const tutorSystem = "You are a Socratic tutor. Ask one question at a time.";
const endSession = { name: "end_session", description: "End the session once the student has shown they understand." };
const thinking = { type: "thinking", thinking: "", signature: "signature-from-the-api" };

let sent: MessageRequest[];
let replies: unknown[];
let claude: Claude;

beforeEach(() => {
  sent = [];
  replies = [];
  claude = openClaude({
    send: async (request) => {
      sent.push(request);
      return replies.shift();
    },
  });
});

function message(content: unknown[], extra: Record<string, unknown> = {}) {
  return { id: "msg_1", type: "message", role: "assistant", stop_reason: "end_turn", content, ...extra };
}

function text(words: string) {
  return { type: "text", text: words };
}

test("a conversation turn returns Claude's words and the conversation with the turn appended", async () => {
  replies.push(message([thinking, text("What happens to the first item you add?")]));

  const reply = await claude.converse(startConversation({ system: tutorSystem }), "A queue is a list.");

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

  const first = await claude.converse(startConversation({ system: tutorSystem }), "A queue is a list.");
  await claude.converse(first.conversation, "It leaves first.");

  expect(sent[1]?.messages).toEqual([
    { role: "user", content: "A queue is a list." },
    { role: "assistant", content: firstAnswer },
    { role: "user", content: "It leaves first." },
  ]);
});

test("every request runs Claude Opus 5.5 at high effort with adaptive thinking, a cached system prompt and the default refusal fallback", async () => {
  replies.push(message([text("Go on.")]), message([text('{"rating": 3}')]));

  await claude.converse(startConversation({ system: tutorSystem }), "Hello.");
  await claude.answer({ system: "Grade the answer.", prompt: "The transcript.", schema: z.object({ rating }) });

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

  const first = await claude.converse(startConversation({ system: tutorSystem, endTool: endSession }), "Hello.");
  const last = await claude.converse(first.conversation, "First in, first out.");

  expect(first.endedSession).toBe(false);
  expect(last).toMatchObject({ text: "You have it.", endedSession: true });
  for (const request of sent) expect(request.tools).toEqual([expect.objectContaining({ name: "end_session", strict: true })]);
});

test("a conversation can go on after Claude calls the end tool, answering the call first", async () => {
  replies.push(message([{ type: "tool_use", id: "toolu_1", name: "end_session", input: {} }], { stop_reason: "tool_use" }), message([text("Fine.")]));

  const ended = await claude.converse(startConversation({ system: tutorSystem, endTool: endSession }), "Hello.");
  await claude.converse(ended.conversation, "Wait, one more question.");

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

  const answer = await claude.answer({ system: "Grade the answer.", prompt: "The transcript.", schema: verdict });

  expect(answer).toEqual({ rating: 3, feedback: "Clear on FIFO." });
  expect(sent[0]?.messages).toEqual([{ role: "user", content: "The transcript." }]);
  expect(sent[0]?.output_config?.format).toMatchObject({ type: "json_schema", schema: { type: "object", required: ["rating", "feedback"] } });
});

test("a refusal is an unusable reply", async () => {
  replies.push(message([], { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber", explanation: null } }));

  await expect(claude.converse(startConversation({ system: tutorSystem }), "How do buffer overflows work?")).rejects.toThrow(UnusableReply);
});
