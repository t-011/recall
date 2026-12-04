import type { MessageRequest } from "../../src/claude/request.js";
import type { Transport } from "../../src/claude/transport.js";
import type { IdeaScore } from "../../src/grading/grader.js";

export interface ScriptedClaude {
  transport: Transport;
  sent: MessageRequest[];
  replies: unknown[];
}

export const dollarsPerReply = 0.01;

export function scriptedClaude(): ScriptedClaude {
  const sent: MessageRequest[] = [];
  const replies: unknown[] = [];
  const transport: Transport = {
    send: async (request) => {
      sent.push(request);
      if (replies.length === 0) throw new Error("the test gave Claude no reply for this request");
      return replies.shift();
    },
  };
  return { transport, sent, replies };
}

function message(content: unknown[], stopReason: "end_turn" | "tool_use" | "refusal" = "end_turn") {
  return {
    id: "msg_scripted",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    stop_reason: stopReason,
    content,
    usage: { input_tokens: 2500, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  };
}

export function tutorSays(text: string, { endsSession = false, thinking = "" } = {}) {
  const words = text === "" ? [] : [{ type: "text", text }];
  const thought = [{ type: "thinking", thinking, signature: "signature-from-the-api" }];
  if (!endsSession) return message([...thought, ...words]);
  return message([...thought, ...words, { type: "tool_use", id: "toolu_end", name: "end_session", input: {} }], "tool_use");
}

export function claudeDeclines() {
  return message([], "refusal");
}

export function ideasFound(ideas: string[]) {
  return message([{ type: "text", text: JSON.stringify({ ideas }) }]);
}

export function graderFinds(scores: IdeaScore[], feedback: string) {
  const ideas = Object.fromEntries(scores.map((score, index) => [`idea_${index + 1}`, score]));
  return message([{ type: "text", text: JSON.stringify({ ideas, feedback }) }]);
}

export function textSentIn(request: MessageRequest | undefined): string {
  return JSON.stringify(request ?? null);
}
