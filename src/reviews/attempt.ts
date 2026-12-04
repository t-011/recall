import { z } from "zod";

export const attemptId = z.number().int().positive().brand("AttemptId");
export type AttemptId = z.infer<typeof attemptId>;

export const attemptOutcome = z.enum(["finished", "capped", "quit", "failed"]);
export type AttemptOutcome = z.infer<typeof attemptOutcome>;
