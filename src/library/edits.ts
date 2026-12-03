import { z } from "zod";
import { treeNode } from "./tree.js";

export const treeEdit = z.discriminatedUnion("kind", [z.object({ kind: z.literal("ingest"), tree: z.array(treeNode) })]);

export type TreeEdit = z.infer<typeof treeEdit>;
