import { createInterface, type Interface } from "node:readline";
import type { Terminal } from "./command.js";

export function openTerminal(): Terminal & { close(): void } {
  process.stdout.on("error", stopWhenReaderLeaves);
  let readline: Interface | undefined;
  let lines: AsyncIterator<string> | undefined;
  return {
    print: (text) => process.stdout.write(`${text}\n`),
    warn: (text) => process.stderr.write(`${text}\n`),
    async ask(question) {
      process.stdout.write(question);
      readline ??= createInterface({ input: process.stdin, crlfDelay: Infinity });
      lines ??= readline[Symbol.asyncIterator]();
      const next = await lines.next();
      return next.done === true ? null : next.value;
    },
    close: () => readline?.close(),
  };
}

function stopWhenReaderLeaves(error: NodeJS.ErrnoException): void {
  if (error.code !== "EPIPE") throw error;
  process.exit(0);
}
