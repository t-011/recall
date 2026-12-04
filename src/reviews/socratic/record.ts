import { z } from "zod";

export const transcriptLine = z.object({ speaker: z.enum(["tutor", "student"]), text: z.string() });
export type TranscriptLine = z.infer<typeof transcriptLine>;

export const socraticRecord = z.object({ transcript: z.array(transcriptLine) });
export type SocraticRecord = z.infer<typeof socraticRecord>;

export function transcriptText(transcript: readonly TranscriptLine[]): string {
  return transcript.map((line) => `${line.speaker === "tutor" ? "Tutor" : "Student"}: ${line.text}`).join("\n\n");
}
