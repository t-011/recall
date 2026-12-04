import { startConversation } from "../../claude/conversation.js";
import { socraticRubric1 } from "../../grading/socratic-rubric-1/grader.js";
import type { ReviewKind } from "../kind.js";
import { endSession, readyToStart, tutorPrompt } from "./prompt.js";
import type { TranscriptLine } from "./record.js";

export const studentTurnLimit = 15;

export const socraticTutor: ReviewKind = {
  name: "socratic",
  grader: socraticRubric1,
  async start(material, claude, attemptId) {
    const callFor = { purpose: "tutor", attemptId } as const;
    const opening = await claude.converse(startConversation({ system: tutorPrompt(material), endTool: endSession }), readyToStart, callFor);
    let conversation = opening.conversation;
    const transcript: TranscriptLine[] = [{ speaker: "tutor", text: opening.text }];
    return {
      opening: opening.text,
      async answer(text) {
        transcript.push({ speaker: "student", text });
        const studentTurns = transcript.filter((line) => line.speaker === "student").length;
        if (studentTurns === studentTurnLimit) {
          return { text: `That was answer ${studentTurnLimit}, the most one review takes, so your grade comes next.`, finished: true };
        }
        const reply = await claude.converse(conversation, text, callFor);
        conversation = reply.conversation;
        if (reply.text !== "") transcript.push({ speaker: "tutor", text: reply.text });
        return { text: reply.text, finished: reply.endedSession };
      },
      record: () => ({ transcript: [...transcript] }),
    };
  },
};
