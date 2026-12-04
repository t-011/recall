import { z } from "zod";
import { type AssistantContent, assistantContent } from "./conversation.js";
import { ClaudeFailure } from "./failure.js";

export interface ParsedReply {
  stopReason: string | null;
  content: AssistantContent;
  text: string;
  toolsCalled: string[];
}

export class UnusableReply extends ClaudeFailure {
  constructor(readonly stopReason: string | null) {
    super(
      stopReason === "refusal"
        ? "Claude declined this request, and so did its fallback model"
        : `Claude stopped before it finished replying (${stopReason ?? "no reason given"})`,
    );
  }
}

export class MisshapenAnswer extends ClaudeFailure {
  constructor(problem: z.ZodError) {
    super(`Claude's answer did not have the shape recall asked for.\n${z.prettifyError(problem)}`);
  }
}

const reply = z.object({
  stop_reason: z.string().nullable(),
  content: assistantContent,
});

const textBlock = z.object({ type: z.literal("text"), text: z.string() });
const toolUseBlock = z.object({ type: z.literal("tool_use"), name: z.string() });

export function parseReply(raw: unknown): ParsedReply {
  const parsed = reply.parse(raw);
  return {
    stopReason: parsed.stop_reason,
    content: parsed.content,
    text: parsed.content.flatMap((block) => textBlock.safeParse(block).data?.text ?? []).join("\n\n"),
    toolsCalled: parsed.content.flatMap((block) => toolUseBlock.safeParse(block).data?.name ?? []),
  };
}
