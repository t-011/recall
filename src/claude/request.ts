import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { type Conversation, type EndTool, messagesOf } from "./conversation.js";

export type MessageRequest = Anthropic.Beta.MessageCreateParamsNonStreaming;

export interface Question<Schema extends z.ZodType> {
  system: string;
  prompt: string;
  schema: Schema;
}

const everyRequest = {
  model: "claude-opus-5-5",
  max_tokens: 16_000,
  thinking: { type: "adaptive" },
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
} satisfies Partial<MessageRequest>;

export function conversationRequest(conversation: Conversation): MessageRequest {
  return {
    ...everyRequest,
    output_config: { effort: "high" },
    cache_control: { type: "ephemeral" },
    system: cachedSystem(conversation.system),
    ...(conversation.endTool === null ? {} : { tools: [endToolDefinition(conversation.endTool)] }),
    messages: messagesOf(conversation),
  };
}

export function answerRequest(question: Question<z.ZodType>): MessageRequest {
  const { type, schema } = betaZodOutputFormat(question.schema);
  return {
    ...everyRequest,
    output_config: { effort: "high", format: { type, schema } },
    system: cachedSystem(question.system),
    messages: [{ role: "user", content: question.prompt }],
  };
}

function cachedSystem(text: string): Anthropic.Beta.BetaTextBlockParam[] {
  return [{ type: "text", text, cache_control: { type: "ephemeral" } }];
}

function endToolDefinition({ name, description }: EndTool): Anthropic.Beta.BetaTool {
  return { name, description, strict: true, input_schema: { type: "object", properties: {}, required: [], additionalProperties: false } };
}
