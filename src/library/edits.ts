import { z } from "zod";
import { nodeId, type NodeId } from "./ids.js";
import { lineRange, treeNode } from "./tree.js";

export const titledNode = z.object({ id: nodeId, title: z.string() });
export type TitledNode = z.infer<typeof titledNode>;

const place = z.object({ group: titledNode.nullable(), position: z.number().int().nonnegative() });
export type Place = z.infer<typeof place>;

const handEdit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("rename"), node: nodeId, from: z.string(), to: z.string() }),
  z.object({ kind: z.literal("move"), node: titledNode, from: place, to: place, emptied: z.array(titledNode) }),
  z.object({ kind: z.literal("group"), group: titledNode, members: z.array(titledNode), at: place }),
  z.object({ kind: z.literal("add"), concept: titledNode, lines: lineRange }),
  z.object({ kind: z.literal("split"), concept: titledNode, atLine: z.number().int().nonnegative(), into: z.tuple([titledNode, titledNode]) }),
  z.object({ kind: z.literal("merge"), concepts: z.array(titledNode), into: titledNode, emptied: z.array(titledNode) }),
  z.object({ kind: z.literal("archive"), node: titledNode, emptied: z.array(titledNode) }),
  z.object({ kind: z.literal("restore"), node: titledNode, groups: z.array(titledNode) }),
]);

export type HandEdit = z.infer<typeof handEdit>;

export const treeEdit = z.discriminatedUnion("kind", [z.object({ kind: z.literal("ingest"), tree: z.array(treeNode) }), handEdit]);

export type TreeEdit = z.infer<typeof treeEdit>;

export function lineageOf(edit: HandEdit): [ancestor: NodeId, descendant: NodeId][] {
  switch (edit.kind) {
    case "split":
      return edit.into.map((half) => [edit.concept.id, half.id]);
    case "merge":
      return edit.concepts.map((concept) => [concept.id, edit.into.id]);
    default:
      return [];
  }
}

export function newNodesOf(edit: HandEdit): TitledNode[] {
  switch (edit.kind) {
    case "group":
      return [edit.group];
    case "add":
      return [edit.concept];
    case "split":
      return edit.into;
    case "merge":
      return [edit.into];
    default:
      return [];
  }
}
