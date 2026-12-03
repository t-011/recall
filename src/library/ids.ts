import { z } from "zod";

export const sourceId = z.number().int().positive().brand("SourceId");
export type SourceId = z.infer<typeof sourceId>;

export const nodeId = z.number().int().positive().brand("NodeId");
export type NodeId = z.infer<typeof nodeId>;
