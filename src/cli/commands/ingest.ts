import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, parse } from "node:path";
import { findSourceBySha, readTree, saveBook } from "../../db/library.js";
import { countNodes } from "../../library/tree.js";
import { applyPlanFile, writePlanFile } from "../../planning/plan-file.js";
import { proposeConcepts } from "../../planning/propose.js";
import type { ProposedNode } from "../../planning/proposal.js";
import { linesIn, printedPages, textOf, type Book } from "../../sources/book.js";
import { readerFor, readers } from "../../sources/readers.js";
import { type App, type Command, UsageError } from "../command.js";
import { formatTreeRows, type TreeRow } from "./tree.js";

export const ingestCommand: Command = {
  name: "ingest",
  usage: "ingest <file> [--yes]",
  summary: "turn a bookmarked book into concepts you check, edit and save",
  async run(app, args) {
    const saveWithoutAsking = args.includes("--yes");
    const [path, ...extra] = args.filter((arg) => arg !== "--yes");
    if (path === undefined || path.startsWith("-") || extra.length > 0) throw new UsageError();
    const fileName = basename(path);

    const reader = readerFor(fileName);
    if (reader === undefined) {
      app.terminal.warn(`recall: cannot ingest ${fileName}: recall reads ${readers.map((each) => each.name).join(", ")} files.`);
      return 1;
    }
    const bytes = await readBytes(path);
    if (bytes === undefined) {
      app.terminal.warn(`recall: cannot ingest ${path}: there is no such file.`);
      return 1;
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existing = findSourceBySha(app.db, sha256);
    if (existing !== undefined) {
      const { concepts } = countNodes(readTree(app.db, existing.id));
      app.terminal.print(
        `Already ingested ${existing.fileName} on ${localDate(existing.ingestedAt)}: ${plural(concepts, "concept")}. Nothing changed.`,
      );
      return 0;
    }
    const read = await reader.read(bytes);
    if (read.kind === "rejected") {
      app.terminal.warn(`recall: cannot ingest ${fileName}: ${read.reason}`);
      return 1;
    }

    const { book } = read;
    const tree = await confirmTree(app, book, fileName, proposeConcepts(book), saveWithoutAsking);
    if (tree === undefined) {
      app.terminal.print("Nothing saved.");
      return 1;
    }
    saveBook(app.db, { reader: reader.name, sha256, fileName, title: book.title ?? parse(fileName).name, book, tree, at: app.now() });
    const { concepts, groups } = countNodes(tree);
    app.terminal.print(`Saved ${plural(concepts, "concept")} in ${plural(groups, "group")}. Run "recall tree" to see their ids.`);
    return 0;
  },
};

async function confirmTree(
  app: App,
  book: Book,
  fileName: string,
  proposed: ProposedNode[],
  saveWithoutAsking: boolean,
): Promise<ProposedNode[] | undefined> {
  let tree = proposed;
  let unfinishedEdit: string | undefined;
  showTree(app, book, fileName, tree);
  if (saveWithoutAsking) return tree;
  for (;;) {
    const { concepts } = countNodes(tree);
    if (concepts === 0) {
      app.terminal.print("The plan leaves out every concept.");
      return undefined;
    }
    const answer = await app.terminal.ask(`Save ${plural(concepts, "concept")}? [Y]es, [e]dit, [n]o `);
    switch (answer?.trim().toLowerCase()) {
      case "":
      case "y":
      case "yes":
        return tree;
      case undefined:
      case "n":
      case "no":
        return undefined;
      case "e":
      case "edit": {
        const edited = editInEditor(unfinishedEdit ?? writePlanFile(tree));
        if (edited === undefined) {
          app.terminal.warn("recall: the editor did not finish, so the plan is unchanged.");
          break;
        }
        const result = applyPlanFile(tree, edited);
        if (result.kind === "invalid") {
          app.terminal.warn(`recall: line ${result.line} of the plan: ${result.reason}`);
          unfinishedEdit = edited;
          break;
        }
        tree = result.tree;
        unfinishedEdit = undefined;
        showTree(app, book, fileName, tree);
        break;
      }
      default:
        app.terminal.print("Answer y to save, e to edit the plan, or n to stop.");
    }
  }
}

function showTree(app: App, book: Book, fileName: string, tree: readonly ProposedNode[]): void {
  for (const line of formatTreeRows(proposedRows(book, tree))) app.terminal.print(line);
  const { concepts, groups } = countNodes(tree);
  app.terminal.print(`${fileName}: ${plural(concepts, "concept")} in ${plural(groups, "group")}.`);
}

function proposedRows(book: Book, tree: readonly ProposedNode[]): TreeRow[] {
  let number = 0;
  const rows = (nodes: readonly ProposedNode[], depth: number): TreeRow[] =>
    nodes.flatMap((node) => {
      if (node.kind === "group") return [{ label: "", depth, title: node.title, concept: null }, ...rows(node.children, depth + 1)];
      const lines = linesIn(book.lines, node.lines);
      const pages = printedPages(lines, (page) => book.pageLabels?.[page]);
      return [{ label: String(++number), depth, title: node.title, concept: { pages, chars: textOf(lines).length } }];
    });
  return rows(tree, 0);
}

function editInEditor(text: string): string | undefined {
  const folder = mkdtempSync(join(tmpdir(), "recall-"));
  const file = join(folder, "plan.txt");
  try {
    writeFileSync(file, text);
    const editor = process.env["VISUAL"] || process.env["EDITOR"] || "vi";
    const run = spawnSync("sh", ["-c", `${editor} "$1"`, editor, file], { stdio: "inherit" });
    return run.status === 0 ? readFileSync(file, "utf8") : undefined;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function readBytes(path: string): Promise<Uint8Array | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function localDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
