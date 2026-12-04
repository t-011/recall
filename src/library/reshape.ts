import type { LineRange } from "../sources/book.js";
import type { HandEdit, Place, TitledNode } from "./edits.js";
import { nodeId, type NodeId, type SourceId } from "./ids.js";
import { describeLines, holdsLine, joinSpans, splitSpansAt } from "./spans.js";
import {
  archiveEmptiedGroups,
  type BookTree,
  type ConceptNode,
  findNode,
  type FoundNode,
  type GroupNode,
  isStudied,
  markArchived,
  replaceNode,
  siblingsOf,
  type TreeNode,
} from "./tree.js";

export class RefusedEdit extends Error {}

export interface EditedTree {
  book: SourceId;
  tree: TreeNode[];
  edit: HandEdit;
}

export type TreeEditor = (books: readonly BookTree[], firstNewId: NodeId) => EditedTree;

export function renameNode(id: NodeId, title: string): TreeEditor {
  return (books) => {
    const { book, node } = studiedNode(books, id);
    if (node.title === title) throw new RefusedEdit(`${nameOf(node)} already has that title.`);
    return {
      book: book.source.id,
      tree: replaceNode(book.tree, id, (old) => [{ ...old, title }]),
      edit: { kind: "rename", node: id, from: node.title, to: title },
    };
  };
}

export function moveNode(id: NodeId, target: NodeId | "top", position: number | "end"): TreeEditor {
  return (books) => {
    const moving = studiedNode(books, id);
    const into = target === "top" ? null : groupToMoveInto(books, target, moving);
    const staying = (into?.children ?? moving.book.tree).filter((child) => child.id !== id && !child.archived);
    const index = position === "end" ? staying.length : position;
    if (index > staying.length) {
      const where = into === null ? "the top level" : nameOf(into);
      throw new RefusedEdit(`${where} holds ${staying.length} other parts, so the position must be from 1 to ${staying.length + 1}.`);
    }
    const without = replaceNode(moving.book.tree, id, () => []);
    const insert = (children: readonly TreeNode[]) => insertAmongStudied(children, index, moving.node);
    const placed = into === null ? insert(without) : replaceNode(without, into.id, (group) => [group.kind === "group" ? { ...group, children: insert(group.children) } : group]);
    const { tree, emptied } = archiveEmptiedGroups(placed);
    const [from, to] = [placeOf(moving), placeOf(existingNode([{ ...moving.book, tree }], id))];
    if (from.group?.id === to.group?.id && from.position === to.position) throw new RefusedEdit(`${nameOf(moving.node)} is already there.`);
    return {
      book: moving.book.source.id,
      tree,
      edit: { kind: "move", node: titled(moving.node), from, to, emptied: emptied.map(titled) },
    };
  };
}

export function groupNodes(title: string, ids: [NodeId, ...NodeId[]]): TreeEditor {
  return (books, firstNewId) => {
    refuseRepeats(ids);
    const [firstId, ...otherIds] = ids;
    const first = studiedNode(books, firstId);
    const others = otherIds.map((id) => studiedNode(books, id));
    const parent = first.ancestors.at(-1)?.id;
    for (const other of others) {
      if (other.book !== first.book || other.ancestors.at(-1)?.id !== parent) {
        throw new RefusedEdit(`${nameOf(first.node)} and ${nameOf(other.node)} are not in the same group, so they cannot be grouped together.`);
      }
    }
    const group: GroupNode = { kind: "group", id: firstNewId, title, archived: false, children: [first.node, ...others.map((other) => other.node)] };
    const withoutOthers = others.reduce((tree, other) => replaceNode(tree, other.node.id, () => []), first.book.tree);
    return {
      book: first.book.source.id,
      tree: replaceNode(withoutOthers, first.node.id, () => [group]),
      edit: { kind: "group", group: titled(group), members: group.children.map(titled), at: placeOf(first) },
    };
  };
}

export function addConcept(source: SourceId, lines: LineRange, title: string): TreeEditor {
  return (books, firstNewId) => {
    const book = books.find((each) => each.source.id === source);
    if (book === undefined) throw new RefusedEdit(`there is no book with id ${source}.`);
    if (lines.last >= book.lineCount) {
      throw new RefusedEdit(`${book.source.title} has lines 1 to ${book.lineCount}, so lines ${describeLines([lines])} are not all in it.`);
    }
    const concept: ConceptNode = { kind: "concept", id: firstNewId, title, archived: false, spans: [lines] };
    return { book: source, tree: [...book.tree, concept], edit: { kind: "add", concept: titled(concept), lines } };
  };
}

export function splitConcept(id: NodeId, atLine: number): TreeEditor {
  return (books, firstNewId) => {
    const { book, node } = studiedConcept(books, id, "split");
    if (!holdsLine(node.spans, atLine)) {
      throw new RefusedEdit(`line ${atLine + 1} is not in ${nameOf(node)}, which has lines ${describeLines(node.spans)}.`);
    }
    const [before, after] = splitSpansAt(node.spans, atLine);
    if (before.length === 0) {
      throw new RefusedEdit(`line ${atLine + 1} is the first line of ${nameOf(node)}. Split at a later line, so both concepts have text.`);
    }
    const halves: [ConceptNode, ConceptNode] = [
      { kind: "concept", id: firstNewId, title: `${node.title} (1 of 2)`, archived: false, spans: before },
      { kind: "concept", id: nodeId.parse(firstNewId + 1), title: `${node.title} (2 of 2)`, archived: false, spans: after },
    ];
    return {
      book: book.source.id,
      tree: replaceNode(book.tree, id, (old) => [{ ...old, archived: true }, ...halves]),
      edit: { kind: "split", concept: titled(node), atLine, into: [titled(halves[0]), titled(halves[1])] },
    };
  };
}

export function mergeConcepts(ids: [NodeId, NodeId, ...NodeId[]], title: string | undefined): TreeEditor {
  return (books, firstNewId) => {
    refuseRepeats(ids);
    const [firstId, ...otherIds] = ids;
    const first = studiedConcept(books, firstId, "merged");
    const others = otherIds.map((id) => studiedConcept(books, id, "merged"));
    for (const other of others) {
      if (other.book !== first.book) {
        throw new RefusedEdit(`${nameOf(first.node)} and ${nameOf(other.node)} are in different books, and only concepts of one book can merge.`);
      }
    }
    const concepts = [first.node, ...others.map((other) => other.node)];
    const merged: ConceptNode = { kind: "concept", id: firstNewId, title: title ?? first.node.title, archived: false, spans: joinSpans(concepts.flatMap((concept) => concept.spans)) };
    const replaced = replaceNode(first.book.tree, firstId, (old) => [{ ...old, archived: true }, merged]);
    const { tree, emptied } = archiveEmptiedGroups(otherIds.reduce(markArchived, replaced));
    return {
      book: first.book.source.id,
      tree,
      edit: { kind: "merge", concepts: concepts.map(titled), into: titled(merged), emptied: emptied.map(titled) },
    };
  };
}

export function archiveNode(id: NodeId): TreeEditor {
  return (books) => {
    const { book, node } = studiedNode(books, id);
    const { tree, emptied } = archiveEmptiedGroups(markArchived(book.tree, id));
    return { book: book.source.id, tree, edit: { kind: "archive", node: titled(node), emptied: emptied.map(titled) } };
  };
}

export function restoreNode(id: NodeId): TreeEditor {
  return (books) => {
    const found = existingNode(books, id);
    if (isStudied(found)) throw new RefusedEdit(`${nameOf(found.node)} is not archived.`);
    const { book, node, ancestors } = found;
    if (node.kind === "group" && node.children.every((child) => child.archived)) {
      throw new RefusedEdit(`everything in ${nameOf(node)} is archived. Restore a part of it, and the group comes back with that part.`);
    }
    const path = new Set([...ancestors, node].map((each) => each.id));
    const restore = (nodes: readonly TreeNode[], hiddenAbove: boolean): TreeNode[] =>
      nodes.map((each) => {
        if (!path.has(each.id)) return hiddenAbove ? { ...each, archived: true } : each;
        const restored = { ...each, archived: false };
        if (restored.kind === "concept" || each.id === id) return restored;
        return { ...restored, children: restore(restored.children, hiddenAbove || each.archived) };
      });
    return {
      book: book.source.id,
      tree: restore(book.tree, false),
      edit: { kind: "restore", node: titled(node), groups: ancestors.filter((group) => group.archived).map(titled) },
    };
  };
}

function existingNode(books: readonly BookTree[], id: NodeId): FoundNode {
  const found = findNode(books, id);
  if (found === undefined) throw new RefusedEdit(`there is no group or concept with id ${id}. Run "recall tree --all" to see every id.`);
  return found;
}

function studiedNode(books: readonly BookTree[], id: NodeId): FoundNode {
  const found = existingNode(books, id);
  if (!isStudied(found)) throw new RefusedEdit(`${nameOf(found.node)} is archived. Run "recall tree restore ${id}" to bring it back first.`);
  return found;
}

function studiedConcept(books: readonly BookTree[], id: NodeId, done: "split" | "merged"): FoundNode<ConceptNode> {
  const found = studiedNode(books, id);
  if (found.node.kind === "group") throw new RefusedEdit(`${nameOf(found.node)} is a group, and only concepts can be ${done}.`);
  return { ...found, node: found.node };
}

function groupToMoveInto(books: readonly BookTree[], target: NodeId, moving: FoundNode): GroupNode {
  const found = studiedNode(books, target);
  if (found.node.kind === "concept") {
    throw new RefusedEdit(`${nameOf(found.node)} is a concept, and only a group can hold other parts. Move into a group, or to top.`);
  }
  if (found.book !== moving.book) {
    throw new RefusedEdit(`${nameOf(found.node)} is in ${found.book.source.title}, and a part can only move within its own book.`);
  }
  if (found.node.id === moving.node.id) throw new RefusedEdit(`${nameOf(moving.node)} cannot move into itself.`);
  if (found.ancestors.some((group) => group.id === moving.node.id)) {
    throw new RefusedEdit(`${nameOf(found.node)} is inside ${nameOf(moving.node)}, so ${moving.node.title} cannot move into it.`);
  }
  return found.node;
}

function insertAmongStudied(children: readonly TreeNode[], index: number, node: TreeNode): TreeNode[] {
  const before = children.filter((child) => !child.archived)[index];
  return children.toSpliced(before === undefined ? children.length : children.indexOf(before), 0, node);
}

function placeOf(found: FoundNode): Place {
  const parent = found.ancestors.at(-1);
  const studiedSiblings = siblingsOf(found).filter((sibling) => !sibling.archived);
  return { group: parent === undefined ? null : titled(parent), position: studiedSiblings.findIndex((sibling) => sibling.id === found.node.id) };
}

function refuseRepeats(ids: readonly NodeId[]): void {
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) throw new RefusedEdit(`${repeated} is listed twice.`);
}

function titled(node: TreeNode): TitledNode {
  return { id: node.id, title: node.title };
}

function nameOf(node: TreeNode): string {
  return `${node.title} (${node.id})`;
}
