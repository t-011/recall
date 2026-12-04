import { type Claude, openClaude } from "../../src/claude/claude.js";
import type { MessageRequest } from "../../src/claude/request.js";
import type { App, Terminal } from "../../src/cli/command.js";
import { openDb } from "../../src/db/open.js";
import { scriptedClaude } from "./claude.js";

export interface TestApp extends App {
  printed: string[];
  warned: string[];
  questions: string[];
  answers: string[];
  sentToClaude: MessageRequest[];
  claudeReplies: unknown[];
  claude(): Claude;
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
  const db = openDb(":memory:");
  const scripted = scriptedClaude();
  return {
    db,
    terminal,
    now: () => clock,
    claude: () => openClaude(db, scripted.transport, () => clock),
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
