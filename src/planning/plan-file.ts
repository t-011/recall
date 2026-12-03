import { nonEmpty, type ProposedConcept, type ProposedNode } from "./proposal.js";

type Action = "keep" | "drop" | "merge";

const actionWords: Readonly<Record<string, Action>> = { keep: "keep", k: "keep", drop: "drop", d: "drop", merge: "merge", m: "merge" };

const helpLines = [
  "",
  "# Each line above is one part of the tree: an action, then a title.",
  "# Numbered lines are concepts, which you study one at a time. The other lines are groups.",
  "#",
  "# keep (k)   study it",
  "# drop (d)   leave it out. Dropping a group leaves out everything in it.",
  "# merge (m)  join this concept to the concept right above it in the same group",
  "#",
  "# Edit a title in place to rename it. Keep every line, in its order.",
  "# Lines that start with # are ignored. Save and close the file when you are done.",
];

export type PlanEdit = { kind: "edited"; tree: ProposedNode[] } | { kind: "invalid"; line: number; reason: string };

interface Row {
  node: ProposedNode;
  depth: number;
  number: number | null;
}

interface Entry {
  line: number;
  action: Action;
  title: string;
}

class InvalidPlan extends Error {
  constructor(
    readonly line: number,
    readonly reason: string,
  ) {
    super(reason);
  }
}

export function writePlanFile(tree: readonly ProposedNode[]): string {
  const rows = rowsOf(tree);
  const width = String(rows.filter((row) => row.number !== null).length).length;
  const lines = rows.map(({ node, depth, number }) => `keep   ${String(number ?? "").padStart(width)}  ${"  ".repeat(depth)}${node.title}`);
  return `${[...lines, ...helpLines].join("\n")}\n`;
}

export function applyPlanFile(tree: readonly ProposedNode[], text: string): PlanEdit {
  try {
    const entries = readEntries(rowsOf(tree), text);
    let next = 0;
    const build = (nodes: readonly ProposedNode[], insideDroppedGroup: boolean): ProposedNode[] => {
      const kept: ProposedNode[] = [];
      let above: ProposedConcept | "dropped" | "group" | undefined;
      for (const node of nodes) {
        const entry = entries[next++];
        if (entry === undefined) throw new Error("the plan has fewer entries than the tree has nodes");
        const { line, action, title } = entry;
        const dropped = insideDroppedGroup || action === "drop";
        if (node.kind === "group") {
          if (action === "merge") throw new InvalidPlan(line, "only a concept can merge, and this line is a group.");
          const children = nonEmpty(build(node.children, dropped));
          if (!dropped && children !== undefined) kept.push({ kind: "group", title, children });
          above = "group";
        } else if (action === "merge") {
          if (above === undefined || above === "group") throw new InvalidPlan(line, "there is no concept right above this one in its group to merge into.");
          if (above === "dropped") throw new InvalidPlan(line, "the concept above this one is dropped, so there is nothing to merge into.");
          if (above.lines.last + 1 !== node.lines.first) throw new InvalidPlan(line, "a dropped concept sits between this one and the one above it, so they cannot merge.");
          above = { ...above, lines: { first: above.lines.first, last: node.lines.last } };
          kept[kept.length - 1] = above;
        } else if (dropped) {
          above = "dropped";
        } else {
          above = { kind: "concept", title, lines: node.lines };
          kept.push(above);
        }
      }
      return kept;
    };
    return { kind: "edited", tree: build(tree, false) };
  } catch (error) {
    if (error instanceof InvalidPlan) return { kind: "invalid", line: error.line, reason: error.reason };
    throw error;
  }
}

function rowsOf(tree: readonly ProposedNode[]): Row[] {
  let number = 0;
  const rows = (nodes: readonly ProposedNode[], depth: number): Row[] =>
    nodes.flatMap((node) =>
      node.kind === "group"
        ? [{ node, depth, number: null }, ...rows(node.children, depth + 1)]
        : [{ node, depth, number: ++number }],
    );
  return rows(tree, 0);
}

function readEntries(rows: readonly Row[], text: string): Entry[] {
  const entries: Entry[] = [];
  const lines = text.split("\n");
  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) return;
    const row = rows[entries.length];
    if (row === undefined) throw new InvalidPlan(line, "this line has no part of the tree left to match. Keep each line once, in its order.");
    entries.push({ line, ...readEntry(trimmed, row, line) });
  });
  const missing = rows[entries.length];
  if (missing !== undefined) {
    throw new InvalidPlan(lines.length, `the plan stops before "${missing.node.title}". Keep every line, in its order.`);
  }
  return entries;
}

function readEntry(text: string, row: Row, line: number): Omit<Entry, "line"> {
  const [, word = "", rest = ""] = /^(\S+)\s*(.*)$/.exec(text) ?? [];
  const action = actionWords[word.toLowerCase()];
  if (action === undefined) throw new InvalidPlan(line, `"${word}" is not an action. Use keep, drop or merge.`);
  let title = rest;
  if (row.number !== null) {
    const [, number, numberedTitle = ""] = /^(\d+)(?:\s+(.*))?$/.exec(rest) ?? [];
    if (Number(number) !== row.number) throw new InvalidPlan(line, `concept ${row.number} belongs on this line. Keep every line, in its order.`);
    title = numberedTitle;
  }
  if (title === "") throw new InvalidPlan(line, "the title is empty.");
  return { action, title };
}
