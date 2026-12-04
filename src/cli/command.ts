import type { Claude } from "../claude/claude.js";
import type { Db } from "../db/open.js";

export interface Terminal {
  print(text: string): void;
  warn(text: string): void;
  ask(question: string): Promise<string | null>;
}

export interface App {
  db: Db;
  terminal: Terminal;
  now(): Date;
  claude(): Claude;
}

export type ExitCode = 0 | 1 | 2;

export interface Command {
  name: string;
  usage: string;
  summary: string;
  run(app: App, args: string[]): Promise<ExitCode>;
}

export class UsageError extends Error {}
