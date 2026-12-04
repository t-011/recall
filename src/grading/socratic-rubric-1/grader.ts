import { z } from "zod";
import { type Idea, numberedIdeas } from "../../reviews/ideas.js";
import { conceptText } from "../../reviews/concept-text.js";
import { socraticRecord, type TranscriptLine } from "../../reviews/socratic/record.js";
import { type Grader, ideaScore } from "../grader.js";
import { ratingFor, scoringRubric } from "./rubric.js";

export const socraticRubric1: Grader = {
  name: "socratic-rubric-1",
  async grade({ concept, ideas, record }, claude, attemptId) {
    const { transcript } = socraticRecord.parse(record);
    const prompt = [conceptText(concept), "Key ideas:", numberedIdeas(ideas), "Transcript:", transcriptText(transcript)].join("\n\n");
    const verdict = await claude.answer({ system: scoringRubric, prompt, schema: verdictFor(ideas) }, { purpose: "grader", attemptId });
    const scored = ideas.map((idea, index) => ({ ...idea, score: ideaScore.parse(verdict.ideas[ideaKey(index)]) }));
    return { rating: ratingFor(scored.map((each) => each.score)), feedback: verdict.feedback, ideas: scored };
  },
};

function verdictFor(ideas: readonly Idea[]) {
  const scores = Object.fromEntries(ideas.map((idea, index) => [ideaKey(index), ideaScore.describe(idea.text)]));
  return z.object({ ideas: z.object(scores), feedback: z.string() });
}

function ideaKey(index: number): string {
  return `idea_${index + 1}`;
}

function transcriptText(transcript: readonly TranscriptLine[]): string {
  return transcript.map((line) => `${line.speaker === "tutor" ? "Tutor" : "Student"}: ${line.text}`).join("\n\n");
}
