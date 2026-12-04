import type { z } from "zod";
import { type Conversation, withTurn } from "./conversation.js";
import { MisshapenAnswer, type ParsedReply, parseReply, UnusableReply } from "./reply.js";
import { answerRequest, conversationRequest, type MessageRequest, type Question } from "./request.js";
import type { Transport } from "./transport.js";

export interface Reply {
  text: string;
  endedSession: boolean;
  conversation: Conversation;
}

export interface Claude {
  converse(conversation: Conversation, message: string): Promise<Reply>;
  answer<Schema extends z.ZodType>(question: Question<Schema>): Promise<z.output<Schema>>;
}

export function openClaude(transport: Transport): Claude {
  async function send(request: MessageRequest): Promise<ParsedReply> {
    const reply = parseReply(await transport.send(request));
    if (reply.stopReason !== "end_turn" && reply.stopReason !== "tool_use") throw new UnusableReply(reply.stopReason);
    return reply;
  }

  return {
    async converse(conversation, message) {
      const asked = withTurn(conversation, { from: "user", text: message });
      const reply = await send(conversationRequest(asked));
      return {
        text: reply.text,
        endedSession: conversation.endTool !== null && reply.toolsCalled.includes(conversation.endTool.name),
        conversation: withTurn(asked, { from: "claude", text: reply.text, content: reply.content }),
      };
    },
    async answer(question) {
      const reply = await send(answerRequest(question));
      const answered = question.schema.safeParse(JSON.parse(reply.text));
      if (!answered.success) throw new MisshapenAnswer(answered.error);
      return answered.data;
    },
  };
}
