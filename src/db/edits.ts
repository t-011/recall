import { z } from "zod";
import { type HandEdit, lineageOf, treeEdit, type TreeEdit } from "../library/edits.js";
import { nodeId, type NodeId, type SourceId } from "../library/ids.js";
import type { TreeEditor } from "../library/reshape.js";
import type { TreeNode } from "../library/tree.js";
import { readBookTrees } from "./library.js";
import type { Db } from "./open.js";

export interface LoggedEdit {
  at: Date;
  edit: TreeEdit;
}

interface PlacedNode {
  node: TreeNode;
  parent: NodeId | null;
  position: number;
}

const loggedEditRow = z.object({
  at: z.number().int().transform((ms) => new Date(ms)),
  edit: z
    .string()
    .transform((text): unknown => JSON.parse(text))
    .pipe(treeEdit),
});

export function editTree(db: Db, at: Date, editor: TreeEditor): HandEdit {
  const firstFreeId = db.prepare("select coalesce(max(id), 0) + 1 from node").pluck();
  const insertLineage = db.prepare("insert into lineage (ancestor_id, descendant_id) values (?, ?)");
  const insertEdit = db.prepare("insert into tree_edit (at, source_id, edit) values (?, ?, ?)");
  return db
    .transaction(() => {
      const books = readBookTrees(db);
      const { book, tree, edit } = editor(books, nodeId.parse(firstFreeId.get()));
      saveTree(db, book, books.find((each) => each.source.id === book)?.tree ?? [], tree, at);
      for (const [ancestor, descendant] of lineageOf(edit)) insertLineage.run(ancestor, descendant);
      insertEdit.run(at.getTime(), book, JSON.stringify(edit));
      return edit;
    })
    .immediate();
}

export function readTreeEdits(db: Db, source: SourceId): LoggedEdit[] {
  return z.array(loggedEditRow).parse(db.prepare("select at, edit from tree_edit where source_id = ? order by at desc, id desc").all(source));
}

function saveTree(db: Db, book: SourceId, before: readonly TreeNode[], after: readonly TreeNode[], at: Date): void {
  const insertNode = db.prepare("insert into node (id, source_id, parent_id, position, kind, title, archived_at) values (?, ?, ?, ?, ?, ?, ?)");
  const insertSpan = db.prepare("insert into span (node_id, position, first_line, last_line) values (?, ?, ?, ?)");
  const updatePlace = db.prepare("update node set parent_id = ?, position = ?, title = ? where id = ?");
  const updateArchived = db.prepare("update node set archived_at = ? where id = ?");
  const archivedAt = (node: TreeNode) => (node.archived ? at.getTime() : null);
  const saved = new Map(placedNodes(before).map((placed) => [placed.node.id, placed]));
  for (const { node, parent, position } of placedNodes(after)) {
    const old = saved.get(node.id);
    if (old === undefined) {
      insertNode.run(node.id, book, parent, position, node.kind, node.title, archivedAt(node));
      if (node.kind === "concept") node.spans.forEach((span, index) => insertSpan.run(node.id, index, span.first, span.last));
      continue;
    }
    if (old.parent !== parent || old.position !== position || old.node.title !== node.title) updatePlace.run(parent, position, node.title, node.id);
    if (old.node.archived !== node.archived) updateArchived.run(archivedAt(node), node.id);
  }
}

function placedNodes(nodes: readonly TreeNode[], parent: NodeId | null = null): PlacedNode[] {
  return nodes.flatMap((node, position) => [{ node, parent, position }, ...(node.kind === "group" ? placedNodes(node.children, node.id) : [])]);
}
