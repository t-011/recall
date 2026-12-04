#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { openClaude } from "../claude/claude.js";
import { transportFromEnvironment } from "../claude/transport.js";
import { openDb } from "../db/open.js";
import { commands } from "./commands/index.js";
import { runCli } from "./run.js";
import { openTerminal } from "./terminal.js";

const db = openDb(process.env["RECALL_DB"] || join(homedir(), ".recall", "recall.db"));
const terminal = openTerminal();
const now = () => new Date();
const claude = () => openClaude(db, transportFromEnvironment(process.env), now);

runCli(process.argv.slice(2), { db, terminal, now, claude }, commands)
  .then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      terminal.warn(`recall: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    },
  )
  .finally(() => {
    terminal.close();
    db.close();
  });
