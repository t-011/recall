import { z } from "zod";
import { commands } from "../../src/cli/commands/index.js";
import type { ExitCode } from "../../src/cli/command.js";
import { runCli } from "../../src/cli/run.js";
import { listSources, readConcept, readTree, saveBook, type NewBook } from "../../src/db/library.js";
import type { Db } from "../../src/db/open.js";
import type { Concept } from "../../src/library/concept.js";
import { nodeId, type NodeId } from "../../src/library/ids.js";
import type { TreeNode } from "../../src/library/tree.js";
import type { BookLine } from "../../src/sources/book.js";
import { testApp, type TestApp } from "./app.js";

const basicsText: [page: number, text: string][] = [
  [0, "Chapter 1"],
  [0, "Binary search"],
  [0, "Binary search halves the list each step."],
  [0, "It needs a sorted list."],
  [1, "Big O notation"],
  [1, "Big O counts the steps an algorithm takes."],
  [1, "Simple search is O(n)."],
  [1, "Binary search is O(log n)."],
  [2, "Chapter 2"],
  [2, "Selection sort"],
  [2, "Selection sort picks the smallest item each pass."],
  [3, "Chapter 3"],
  [3, "Recursion"],
  [3, "A recursive function calls itself."],
  [3, "Every recursion needs a base case."],
  [3, "Index"],
];

export const basicsLines: BookLine[] = basicsText.map(([page, text]) => ({ text, pages: { first: page, last: page } }));

export const basics: NewBook = {
  reader: "pdf",
  sha256: "b".repeat(64),
  fileName: "grokking.pdf",
  title: "Grokking Basics",
  book: { title: "Grokking Basics", lines: basicsLines, pageLabels: ["1", "2", "3", "4"], sections: [] },
  tree: [
    {
      kind: "group",
      title: "Searching",
      children: [
        { kind: "concept", title: "Binary search", lines: { first: 0, last: 3 } },
        { kind: "concept", title: "Big O notation", lines: { first: 4, last: 7 } },
      ],
    },
    { kind: "group", title: "Sorting", children: [{ kind: "concept", title: "Selection sort", lines: { first: 8, last: 10 } }] },
    { kind: "concept", title: "Recursion", lines: { first: 11, last: 14 } },
  ],
  at: new Date("2026-12-01T09:00:00"),
};

export const graphs: NewBook = {
  reader: "pdf",
  sha256: "g".repeat(64),
  fileName: "graphs.pdf",
  title: "Graph Notes",
  book: {
    title: "Graph Notes",
    lines: ["Breadth-first search", "It visits neighbours first.", "Dijkstra", "It finds the cheapest path."].map((text) => ({ text, pages: null })),
    pageLabels: null,
    sections: [],
  },
  tree: [
    { kind: "concept", title: "Breadth-first search", lines: { first: 0, last: 1 } },
    { kind: "group", title: "Weighted", children: [{ kind: "concept", title: "Dijkstra", lines: { first: 2, last: 3 } }] },
  ],
  at: new Date("2026-12-02T09:00:00"),
};

export function appWithBooks(): TestApp {
  const app = testApp();
  saveBook(app.db, basics);
  saveBook(app.db, graphs);
  return app;
}

export async function recall(app: TestApp, ...args: string[]): Promise<ExitCode> {
  app.printed.length = 0;
  app.warned.length = 0;
  return runCli(args, app, commands);
}

export function idOf(app: TestApp, title: string): NodeId {
  return nodeId.parse(app.db.prepare("select max(id) from node where title = ?").pluck().get(title));
}

export function studiedOutline(app: TestApp, title = "Grokking Basics"): string[] {
  const source = listSources(app.db).find((each) => each.title === title);
  if (source === undefined) throw new Error(`no book titled ${title}`);
  const lines = (nodes: readonly TreeNode[], depth: number): string[] =>
    nodes.flatMap((node) => [`${"  ".repeat(depth)}${node.title}`, ...(node.kind === "group" ? lines(node.children, depth + 1) : [])]);
  return lines(readTree(app.db, source.id), 0);
}

export function savedRowCounts(app: TestApp): Record<"nodes" | "edits" | "lineage" | "archived", number> {
  const count = (sql: string) => z.number().int().parse(app.db.prepare(sql).pluck().get());
  return {
    nodes: count("select count(*) from node"),
    edits: count("select count(*) from tree_edit"),
    lineage: count("select count(*) from lineage"),
    archived: count("select count(*) from node where archived_at is not null"),
  };
}

export function lineageRows(app: TestApp): [number, number][] {
  return z
    .array(z.tuple([z.number(), z.number()]))
    .parse(app.db.prepare("select ancestor_id, descendant_id from lineage order by ancestor_id, descendant_id").raw().all());
}

export const queueIdeas = [
  "A queue hands items out in the order they arrived.",
  "Adding at the back and removing from the front both take constant time.",
  "A queue suits work that must be served fairly, such as print jobs.",
];

function dataStructures(at: Date): NewBook {
  return {
    reader: "pdf",
    sha256: "d".repeat(64),
    fileName: "structures.pdf",
    title: "Data Structures",
    book: {
      title: "Data Structures",
      lines: [
        { text: "Queues", pages: { first: 0, last: 0 } },
        { text: "A queue hands items out in the order they arrived.", pages: { first: 0, last: 0 } },
        { text: "Adding at the back and removing from the front both take constant time.", pages: { first: 1, last: 1 } },
        { text: "Print jobs wait in a queue so each is served in turn.", pages: { first: 1, last: 1 } },
        { text: "Stacks", pages: { first: 2, last: 2 } },
        { text: "A stack hands back the item added most recently.", pages: { first: 2, last: 2 } },
      ],
      pageLabels: ["12", "13", "14"],
      sections: [],
    },
    tree: [
      { kind: "concept", title: "Queues", lines: { first: 0, last: 3 } },
      { kind: "concept", title: "Stacks", lines: { first: 4, last: 5 } },
    ],
    at,
  };
}

export function saveDataStructures(db: Db, at: Date): { queues: Concept; stacks: Concept } {
  const source = saveBook(db, dataStructures(at));
  const [queues, stacks] = readTree(db, source).map((node) => readConcept(db, node.id));
  if (queues === undefined || stacks === undefined) throw new Error("the Data Structures book did not save two concepts");
  return { queues, stacks };
}
