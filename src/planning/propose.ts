import type { Book, LineRange, Section } from "../sources/book.js";
import { chunkStarts } from "./chunks.js";
import { conceptSize } from "./concept-size.js";
import type { Draft, Piece } from "./draft.js";
import { absorbScraps, mergeSiblings } from "./merging.js";
import type { ProposedNode } from "./proposal.js";

export function proposeConcepts(book: Book): ProposedNode[] {
  const charsBefore = [0];
  for (const line of book.lines) charsBefore.push((charsBefore.at(-1) ?? 0) + line.text.length + 1);
  const charsIn = (lines: LineRange) => (charsBefore[lines.last + 1] ?? 0) - (charsBefore[lines.first] ?? 0) - 1;

  const piece = (lines: LineRange, title: string, merges: boolean, holdsIntro: boolean): Piece => ({
    kind: "concept",
    title,
    lines,
    chars: charsIn(lines),
    merges,
    holdsIntro,
  });

  const ownText = (lines: LineRange, title: string, holdsIntro: boolean): Piece[] => {
    if (lines.last < lines.first) return [];
    const own = piece(lines, title, true, holdsIntro);
    if (own.chars <= conceptSize.stretchedMax) return [own];
    const texts = book.lines.slice(lines.first, lines.last + 1).map((line) => line.text);
    const starts = chunkStarts(texts, own.chars).map((start) => lines.first + start);
    if (starts.length === 1) return [own];
    return starts.map((first, k) =>
      piece({ first, last: (starts[k + 1] ?? lines.last + 1) - 1 }, `${title} (${k + 1} of ${starts.length})`, false, false),
    );
  };

  const planLeaf = (section: Section): Draft[] => {
    const own = ownText(section.lines, section.title, false);
    const [first, second, ...rest] = own;
    if (first === undefined || second === undefined) return own;
    return [{ kind: "group", title: section.title, children: [first, second, ...rest] }];
  };

  const planSection = (section: Section): Draft[] => {
    const [firstChild] = section.children;
    if (firstChild === undefined) return planLeaf(section);
    const whole = piece(section.lines, section.title, false, false);
    if (whole.chars <= conceptSize.max) return [whole];
    const intro = ownText({ first: section.lines.first, last: firstChild.lines.first - 1 }, section.title, true);
    const [first, ...rest] = absorbScraps(mergeSiblings([...intro, ...section.children.flatMap(planSection)]));
    if (first === undefined) return [];
    if (rest.length === 0 && first.kind === "concept") return [{ ...first, title: section.title, merges: false }];
    return [{ kind: "group", title: section.title, children: [first, ...rest] }];
  };

  return absorbScraps(mergeSiblings(book.sections.flatMap(planSection))).map(toProposed);
}

function toProposed(draft: Draft): ProposedNode {
  if (draft.kind === "concept") return { kind: "concept", title: draft.title, lines: draft.lines };
  const [first, ...rest] = draft.children;
  return { kind: "group", title: draft.title, children: [toProposed(first), ...rest.map(toProposed)] };
}
