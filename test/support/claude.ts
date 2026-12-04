import { z } from "zod";
import type { ClaudeCodeExit, ClaudeCodeRun, RunClaudeCode } from "../../src/claude/claude.js";
import type { IdeaScore } from "../../src/grading/grader.js";

export interface ScriptedClaudeCode {
  run: RunClaudeCode;
  sent: ClaudeCodeRun[];
  replies: ClaudeCodeExit[];
}

export function scriptedClaudeCode(): ScriptedClaudeCode {
  const sent: ClaudeCodeRun[] = [];
  const replies: ClaudeCodeExit[] = [];
  const run: RunClaudeCode = (sentRun) => {
    sent.push(sentRun);
    const reply = replies.shift();
    if (reply === undefined) throw new Error("the test gave Claude Code no reply for this run");
    return reply;
  };
  return { run, sent, replies };
}

export function claudeCodePrints(result: Record<string, unknown>, code = 0): ClaudeCodeExit {
  return { kind: "exited", code, stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, ...result }), stderr: "" };
}

function answered(structuredOutput: unknown): ClaudeCodeExit {
  return claudeCodePrints({ result: "", structured_output: structuredOutput });
}

export function tutorSays(reply: string, { finished = false } = {}): ClaudeCodeExit {
  return answered({ reply, finished });
}

export function ideasFound(ideas: string[]): ClaudeCodeExit {
  return answered({ ideas });
}

export function graderFinds(scores: IdeaScore[], feedback: string): ClaudeCodeExit {
  const ideas = Object.fromEntries(scores.map((score, index) => [`idea_${index + 1}`, score]));
  return answered({ ideas, feedback });
}

export const usageLimitMessage = "You've hit your limit · resets 6pm";

export function usageLimitReached(): ClaudeCodeExit {
  return claudeCodePrints({ is_error: true, result: usageLimitMessage }, 1);
}

export const claudeCodeMissing: ClaudeCodeExit = { kind: "not installed" };

function valueOf(flag: string, run: ClaudeCodeRun | undefined): string {
  const at = run?.args.indexOf(flag) ?? -1;
  return at === -1 ? "" : (run?.args[at + 1] ?? "");
}

export function systemPromptOf(run: ClaudeCodeRun | undefined): string {
  return valueOf("--system-prompt", run);
}

const objectSchema = z.object({ properties: z.record(z.string(), z.unknown()) });

export function asksForTutorTurn(run: ClaudeCodeRun): boolean {
  return Object.hasOwn(objectSchema.parse(JSON.parse(valueOf("--json-schema", run))).properties, "finished");
}
