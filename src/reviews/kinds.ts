import type { ReviewKind } from "./kind.js";
import { socraticTutor } from "./socratic/kind.js";

export const reviewKinds: readonly [ReviewKind, ...ReviewKind[]] = [socraticTutor];
