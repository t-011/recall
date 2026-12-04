import { z } from "zod";
import { editTree } from "../../db/edits.js";
import { listSources } from "../../db/library.js";
import { describeEdit } from "../../library/describe-edit.js";
import { type HandEdit, newNodesOf } from "../../library/edits.js";
import { nodeId, type NodeId } from "../../library/ids.js";
import {
  addConcept,
  archiveNode,
  groupNodes,
  mergeConcepts,
  moveNode,
  RefusedEdit,
  renameNode,
  restoreNode,
  splitConcept,
  type TreeEditor,
} from "../../library/reshape.js";
import { sourceMatches } from "../../library/source.js";
import type { LineRange } from "../../sources/book.js";
import { type App, type Command, type ExitCode, UsageError } from "../command.js";

const digits = /^\d+$/;

export function parseNodeId(arg: string): NodeId {
  const parsed = z.string().regex(digits).transform(Number).pipe(nodeId).safeParse(arg);
  if (!parsed.success) throw new UsageError(`"${arg}" is not an id. Run "recall tree" to see the id of every part.`);
  return parsed.data;
}

const renameCommand: Command = {
  name: "rename",
  usage: "tree rename <id> <title…>",
  summary: "give a group or concept a new title",
  async run(app, [id, ...words]) {
    const title = words.join(" ").trim();
    if (id === undefined || title === "") throw new UsageError();
    return applyEdit(app, renameNode(parseNodeId(id), title));
  },
};

const moveCommand: Command = {
  name: "move",
  usage: "tree move <id> <group-id|top> [<position>]",
  summary: "move a part and all in it into a group or to top, at the end unless a position is given",
  async run(app, [id, target, position, ...extra]) {
    if (id === undefined || target === undefined || extra.length > 0) throw new UsageError();
    const into = target === "top" ? "top" : parseNodeId(target);
    return applyEdit(app, moveNode(parseNodeId(id), into, position === undefined ? "end" : countedFromOne(position, "position")));
  },
};

const groupCommand: Command = {
  name: "group",
  usage: "tree group <title> <id>…",
  summary: "wrap parts of one group in a new group, where the first of them was",
  async run(app, [title, ...ids]) {
    if (title === undefined || title.trim() === "") throw new UsageError();
    const notAnId = ids.find((arg) => !digits.test(arg));
    if (notAnId !== undefined) throw new UsageError(`"${notAnId}" is not an id. Put a title of more than one word in quotes.`);
    const [first, ...rest] = ids.map(parseNodeId);
    if (first === undefined) throw new UsageError();
    return applyEdit(app, groupNodes(title.trim(), [first, ...rest]));
  },
};

const addCommand: Command = {
  name: "add",
  usage: "tree add <book> <first-line>-<last-line> <title…>",
  summary: "make a concept from lines of a book, at the end of its top level",
  async run(app, [query, range, ...words]) {
    const title = words.join(" ").trim();
    if (query === undefined || range === undefined || title === "") throw new UsageError();
    const lines = lineRangeOf(range);
    const books = listSources(app.db).filter((source) => sourceMatches(source, query));
    const [book, ...others] = books;
    if (book === undefined) {
      app.terminal.warn(`recall: no book matches "${query}". Run "recall tree" to list them all.`);
      return 1;
    }
    if (others.length > 0) {
      app.terminal.warn(`recall: "${query}" matches ${books.length} books: ${books.map((each) => each.title).join(", ")}. Give more of one title.`);
      return 1;
    }
    return applyEdit(app, addConcept(book.id, lines, title));
  },
};

const splitCommand: Command = {
  name: "split",
  usage: "tree split <id> <line>",
  summary: 'cut a concept in two at a line ("recall show <id>" numbers them)',
  async run(app, [id, line, ...extra]) {
    if (id === undefined || line === undefined || extra.length > 0) throw new UsageError();
    return applyEdit(app, splitConcept(parseNodeId(id), countedFromOne(line, "line")));
  },
};

const mergeCommand: Command = {
  name: "merge",
  usage: "tree merge <id> <id>… [--title <title>]",
  summary: "join concepts of one book into one, where the first was and titled by it",
  async run(app, args) {
    const titleAt = args.indexOf("--title");
    const title = titleAt === -1 ? undefined : args[titleAt + 1]?.trim();
    if (title === "" || (titleAt !== -1 && title === undefined)) throw new UsageError("--title needs a title after it.");
    const [first, second, ...rest] = (titleAt === -1 ? args : args.toSpliced(titleAt, 2)).map(parseNodeId);
    if (first === undefined || second === undefined) throw new UsageError("give at least two concepts to merge.");
    return applyEdit(app, mergeConcepts([first, second, ...rest], title));
  },
};

const archiveCommand: Command = {
  name: "archive",
  usage: "tree archive <id>",
  summary: "stop studying and showing a part and all in it, keeping its history",
  async run(app, [id, ...extra]) {
    if (id === undefined || extra.length > 0) throw new UsageError();
    return applyEdit(app, archiveNode(parseNodeId(id)));
  },
};

const restoreCommand: Command = {
  name: "restore",
  usage: "tree restore <id>",
  summary: "study and show an archived part again, with the groups above it",
  async run(app, [id, ...extra]) {
    if (id === undefined || extra.length > 0) throw new UsageError();
    return applyEdit(app, restoreNode(parseNodeId(id)));
  },
};

export const treeEditCommands: readonly Command[] = [
  renameCommand,
  moveCommand,
  groupCommand,
  addCommand,
  splitCommand,
  mergeCommand,
  archiveCommand,
  restoreCommand,
];

function applyEdit(app: App, editor: TreeEditor): ExitCode {
  let edit: HandEdit;
  try {
    edit = editTree(app.db, app.now(), editor);
  } catch (error) {
    if (!(error instanceof RefusedEdit)) throw error;
    app.terminal.warn(`recall: ${error.message}`);
    return 1;
  }
  const description = describeEdit(edit);
  app.terminal.print(`${description.charAt(0).toUpperCase()}${description.slice(1)}.`);
  for (const node of newNodesOf(edit)) app.terminal.print(`${String(node.id).padStart(4)}  ${node.title}`);
  return 0;
}

function countedFromOne(arg: string, what: "line" | "position"): number {
  if (!digits.test(arg) || Number(arg) < 1) throw new UsageError(`"${arg}" is not a ${what} number. Count ${what}s from 1.`);
  return Number(arg) - 1;
}

function lineRangeOf(arg: string): LineRange {
  const [, first, last] = /^(\d+)[-–](\d+)$/.exec(arg) ?? [];
  if (first === undefined || last === undefined) throw new UsageError(`"${arg}" is not a range of lines, like 120-135.`);
  const range = { first: countedFromOne(first, "line"), last: countedFromOne(last, "line") };
  if (range.first > range.last) throw new UsageError(`${arg} runs backwards. Give the first line, then the last.`);
  return range;
}
