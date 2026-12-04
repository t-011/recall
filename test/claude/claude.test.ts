import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { type Claude, ClaudeFailure, openClaude, runClaudeCode } from "../../src/claude/claude.js";
import { claudeCodeMissing, claudeCodePrints, type ScriptedClaudeCode, scriptedClaudeCode, usageLimitMessage, usageLimitReached } from "../support/claude.js";

const verdict = z.object({ score: z.enum(["recalled", "missed"]), feedback: z.string() });
const question = { system: "Grade the answer.", prompt: "Student: A queue is first in, first out.", schema: verdict };

let claudeCode: ScriptedClaudeCode;
let claude: Claude;

beforeEach(() => {
  claudeCode = scriptedClaudeCode();
  claude = openClaude(claudeCode.run, { PATH: "/usr/bin:/bin", HOME: "/Users/student" });
});

describe("a question to Claude", () => {
  test("runs Claude Code in print mode on the subscription: the prompt on stdin, the temp folder as working directory, no API key and no nested session", async () => {
    const longConcept = "A queue hands items back in the order they arrived. ".repeat(10_000);
    const env = { PATH: "/usr/bin:/bin", HOME: "/Users/student", ANTHROPIC_API_KEY: "sk-ant-would-bill-the-api", CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli" };
    claudeCode.replies.push(claudeCodePrints({ structured_output: { score: "recalled", feedback: "Clear." } }));

    await openClaude(claudeCode.run, env).answer({ ...question, prompt: longConcept });

    const [run] = claudeCode.sent;
    expect(run?.args.slice(0, -2)).toEqual([
      ...["-p", "--output-format", "json", "--model", "opus", "--effort", "high"],
      ...["--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"],
      ...["--system-prompt", "Grade the answer."],
    ]);
    expect(run?.args.at(-2)).toBe("--json-schema");
    expect(JSON.parse(run?.args.at(-1) ?? "")).toMatchObject({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      properties: { score: { enum: ["recalled", "missed"] }, feedback: { type: "string" } },
      required: ["score", "feedback"],
    });
    expect(run?.stdin).toBe(longConcept);
    expect(run?.args.join(" ")).not.toContain("A queue hands items back");
    expect(run?.cwd).toBe(tmpdir());
    expect(run?.env).toEqual({ PATH: "/usr/bin:/bin", HOME: "/Users/student" });
  });

  test("returns Claude Code's structured output, parsed with the question's schema", async () => {
    claudeCode.replies.push(claudeCodePrints({ result: "", structured_output: { score: "recalled", feedback: "Clear on FIFO." } }));

    expect(await claude.answer(question)).toEqual({ score: "recalled", feedback: "Clear on FIFO." });
  });
});

describe("a failed question", () => {
  test("says to install Claude Code and log in when claude is not installed", async () => {
    claudeCode.replies.push(claudeCodeMissing);

    const asking = claude.answer(question);

    await expect(asking).rejects.toThrow(ClaudeFailure);
    await expect(asking).rejects.toThrow("Install Claude Code, then run claude once to log in.");
  });

  test("passes on an error Claude Code reports, such as a usage limit", async () => {
    claudeCode.replies.push(usageLimitReached());

    await expect(claude.answer(question)).rejects.toThrow(new ClaudeFailure(`Claude Code stopped with this error: ${usageLimitMessage}`));
  });

  test("passes on what Claude Code wrote to stderr when it exits with an error and no result", async () => {
    claudeCode.replies.push({ kind: "exited", code: 1, stdout: "", stderr: "Invalid API key · Please run /login\n" });

    await expect(claude.answer(question)).rejects.toThrow(new ClaudeFailure("Claude Code stopped with this error: Invalid API key · Please run /login"));
  });

  test("names the exit code when Claude Code says nothing at all", async () => {
    claudeCode.replies.push({ kind: "exited", code: 137, stdout: "", stderr: "" });

    await expect(claude.answer(question)).rejects.toThrow(new ClaudeFailure("Claude Code stopped with this error: exit code 137"));
  });

  test.each([
    ["is missing", {}],
    ["does not match the schema", { structured_output: { score: "half", feedback: "Partly." } }],
  ])("is an answer in the wrong shape when the structured output %s", async (_, result) => {
    claudeCode.replies.push(claudeCodePrints({ result: "Here is the grade.", ...result }));

    const asking = claude.answer(question);

    await expect(asking).rejects.toThrow(ClaudeFailure);
    await expect(asking).rejects.toThrow("Claude's answer did not have the shape recall asked for.");
  });
});

describe("the real Claude Code runner", () => {
  function folderWithFakeClaude(): string {
    const folder = mkdtempSync(join(tmpdir(), "recall-fake-claude-"));
    const echo = `#!/usr/bin/env node
let stdin = "";
process.stdin.on("data", (chunk) => (stdin += chunk));
process.stdin.on("end", () => {
  const seen = { args: process.argv.slice(2), stdin, cwd: process.cwd(), apiKey: process.env.ANTHROPIC_API_KEY ?? null };
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: seen }));
});
`;
    writeFileSync(join(folder, "claude"), echo);
    chmodSync(join(folder, "claude"), 0o755);
    return folder;
  }

  const seen = z.object({ args: z.array(z.string()), stdin: z.string(), cwd: z.string(), apiKey: z.string().nullable() });

  test("spawns claude from PATH with the arguments, stdin, working directory and environment it is given", async () => {
    const env = { PATH: `${folderWithFakeClaude()}:${dirname(process.execPath)}:/usr/bin:/bin`, ANTHROPIC_API_KEY: "sk-ant-would-bill-the-api" };

    const answer = await openClaude(runClaudeCode, env).answer({ system: "You are a tutor.", prompt: "I am ready to start.", schema: seen });

    expect(answer.stdin).toBe("I am ready to start.");
    expect(answer.cwd).toBe(realpathSync(tmpdir()));
    expect(answer.args).toEqual(expect.arrayContaining(["-p", "--system-prompt", "You are a tutor."]));
    expect(answer.apiKey).toBeNull();
  });

  test("reports claude as not installed when PATH has no claude", async () => {
    const empty = mkdtempSync(join(tmpdir(), "recall-no-claude-"));

    await expect(openClaude(runClaudeCode, { PATH: empty }).answer(question)).rejects.toThrow("Claude Code is not installed");
  });
});
