import { readTreeEdits } from "../../db/edits.js";
import { listSources } from "../../db/library.js";
import { describeEdit } from "../../library/describe-edit.js";
import { sourceMatches } from "../../library/source.js";
import type { Command } from "../command.js";

export const treeLogCommand: Command = {
  name: "log",
  usage: "tree log [<book>]",
  summary: "list the edits made to each tree, newest first",
  async run(app, args) {
    const query = args.join(" ");
    const sources = listSources(app.db);
    if (sources.length === 0) {
      app.terminal.print('No books yet. Add one with "recall ingest <file.pdf>".');
      return 0;
    }
    const matching = sources.filter((source) => sourceMatches(source, query));
    if (matching.length === 0) {
      app.terminal.warn(`recall: no book matches "${query}". Run "recall tree" to list them all.`);
      return 1;
    }
    matching.forEach((source, index) => {
      if (index > 0) app.terminal.print("");
      app.terminal.print(`${source.title} (${source.fileName})`);
      const logged = readTreeEdits(app.db, source.id);
      const width = Math.max(...logged.map(({ edit }) => edit.kind.length));
      for (const { at, edit } of logged) app.terminal.print(`${localTime(at)}  ${edit.kind.padEnd(width)}  ${describeEdit(edit)}`);
    });
    return 0;
  },
};

function localTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
