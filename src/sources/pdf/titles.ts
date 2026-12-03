const frontOrBackMatter =
  /^(?:cover|back cover|copyright|(?:table of )?contents|title page|list of (?:figures|tables|listings)|references|about this book|colophon|index|bibliography|answers to exercises|appendix \S+ .*references)$/;
const frontMatterOpening = /^(?:preface|foreword|dedications?|acknowledg\p{L}*|about the authors?|contributors|license)(?: |$)/u;
const backMatterAtTopLevelOnly = /^glossary$/;

const chapterLabel = String.raw`(?:chapter|part|appendix) (?:\d+|[ivxlcdm]+|[a-z])`;
const wholeChapterLabel = new RegExp(`^${chapterLabel}$`);
const leadingChapterLabel = new RegExp(`^${chapterLabel} `);
const titleNamingChapter = new RegExp(`^${chapterLabel}(?: |$)`);
const headingNumber = new RegExp(String.raw`^(?:${chapterLabel}|\d+(?: \d+)*|[a-z](?: \d+)+)$`);
export const leadingNumbering = new RegExp(String.raw`^(?:\d+ |${chapterLabel} )+`);

export function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function isFrontOrBackMatter(normalized: string): boolean {
  return frontOrBackMatter.test(normalized) || frontMatterOpening.test(normalized);
}

export function isTopLevelBackMatter(normalized: string): boolean {
  return backMatterAtTopLevelOnly.test(normalized);
}

export function isChapterLabel(normalized: string): boolean {
  return wholeChapterLabel.test(normalized);
}

export function namesChapter(normalized: string): boolean {
  return titleNamingChapter.test(normalized);
}

export function titleForms(title: string): string[] {
  const full = normalize(title);
  const withoutChapterLabel = full.replace(leadingChapterLabel, "");
  return [...new Set([full, withoutChapterLabel])].filter((form) => form !== "");
}

export function matchesTitle(normalizedLine: string, title: string): boolean {
  if (normalizedLine === title) return true;
  return normalizedLine.endsWith(` ${title}`) && headingNumber.test(normalizedLine.slice(0, -title.length - 1));
}
