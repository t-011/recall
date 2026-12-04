import type { z } from "zod";
import type { Db } from "../db/open.js";
import { recordApiCalls, todaysSpend } from "../db/spend.js";
import type { AttemptId } from "../reviews/attempt.js";
import { type Conversation, withTurn } from "./conversation.js";
import { costMicrousd } from "./prices.js";
import { MisshapenAnswer, type ParsedReply, parseReply, UnusableReply } from "./reply.js";
import { answerRequest, conversationRequest, type MessageRequest, type Question } from "./request.js";
import type { Transport } from "./transport.js";

export type Purpose = "tutor" | "grader" | "ideas";

export interface CallFor {
  purpose: Purpose;
  attemptId?: AttemptId;
}

export interface Reply {
  text: string;
  endedSession: boolean;
  conversation: Conversation;
}

export interface Claude {
  converse(conversation: Conversation, message: string, callFor: CallFor): Promise<Reply>;
  answer<Schema extends z.ZodType>(question: Question<Schema>, callFor: CallFor): Promise<z.output<Schema>>;
}

export class CapReached extends Error {
  constructor(
    readonly spentMicrousd: number,
    readonly capMicrousd: number,
  ) {
    super(
      `recall has spent ${dollars(spentMicrousd)} on Claude today, which reaches the daily cap of ${dollars(capMicrousd)}. Try again tomorrow, or raise the cap with: recall config daily-cap <dollars>`,
    );
  }
}

export function openClaude(db: Db, transport: Transport, now: () => Date): Claude {
  async function send(request: MessageRequest, callFor: CallFor): Promise<ParsedReply> {
    const { spentMicrousd, capMicrousd } = todaysSpend(db, now());
    if (spentMicrousd >= capMicrousd) throw new CapReached(spentMicrousd, capMicrousd);
    const reply = parseReply(await transport.send(request), request.model);
    recordApiCalls(
      db,
      reply.billed.map(({ model, tokens }) => ({
        at: now(),
        purpose: callFor.purpose,
        attemptId: callFor.attemptId ?? null,
        model,
        tokens,
        costMicrousd: costMicrousd(model, tokens),
      })),
    );
    if (reply.stopReason !== "end_turn" && reply.stopReason !== "tool_use") throw new UnusableReply(reply.stopReason);
    return reply;
  }

  return {
    async converse(conversation, message, callFor) {
      const asked = withTurn(conversation, { from: "user", text: message });
      const reply = await send(conversationRequest(asked), callFor);
      return {
        text: reply.text,
        endedSession: conversation.endTool !== null && reply.toolsCalled.includes(conversation.endTool.name),
        conversation: withTurn(asked, { from: "claude", text: reply.text, content: reply.content }),
      };
    },
    async answer(question, callFor) {
      const reply = await send(answerRequest(question), callFor);
      const answered = question.schema.safeParse(JSON.parse(reply.text));
      if (!answered.success) throw new MisshapenAnswer(answered.error);
      return answered.data;
    },
  };
}

function dollars(microusd: number): string {
  return `$${(microusd / 1_000_000).toFixed(2)}`;
}
