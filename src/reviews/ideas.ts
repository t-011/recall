import { z } from "zod";
import type { Claude } from "../claude/claude.js";
import type { Concept } from "../library/concept.js";
import type { AttemptId } from "./attempt.js";
import { conceptText } from "./concept-text.js";

export const ideaId = z.number().int().positive().brand("IdeaId");
export type IdeaId = z.infer<typeof ideaId>;

export interface Idea {
  id: IdeaId;
  text: string;
}

export const ideasPerConcept = { fewest: 3, most: 6 } as const;

const keyIdeas = z.object({ ideas: z.array(z.string().min(1)).min(ideasPerConcept.fewest).max(ideasPerConcept.most) });

const system = `You choose the key ideas a student must be able to explain to show they understand one concept from a book they have studied. A tutor will question the student about each idea, and a grader will check whether the student stated each one.

Choose ${ideasPerConcept.fewest} to ${ideasPerConcept.most} ideas, fewer for a short or narrow text, in the order the text presents them. Write each idea as one plain sentence that states a claim the text makes or a method it teaches, specific enough that a grader can tell whether a student said it. Prefer what the text explains over its examples, asides and exercises. Take every idea from the text, not from what you know elsewhere.`;

export async function findIdeas(claude: Claude, concept: Concept, attemptId: AttemptId): Promise<string[]> {
  const found = await claude.answer({ system, prompt: conceptText(concept), schema: keyIdeas }, { purpose: "ideas", attemptId });
  return found.ideas;
}

export function numberedIdeas(ideas: readonly Idea[]): string {
  return ideas.map((idea, index) => `${index + 1}. ${idea.text}`).join("\n");
}
