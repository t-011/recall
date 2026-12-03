import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

export const assistantContent = z.array(z.unknown()).readonly().brand("AssistantContent");
export type AssistantContent = z.infer<typeof assistantContent>;

export interface EndTool {
  name: string;
  description: string;
}

export type Turn = { from: "user"; text: string } | { from: "claude"; text: string; content: AssistantContent };

export interface Conversation {
  readonly system: string;
  readonly endTool: EndTool | null;
  readonly turns: readonly Turn[];
}

const toolUseBlock = z.object({ type: z.literal("tool_use"), id: z.string() });

export function startConversation(setup: { system: string; endTool?: EndTool }): Conversation {
  return { system: setup.system, endTool: setup.endTool ?? null, turns: [] };
}

export function withTurn(conversation: Conversation, turn: Turn): Conversation {
  return { ...conversation, turns: [...conversation.turns, turn] };
}

export function messagesOf(conversation: Conversation): Anthropic.Beta.BetaMessageParam[] {
  return conversation.turns.map((turn, index): Anthropic.Beta.BetaMessageParam => {
    if (turn.from === "claude") return { role: "assistant", content: turn.content as unknown as Anthropic.Beta.BetaContentBlockParam[] };
    const previous = conversation.turns[index - 1];
    const unansweredToolCalls = previous?.from === "claude" ? previous.content.flatMap((block) => toolUseBlock.safeParse(block).data ?? []) : [];
    if (unansweredToolCalls.length === 0) return { role: "user", content: turn.text };
    return {
      role: "user",
      content: [
        ...unansweredToolCalls.map((call) => ({ type: "tool_result" as const, tool_use_id: call.id, content: "The session goes on." })),
        { type: "text", text: turn.text },
      ],
    };
  });
}
