import type { App, Terminal } from "../../src/cli/command.js";
import { openDb } from "../../src/db/open.js";

export interface TestApp extends App {
  printed: string[];
  warned: string[];
  questions: string[];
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
  return {
    db: openDb(":memory:"),
    terminal,
    now: () => clock,
    printed,
    warned,
    questions,
    setNow: (date) => {
      clock = date;
    },
  };
}
