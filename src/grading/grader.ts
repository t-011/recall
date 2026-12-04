import { z } from "zod";
import type { Claude } from "../claude/claude.js";
import type { AttemptId } from "../reviews/attempt.js";
import type { Idea } from "../reviews/ideas.js";
import type { Json, Material } from "../reviews/kind.js";
import type { Rating } from "./rating.js";

export const ideaScore = z.enum(["recalled", "prompted", "missed"]);
export type IdeaScore = z.infer<typeof ideaScore>;

export interface ScoredIdea extends Idea {
  score: IdeaScore;
}

export interface ProposedGrade {
  rating: Rating;
  feedback: string;
  ideas: ScoredIdea[];
}

export interface Evidence extends Material {
  record: Json;
}

export interface Grader {
  name: string;
  grade(evidence: Evidence, claude: Claude, attemptId: AttemptId): Promise<ProposedGrade>;
}
