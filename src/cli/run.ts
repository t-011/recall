import { type App, type Command, type ExitCode, UsageError } from "./command.js";

const defaultCommand = "status";

export async function runCli(args: string[], app: App, commands: readonly Command[]): Promise<ExitCode> {
  const [name = defaultCommand, ...rest] = args;
  const command = commands.find((candidate) => candidate.name === name);
  if (command === undefined) {
    const known = name === "help";
    if (!known) app.terminal.warn(`recall: unknown command "${name}"`);
    printHelp(app, commands);
    return known ? 0 : 2;
  }
  try {
    return await command.run(app, rest);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    if (error.message !== "") app.terminal.warn(`recall: ${error.message}`);
    app.terminal.warn(`usage: recall ${command.usage}`);
    return 2;
  }
}

function printHelp(app: App, commands: readonly Command[]): void {
  const width = Math.max(...commands.map((command) => command.usage.length));
  app.terminal.print("usage: recall <command>\n");
  for (const command of commands) app.terminal.print(`  ${command.usage.padEnd(width)}  ${command.summary}`);
}
