import { z } from "zod";
import type { LineRange } from "../sources/book.js";
import { nodeId, type NodeId } from "./ids.js";
import type { Source } from "./source.js";

export type TreeNode =
  | { kind: "group"; id: NodeId; title: string; archived: boolean; children: TreeNode[] }
  | { kind: "concept"; id: NodeId; title: string; archived: boolean; spans: LineRange[] };

export type GroupNode = Extract<TreeNode, { kind: "group" }>;
export type ConceptNode = Extract<TreeNode, { kind: "concept" }>;

export interface BookTree {
  source: Source;
  lineCount: number;
  tree: TreeNode[];
}

export interface FoundNode<Node extends TreeNode = TreeNode> {
  book: BookTree;
  node: Node;
  ancestors: GroupNode[];
}

export const lineRange = z.object({ first: z.number().int().nonnegative(), last: z.number().int().nonnegative() });

export const treeNode: z.ZodType<TreeNode> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("group"), id: nodeId, title: z.string(), archived: z.boolean(), children: z.array(treeNode) }),
    z.object({ kind: z.literal("concept"), id: nodeId, title: z.string(), archived: z.boolean(), spans: z.array(lineRange) }),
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

export function studiedTree(nodes: readonly TreeNode[]): TreeNode[] {
  return nodes
    .filter((node) => !node.archived)
    .map((node) => (node.kind === "group" ? { ...node, children: studiedTree(node.children) } : node));
}

export function findNode(books: readonly BookTree[], id: NodeId): FoundNode | undefined {
  const search = (nodes: readonly TreeNode[], ancestors: GroupNode[]): Omit<FoundNode, "book"> | undefined => {
    for (const node of nodes) {
      if (node.id === id) return { node, ancestors };
      const inside = node.kind === "group" ? search(node.children, [...ancestors, node]) : undefined;
      if (inside !== undefined) return inside;
    }
    return undefined;
  };
  for (const book of books) {
    const found = search(book.tree, []);
    if (found !== undefined) return { book, ...found };
  }
  return undefined;
}

export function isStudied({ node, ancestors }: FoundNode): boolean {
  return !node.archived && ancestors.every((group) => !group.archived);
}

export function siblingsOf({ book, ancestors }: FoundNode): TreeNode[] {
  return ancestors.at(-1)?.children ?? book.tree;
}

export function replaceNode(nodes: readonly TreeNode[], id: NodeId, replace: (node: TreeNode) => TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) => {
    if (node.id === id) return replace(node);
    return node.kind === "group" ? [{ ...node, children: replaceNode(node.children, id, replace) }] : [node];
  });
}

export function markArchived(nodes: readonly TreeNode[], id: NodeId): TreeNode[] {
  return replaceNode(nodes, id, (node) => [{ ...node, archived: true }]);
}

export function archiveEmptiedGroups(nodes: readonly TreeNode[]): { tree: TreeNode[]; emptied: GroupNode[] } {
  const emptied: GroupNode[] = [];
  const sweep = (level: readonly TreeNode[]): TreeNode[] =>
    level.map((node) => {
      if (node.kind === "concept" || node.archived) return node;
      const group = { ...node, children: sweep(node.children) };
      if (group.children.some((child) => !child.archived)) return group;
      emptied.push(group);
      return { ...group, archived: true };
    });
  return { tree: sweep(nodes), emptied };
}
