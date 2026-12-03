import { default_w } from "ts-fsrs";
import { z } from "zod";

export const fsrsWeights = z.array(z.number().finite()).length(21).readonly().brand("FsrsWeights");
export type FsrsWeights = z.infer<typeof fsrsWeights>;

export const defaultWeights = fsrsWeights.parse(default_w);

export type CurrentWeights = { kind: "default"; weights: FsrsWeights } | { kind: "tuned"; weights: FsrsWeights; reviewCount: number };
