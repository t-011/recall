import { listSources, readConcept, readTree } from "../../db/library.js";
import type { Db } from "../../db/open.js";
import type { TreeNode } from "../../library/tree.js";
import type { PrintedPages } from "../../sources/book.js";
import type { Command } from "../command.js";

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

export const treeCommand: Command = {
  name: "tree",
  usage: "tree [<book>]",
  summary: "show the concept trees of your books, with the id of every part",
  async run(app, args) {
    const query = args.join(" ");
    const sources = listSources(app.db);
    if (sources.length === 0) {
      app.terminal.print('No books yet. Add one with "recall ingest <file.pdf>".');
      return 0;
    }
    const matching = sources.filter((source) =>
      [source.title, source.fileName].some((name) => name.toLowerCase().includes(query.toLowerCase())),
    );
    if (matching.length === 0) {
      app.terminal.warn(`recall: no book matches "${query}". Run "recall tree" to list them all.`);
      return 1;
    }
    matching.forEach((source, index) => {
      if (index > 0) app.terminal.print("");
      app.terminal.print(`${source.title} (${source.fileName})`);
      for (const line of formatTreeRows(savedRows(app.db, readTree(app.db, source.id), 0))) app.terminal.print(line);
    });
    return 0;
  },
};

function savedRows(db: Db, nodes: readonly TreeNode[], depth: number): TreeRow[] {
  return nodes.flatMap((node) => {
    const row = { label: String(node.id), depth, title: node.title };
    if (node.kind === "group") return [{ ...row, concept: null }, ...savedRows(db, node.children, depth + 1)];
    const concept = readConcept(db, node.id);
    return [{ ...row, concept: concept === undefined ? null : { pages: concept.pages, chars: concept.text.length } }];
  });
}
