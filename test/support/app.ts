import { type ClaudeCodeExit, type ClaudeCodeRun, openClaude } from "../../src/claude/claude.js";
import type { App, Terminal } from "../../src/cli/command.js";
import { openDb } from "../../src/db/open.js";
import { scriptedClaudeCode } from "./claude.js";

export interface TestApp extends App {
  printed: string[];
  warned: string[];
  questions: string[];
  answers: string[];
  sentToClaude: ClaudeCodeRun[];
  claudeReplies: ClaudeCodeExit[];
  setNow(date: Date): void;
}

export function testApp({ answers = [], now = new Date("2026-12-04T09:00:00") }: { answers?: string[]; now?: Date } = {}): TestApp {
  const printed: string[] = [];
  const warned: string[] = [];
  const questions: string[] = [];
  const queue = [...answers];
  let clock = now;
  const terminal: Terminal = {
    print: (text) => printed.push(text),
    warn: (text) => warned.push(text),
    ask: async (question) => {
      questions.push(question);
      return queue.shift() ?? null;
    },
  };
  const scripted = scriptedClaudeCode();
  return {
    db: openDb(":memory:"),
    terminal,
    now: () => clock,
    claude: openClaude(scripted.run, { PATH: "/usr/bin:/bin", HOME: "/Users/student" }),
    printed,
    warned,
    questions,
    answers: queue,
    sentToClaude: scripted.sent,
    claudeReplies: scripted.replies,
    setNow: (date) => {
      clock = date;
    },
  };
}
