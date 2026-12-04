import type { Claude } from "../claude/claude.js";
import type { Grader } from "../grading/grader.js";
import type { Concept } from "../library/concept.js";
import type { AttemptId } from "./attempt.js";
import type { Idea } from "./ideas.js";

export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export interface Material {
  concept: Concept;
  ideas: readonly Idea[];
}

export interface Said {
  text: string;
  finished: boolean;
}

export interface Session {
  readonly opening: string;
  answer(text: string): Promise<Said>;
  record(): Json;
}

export interface ReviewKind {
  name: string;
  grader: Grader;
  start(material: Material, claude: Claude, attemptId: AttemptId): Promise<Session>;
}
