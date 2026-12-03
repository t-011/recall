import { z } from "zod";
import type { LineRange } from "../sources/book.js";
import { nodeId, type NodeId } from "./ids.js";

export type TreeNode =
  | { kind: "group"; id: NodeId; title: string; children: TreeNode[] }
  | { kind: "concept"; id: NodeId; title: string; spans: LineRange[] };

const lineRange = z.object({ first: z.number().int().nonnegative(), last: z.number().int().nonnegative() });

export const treeNode: z.ZodType<TreeNode> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("group"), id: nodeId, title: z.string(), children: z.array(treeNode) }),
    z.object({ kind: z.literal("concept"), id: nodeId, title: z.string(), spans: z.array(lineRange) }),
  ]),
);

type Countable = { kind: "concept" } | { kind: "group"; children: readonly Countable[] };

export function countNodes(nodes: readonly Countable[]): { concepts: number; groups: number } {
  return nodes.reduce(
    (total, node) => {
      if (node.kind === "concept") return { ...total, concepts: total.concepts + 1 };
      const inside = countNodes(node.children);
      return { concepts: total.concepts + inside.concepts, groups: total.groups + 1 + inside.groups };
    },
    { concepts: 0, groups: 0 },
  );
}
