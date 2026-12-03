import { conceptSize } from "./concept-size.js";
import { joinedChars, spanning, type Draft, type Piece } from "./draft.js";

export function mergeSiblings(items: readonly Draft[]): Draft[] {
  const merged: Draft[] = [];
  for (const item of items) {
    const previous = merged.at(-1);
    if (isMergeable(previous) && isMergeable(item) && canMerge(previous, item)) {
      merged[merged.length - 1] = join(previous, item);
    } else {
      merged.push(item);
    }
  }
  absorbLeftovers(merged);
  return merged;
}

function isMergeable(draft: Draft | undefined): draft is Piece & { merges: true } {
  return draft?.kind === "concept" && draft.merges;
}

function canMerge(a: Piece, b: Piece): boolean {
  if (a.chars >= conceptSize.min && b.chars >= conceptSize.min) return false;
  const limit = Math.min(a.chars, b.chars) < conceptSize.scrap ? conceptSize.stretchedMax : conceptSize.max;
  return joinedChars(a, b) <= limit;
}

function absorbLeftovers(items: Draft[]): void {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!isMergeable(item) || item.chars >= conceptSize.min) continue;
    const target = [i - 1, i + 1]
      .flatMap((j) => {
        const other = items[j];
        return isMergeable(other) ? [{ j, other }] : [];
      })
      .sort((a, b) => a.other.chars - b.other.chars)
      .find(({ other }) => joinedChars(item, other) <= conceptSize.stretchedMax);
    if (target === undefined) continue;
    const left = Math.min(i, target.j);
    items.splice(left, 2, target.j < i ? join(target.other, item) : join(item, target.other));
    i = left - 1;
  }
}

export function absorbScraps(input: readonly Draft[]): Draft[] {
  const items = [...input];
  for (let i = 0; i < items.length; i++) {
    const scrap = items[i];
    if (scrap?.kind !== "concept" || scrap.chars >= conceptSize.scrap || items.length === 1) continue;
    const host = [i - 1, i + 1]
      .flatMap((j) => {
        const other = items[j];
        return other?.kind === "concept" ? [{ j, other }] : [];
      })
      .sort((a, b) => a.other.chars - b.other.chars)
      .find(({ other }) => joinedChars(scrap, other) <= conceptSize.stretchedMax);
    if (host !== undefined) {
      const chars = joinedChars(scrap, host.other);
      const joined: Piece =
        host.j < i
          ? { ...host.other, lines: spanning(host.other, scrap), chars }
          : { ...host.other, title: `${scrap.title}; ${host.other.title}`, lines: spanning(scrap, host.other), chars };
      items.splice(Math.min(i, host.j), 2, joined);
      i = Math.min(i, host.j) - 1;
      continue;
    }
    const next = items[i + 1];
    const joined = next?.kind === "group" ? prependTo(next, scrap) : undefined;
    if (joined !== undefined) {
      items.splice(i, 2, joined);
      i -= 1;
    }
  }
  return items;
}

function prependTo(draft: Draft, scrap: Piece): Draft | undefined {
  if (draft.kind === "group") {
    const [first, ...rest] = draft.children;
    const joined = prependTo(first, scrap);
    return joined === undefined ? undefined : { ...draft, children: [joined, ...rest] };
  }
  if (joinedChars(scrap, draft) > conceptSize.stretchedMax) return undefined;
  return { ...draft, lines: spanning(scrap, draft), chars: joinedChars(scrap, draft) };
}

function join(a: Piece, b: Piece): Piece {
  return {
    kind: "concept",
    title: a.holdsIntro ? a.title : `${a.title}; ${b.title}`,
    lines: spanning(a, b),
    chars: joinedChars(a, b),
    merges: true,
    holdsIntro: a.holdsIntro,
  };
}
