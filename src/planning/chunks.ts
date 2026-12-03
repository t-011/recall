import { conceptSize } from "./concept-size.js";

const sentenceEnd = /[.?!:]$/;

export function chunkStarts(lines: readonly string[], chars: number): number[] {
  const count = Math.ceil(chars / conceptSize.max);
  const size = chars / count;
  const cuts: { start: number; end: number; endsSentence: boolean }[] = [];
  let end = -1;
  for (const [i, line] of lines.slice(0, -1).entries()) {
    end += line.length + 1;
    cuts.push({ start: i + 1, end, endsSentence: sentenceEnd.test(line) });
  }
  const starts = [0];
  for (let k = 1; k < count; k++) {
    const ideal = k * size;
    const open = cuts.filter((cut) => cut.start > (starts.at(-1) ?? 0));
    const nearSentenceEnds = open.filter((cut) => cut.endsSentence && Math.abs(cut.end - ideal) <= size / 8);
    const [best] = (nearSentenceEnds.length > 0 ? nearSentenceEnds : open).sort((a, b) => Math.abs(a.end - ideal) - Math.abs(b.end - ideal));
    if (best !== undefined) starts.push(best.start);
  }
  return starts;
}
