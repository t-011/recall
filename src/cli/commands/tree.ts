import { readBookTrees, readConcept } from "../../db/library.js";
import type { Db } from "../../db/open.js";
import { sourceMatches } from "../../library/source.js";
import { studiedTree, type TreeNode } from "../../library/tree.js";
import type { PrintedPages } from "../../sources/book.js";
import type { Command } from "../command.js";
import { runCli } from "../run.js";
import { treeEditCommands } from "./tree-edits.js";
import { treeLogCommand } from "./tree-log.js";

export interface TreeRow {
  label: string;
  depth: number;
  title: string;
  concept: { pages: PrintedPages | null; chars: number } | null;
}

export function formatTreeRows(rows: readonly TreeRow[]): string[] {
  const width = Math.max(4, ...rows.map((row) => row.label.length));
  return rows.map(({ label, depth, title, concept }) => {
    const pages = concept?.pages ? `  pp. ${concept.pages.first}–${concept.pages.last}` : "";
    const chars = concept ? `  ${concept.chars} chars` : "";
    return `${label.padStart(width)}  ${"  ".repeat(depth)}${title}${pages}${chars}`;
  });
}

const treeSubcommands: readonly Command[] = [...treeEditCommands, treeLogCommand];

export const treeCommand: Command = {
  name: "tree",
  usage: "tree [--all] [<book>]",
  summary: 'show the concept trees of your books, with the id of every part. "recall tree help" lists the ways to edit them',
  async run(app, args) {
    const [first] = args;
    if (first === "help" || treeSubcommands.some((command) => command.name === first)) return runCli(args, app, treeSubcommands);
    const withArchived = args.includes("--all");
    const query = args.filter((arg) => arg !== "--all").join(" ");
    const books = readBookTrees(app.db);
    if (books.length === 0) {
      app.terminal.print('No books yet. Add one with "recall ingest <file.pdf>".');
      return 0;
    }
    const matching = books.filter((book) => sourceMatches(book.source, query));
    if (matching.length === 0) {
      app.terminal.warn(`recall: no book matches "${query}". Run "recall tree" to list them all.`);
      return 1;
    }
    matching.forEach(({ source, tree }, index) => {
      if (index > 0) app.terminal.print("");
      app.terminal.print(`${source.title} (${source.fileName})`);
      const shown = withArchived ? tree : studiedTree(tree);
      for (const line of formatTreeRows(savedRows(app.db, shown, 0, false))) app.terminal.print(line);
    });
    return 0;
  },
};

function savedRows(db: Db, nodes: readonly TreeNode[], depth: number, archivedAbove: boolean): TreeRow[] {
  return nodes.flatMap((node) => {
    const archived = archivedAbove || node.archived;
    const row = { label: String(node.id), depth, title: archived ? `${node.title} (archived)` : node.title };
    if (node.kind === "group") return [{ ...row, concept: null }, ...savedRows(db, node.children, depth + 1, archived)];
    const concept = readConcept(db, node.id);
    return [{ ...row, concept: concept === undefined ? null : { pages: concept.pages, chars: concept.text.length } }];
  });
}
