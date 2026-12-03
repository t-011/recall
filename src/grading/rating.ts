import { z } from "zod";

export const rating = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export type Rating = z.infer<typeof rating>;

export const ratingNames = { 1: "Again", 2: "Hard", 3: "Good", 4: "Easy" } as const satisfies Record<Rating, string>;
