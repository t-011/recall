import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { z } from "zod";

export interface Question<Schema extends z.ZodType> {
  system: string;
  prompt: string;
  schema: Schema;
}

export interface Claude {
  answer<Schema extends z.ZodType>(question: Question<Schema>): Promise<z.output<Schema>>;
}

export class ClaudeFailure extends Error {}

export interface ClaudeCodeRun {
  args: string[];
  stdin: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export type ClaudeCodeExit = { kind: "not installed" } | { kind: "exited"; code: number | null; stdout: string; stderr: string };

export type RunClaudeCode = (run: ClaudeCodeRun) => ClaudeCodeExit;

const printMode = [
  "-p", "--output-format", "json", "--model", "opus", "--effort", "high",
  "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
];

const apiKeyVariable = "ANTHROPIC_API_KEY";
const nestedSessionVariables = ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"];
const hiddenFromClaudeCode = [apiKeyVariable, ...nestedSessionVariables];

const claudeCodeResult = z.object({
  is_error: z.boolean(),
  subtype: z.string(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
});

export function openClaude(run: RunClaudeCode, env: NodeJS.ProcessEnv): Claude {
  const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => !hiddenFromClaudeCode.includes(name)));
  return {
    async answer({ system, prompt, schema }) {
      const args = [...printMode, "--system-prompt", system, "--json-schema", JSON.stringify(z.toJSONSchema(schema, { target: "draft-7" }))];
      const answered = schema.safeParse(structuredOutput(run({ args, stdin: prompt, cwd: tmpdir(), env: childEnv })));
      if (!answered.success) throw new ClaudeFailure(`Claude's answer did not have the shape recall asked for.\n${z.prettifyError(answered.error)}`);
      return answered.data;
    },
  };
}

export const runClaudeCode: RunClaudeCode = ({ args, stdin, cwd, env }) => {
  const ran = spawnSync("claude", args, { input: stdin, cwd, env, encoding: "utf8" });
  if (ran.error !== undefined && "code" in ran.error && ran.error.code === "ENOENT") return { kind: "not installed" };
  if (ran.error !== undefined) throw new ClaudeFailure(`recall could not run Claude Code: ${ran.error.message}`, { cause: ran.error });
  return { kind: "exited", code: ran.status, stdout: ran.stdout, stderr: ran.stderr };
};

function structuredOutput(exit: ClaudeCodeExit): unknown {
  if (exit.kind === "not installed") {
    throw new ClaudeFailure("Claude Code is not installed, so recall cannot reach Claude. Install Claude Code, then run claude once to log in.");
  }
  const reply = claudeCodeResult.safeParse(parsedJson(exit.stdout));
  if (reply.success && !reply.data.is_error && exit.code === 0) return reply.data.structured_output;
  const said = reply.success ? (reply.data.result ?? reply.data.subtype) : exit.stderr.trim() || exit.stdout.trim() || `exit code ${exit.code}`;
  throw new ClaudeFailure(`Claude Code stopped with this error: ${said}`);
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
