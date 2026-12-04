import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { ClaudeFailure } from "./failure.js";
import type { MessageRequest } from "./request.js";

export interface Transport {
  send(request: MessageRequest): Promise<unknown>;
}

export class MissingApiKey extends Error {
  constructor() {
    super(
      "ANTHROPIC_API_KEY is not set, so recall cannot reach Claude. Create an API key in the Claude Console (platform.claude.com), then run: export ANTHROPIC_API_KEY=<your key>",
    );
  }
}

export class ClaudeUnavailable extends ClaudeFailure {}

const environment = z.object({ ANTHROPIC_API_KEY: z.string().trim().min(1) });

export function transportFromEnvironment(env: Readonly<Record<string, string | undefined>>): Transport {
  const parsed = environment.safeParse(env);
  if (!parsed.success) throw new MissingApiKey();
  const client = new Anthropic({ apiKey: parsed.data.ANTHROPIC_API_KEY });
  return {
    async send(request) {
      try {
        return await client.beta.messages.create(request);
      } catch (error) {
        throw explained(error);
      }
    },
  };
}

function explained(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError) {
    return new ClaudeUnavailable("Claude rejected ANTHROPIC_API_KEY. Check the key, then run: export ANTHROPIC_API_KEY=<your key>", { cause: error });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ClaudeUnavailable("Claude is limiting how often this key can send requests. Wait a minute, then try again.", { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ClaudeUnavailable("recall could not reach Claude. Check your internet connection, then try again.", { cause: error });
  }
  if (error instanceof Anthropic.APIError) return new ClaudeUnavailable(`Claude returned an error: ${error.message}`, { cause: error });
  return error;
}
