import { z } from "zod";
import { type AssistantContent, assistantContent } from "./conversation.js";
import { ClaudeFailure } from "./failure.js";
import type { TokenCounts } from "./prices.js";

export interface BilledModel {
  model: string;
  tokens: TokenCounts;
}

export interface ParsedReply {
  stopReason: string | null;
  content: AssistantContent;
  text: string;
  toolsCalled: string[];
  billed: BilledModel[];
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

const usage = z.object({
  input_tokens: z.number().int(),
  output_tokens: z.number().int(),
  cache_read_input_tokens: z.number().int().nullish(),
  cache_creation_input_tokens: z.number().int().nullish(),
});

const attemptUsage = usage.extend({ model: z.string().nullish() });
type AttemptUsage = z.infer<typeof attemptUsage>;

const reply = z.object({
  model: z.string(),
  stop_reason: z.string().nullable(),
  content: assistantContent,
  usage: usage.extend({ iterations: z.array(attemptUsage).nullish() }),
});

const textBlock = z.object({ type: z.literal("text"), text: z.string() });
const toolUseBlock = z.object({ type: z.literal("tool_use"), name: z.string() });

export function parseReply(raw: unknown, requestedModel: string): ParsedReply {
  const parsed = reply.parse(raw);
  return {
    stopReason: parsed.stop_reason,
    content: parsed.content,
    text: parsed.content.flatMap((block) => textBlock.safeParse(block).data?.text ?? []).join("\n\n"),
    toolsCalled: parsed.content.flatMap((block) => toolUseBlock.safeParse(block).data?.name ?? []),
    billed: billedModels(parsed.usage.iterations ?? [{ ...parsed.usage, model: parsed.model }], requestedModel),
  };
}

function billedModels(attempts: readonly AttemptUsage[], requestedModel: string): BilledModel[] {
  const byModel = new Map<string, TokenCounts>();
  for (const attempt of attempts) {
    const model = attempt.model ?? requestedModel;
    const counted = byModel.get(model) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    byModel.set(model, {
      input: counted.input + attempt.input_tokens,
      output: counted.output + attempt.output_tokens,
      cacheRead: counted.cacheRead + (attempt.cache_read_input_tokens ?? 0),
      cacheWrite: counted.cacheWrite + (attempt.cache_creation_input_tokens ?? 0),
    });
  }
  return [...byModel].flatMap(([model, tokens]) => (Object.values(tokens).some((count) => count > 0) ? [{ model, tokens }] : []));
}
