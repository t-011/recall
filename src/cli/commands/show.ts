import { readBookTrees, readConcept, readConceptLines } from "../../db/library.js";
import { describeLines } from "../../library/spans.js";
import { findNode, isStudied } from "../../library/tree.js";
import { type Command, UsageError } from "../command.js";
import { parseNodeId } from "./tree-edits.js";

export const showCommand: Command = {
  name: "show",
  usage: "show <id>",
  summary: "show a concept's text with the book's line numbers, to pick a line to split at",
  async run(app, [arg, ...extra]) {
    if (arg === undefined || extra.length > 0) throw new UsageError();
    const id = parseNodeId(arg);
    const found = findNode(readBookTrees(app.db), id);
    const concept = readConcept(app.db, id);
    if (found === undefined || found.node.kind === "group" || concept === undefined) {
      app.terminal.warn(
        found === undefined
          ? `recall: there is no concept with id ${id}. Run "recall tree --all" to see every id.`
          : `recall: ${found.node.title} (${id}) is a group. Run "recall tree" to see the concepts in it.`,
      );
      return 1;
    }
    const { source } = found.book;
    const lines = readConceptLines(app.db, id);
    const gutter = Math.max(...lines.map((line) => String(line.number + 1).length));
    const fields: [string, string | null][] = [
      ["Book", `${source.title} (${source.fileName})`],
      ["Group", concept.path.length === 0 ? "none, it is at the top level" : concept.path.join(" › ")],
      ["Pages", concept.pages && `${concept.pages.first}–${concept.pages.last}`],
      ["Lines", describeLines(found.node.spans)],
    ];
    app.terminal.print(isStudied(found) ? concept.title : `${concept.title} (archived)`);
    for (const [name, value] of fields) if (value !== null) app.terminal.print(`${`${name}:`.padEnd(7)}${value}`);
    app.terminal.print("");
    for (const line of lines) app.terminal.print(`${String(line.number + 1).padStart(gutter)}  ${line.text}`);
    return 0;
  },
};
