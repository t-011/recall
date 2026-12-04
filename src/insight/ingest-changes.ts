import type { TreeEdit } from "../library/edits.js";
import type { NodeId } from "../library/ids.js";
import { type BookTree, findNode, type TreeNode } from "../library/tree.js";

export const changeKinds = ["renamed", "split", "merged", "archived"] as const;
export type ChangeKind = (typeof changeKinds)[number];

export interface IngestChanges {
  ingested: number;
  changed: number;
  byKind: Record<ChangeKind, number>;
  added: number;
}

interface Change {
  kind: ChangeKind;
  concept: NodeId;
}

export function ingestChanges(book: BookTree, edits: readonly TreeEdit[]): IngestChanges {
  const ingested = new Set(edits.flatMap((edit) => (edit.kind === "ingest" ? conceptsIn(edit.tree) : [])));
  const changes = edits.flatMap((edit) => changesBy(edit, book)).filter((change) => ingested.has(change.concept));
  const distinct = (kept: readonly Change[]) => new Set(kept.map((change) => change.concept)).size;
  return {
    ingested: ingested.size,
    changed: distinct(changes),
    byKind: {
      renamed: distinct(changes.filter((change) => change.kind === "renamed")),
      split: distinct(changes.filter((change) => change.kind === "split")),
      merged: distinct(changes.filter((change) => change.kind === "merged")),
      archived: distinct(changes.filter((change) => change.kind === "archived")),
    },
    added: edits.filter((edit) => edit.kind === "add").length,
  };
}

function changesBy(edit: TreeEdit, book: BookTree): Change[] {
  switch (edit.kind) {
    case "rename":
      return [{ kind: "renamed", concept: edit.node }];
    case "split":
      return [{ kind: "split", concept: edit.concept.id }];
    case "merge":
      return edit.concepts.map((concept) => ({ kind: "merged", concept: concept.id }));
    case "archive": {
      const archived = findNode([book], edit.node.id)?.node;
      return conceptsIn(archived === undefined ? [] : [archived]).map((concept) => ({ kind: "archived", concept }));
    }
    default:
      return [];
  }
}

function conceptsIn(nodes: readonly TreeNode[]): NodeId[] {
  return nodes.flatMap((node) => (node.kind === "concept" ? [node.id] : conceptsIn(node.children)));
}
