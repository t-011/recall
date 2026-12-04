import { z } from "zod";
import { socraticRubric1 } from "../../grading/socratic-rubric-1/grader.js";
import type { ReviewKind } from "../kind.js";
import { sessionSoFar, tutorPrompt } from "./prompt.js";
import type { TranscriptLine } from "./record.js";

export const studentTurnLimit = 15;

const tutorTurn = z.object({ reply: z.string(), finished: z.boolean() });

export const socraticTutor: ReviewKind = {
  name: "socratic",
  grader: socraticRubric1,
  async start(material, claude) {
    const system = tutorPrompt(material);
    const transcript: TranscriptLine[] = [];
    const askTutor = async () => {
      const turn = await claude.answer({ system, prompt: sessionSoFar(transcript), schema: tutorTurn });
      if (turn.reply !== "") transcript.push({ speaker: "tutor", text: turn.reply });
      return turn;
    };
    const opening = await askTutor();
    return {
      opening: opening.reply,
      async answer(text) {
        transcript.push({ speaker: "student", text });
        const studentTurns = transcript.filter((line) => line.speaker === "student").length;
        if (studentTurns === studentTurnLimit) {
          return { text: `That was answer ${studentTurnLimit}, the most one review takes, so your grade comes next.`, finished: true };
        }
        const turn = await askTutor();
        return { text: turn.reply, finished: turn.finished };
      },
      record: () => ({ transcript: [...transcript] }),
    };
  },
};
