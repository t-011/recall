import { describe, expect, it } from "vitest";
import { linesIn, printedPages, type Book, type PageRange, type PrintedPages, type Section } from "../../../src/sources/book.js";
import { bookFromPdf } from "../../../src/sources/pdf/book.js";
import type { Bookmark, PdfDocument } from "../../../src/sources/pdf/document.js";
import { plainLines, plainTextOfAbout, aboutSevenThousandChars } from "../../support/prose.js";

const long = aboutSevenThousandChars;
const lines = plainLines;

function bookmark(title: string, page: number, children: Bookmark[] = []): Bookmark {
  return { title, page, children };
}

function pdf(pages: string[][], bookmarks: Bookmark[], labels: string[] | null = null): PdfDocument {
  return { title: null, pages, labels, bookmarks };
}

function read(document: PdfDocument): Book {
  const result = bookFromPdf(document);
  if (result.kind !== "read") throw new Error(`expected a book, got: ${result.reason}`);
  return result.book;
}

function everySection(sections: Section[]): Section[] {
  return sections.flatMap((section) => [section, ...everySection(section.children)]);
}

function sectionTitled(book: Book, title: string): Section {
  const found = everySection(book.sections).find((section) => section.title === title);
  if (found === undefined) throw new Error(`no section titled ${title}`);
  return found;
}

function textOf(book: Book, title: string): string[] {
  return linesIn(book.lines, sectionTitled(book, title).lines).map((line) => line.text);
}

function pdfPagesOf(book: Book, title: string): PageRange {
  const sectionLines = linesIn(book.lines, sectionTitled(book, title).lines);
  return { first: sectionLines[0]?.pages?.first ?? -1, last: sectionLines.at(-1)?.pages?.last ?? -1 };
}

function printedPagesOf(book: Book, title: string): PrintedPages | null {
  return printedPages(linesIn(book.lines, sectionTitled(book, title).lines), (page) => book.pageLabels?.[page]);
}

type Outline = string | [string, Outline[]];
function outlineOf(sections: Section[]): Outline[] {
  return sections.map((section) => (section.children.length === 0 ? section.title : [section.title, outlineOf(section.children)]));
}

interface Layout {
  title: string;
  chars: number;
  startsPage?: boolean;
  children?: Layout[];
}

function laidOutAt45LinesAPage(layouts: Layout[]): PdfDocument {
  const all: string[] = [];
  let seed = 1;
  const place = (layout: Layout): Bookmark => {
    if (layout.startsPage === true) while (all.length % 45 !== 0) all.push("");
    const page = Math.floor(all.length / 45);
    const body = plainTextOfAbout(layout.chars, seed);
    seed++;
    all.push(layout.title, ...body);
    return bookmark(layout.title, page, (layout.children ?? []).map(place));
  };
  const bookmarks = layouts.map(place);
  const pages: string[][] = [];
  for (let i = 0; i < all.length; i += 45) pages.push(all.slice(i, i + 45).filter((line) => line !== ""));
  return pdf(pages, bookmarks);
}

describe("sections", () => {
  it("lie end to end over the book's lines, each covering its whole subtree", () => {
    const [arrays, growth, lists] = [lines(3, 2), lines(3, 3), lines(3, 4)];
    const book = read(
      pdf(
        [["Contents", ...lines(3, 1)], ["Chapter 1", "Arrays", ...arrays, "1.1 Growth", ...growth], ["Chapter 2", "Lists", ...lists], ["Index", "array, one"]],
        [bookmark("Contents", 0), bookmark("Arrays", 1, [bookmark("Growth", 1)]), bookmark("Lists", 2), bookmark("Index", 3)],
      ),
    );
    expect(book.lines.map((line) => line.text)).toEqual(["Chapter 1", "Arrays", ...arrays, "1.1 Growth", ...growth, "Chapter 2", "Lists", ...lists]);
    expect(book.sections).toEqual([
      { title: "Arrays", lines: { first: 0, last: 8 }, children: [{ title: "Growth", lines: { first: 5, last: 8 }, children: [] }] },
      { title: "Lists", lines: { first: 9, last: 13 }, children: [] },
    ]);
  });
});

describe("anchoring", () => {
  it("anchors a bookmark that points one page early at its title line", () => {
    const [a, b, c, d] = [long(1), lines(3, 2), lines(3, 3), long(4)];
    const book = read(
      pdf(
        [["Getting Started", ...a], [...b], [...c, "Second Steps", ...d], ["Third Steps", ...long(5)]],
        [bookmark("Getting Started", 0), bookmark("Second Steps", 1), bookmark("Third Steps", 3)],
      ),
    );
    expect(textOf(book, "Second Steps")).toEqual(["Second Steps", ...d]);
    expect(pdfPagesOf(book, "Second Steps").first).toBe(2);
    expect(textOf(book, "Getting Started")).toEqual(["Getting Started", ...a, ...b, ...c]);
    expect(pdfPagesOf(book, "Getting Started").last).toBe(2);
  });

  it("matches a heading that carries a section number the outline leaves out", () => {
    const body = long(2);
    const book = read(
      pdf(
        [["1.1 What is a program?", ...long(1), "1.2 Running Python", ...body], ["1.3 The first program", ...long(3)]],
        [bookmark("What is a program?", 0), bookmark("Running Python", 0), bookmark("The first program", 1)],
      ),
    );
    expect(textOf(book, "Running Python")).toEqual(["1.2 Running Python", ...body]);
  });

  it("splits two sections on one page at the heading line", () => {
    const [a, b] = [long(1), long(2)];
    const book = read(
      pdf(
        [["Getting Started", ...long(3)], ["Second Steps", ...a, "Third Steps", ...b], ["Fourth Steps", ...long(4)]],
        [bookmark("Getting Started", 0), bookmark("Second Steps", 1), bookmark("Third Steps", 1), bookmark("Fourth Steps", 2)],
      ),
    );
    expect(textOf(book, "Second Steps")).toEqual(["Second Steps", ...a]);
    expect(textOf(book, "Third Steps")).toEqual(["Third Steps", ...b]);
  });

  it("keeps a Chapter N line with its own chapter", () => {
    const first = long(1);
    const book = read(
      pdf(
        [["Chapter 1", "Getting Started", ...first], ["Chapter 2", "Second Steps", ...long(2)], ["Chapter 3", "Third Steps", ...long(3)]],
        [bookmark("Getting Started", 0), bookmark("Second Steps", 1), bookmark("Third Steps", 2)],
      ),
    );
    expect(textOf(book, "Getting Started")).toEqual(["Chapter 1", "Getting Started", ...first]);
    expect(textOf(book, "Second Steps").slice(0, 2)).toEqual(["Chapter 2", "Second Steps"]);
  });

  it("matches a title that wraps onto a second line", () => {
    const book = read(
      pdf(
        [
          ["Chapter 1", "The way of the program", ...long(1)],
          [...lines(2, 2), "Chapter 2", "Variables, expressions and", "statements", ...long(3)],
          ["Chapter 3", "Functions", ...long(4)],
        ],
        [bookmark("The way of the program", 0), bookmark("Variables, expressions and statements", 1), bookmark("Functions", 2)],
      ),
    );
    expect(textOf(book, "Variables, expressions and statements").slice(0, 3)).toEqual(["Chapter 2", "Variables, expressions and", "statements"]);
    expect(textOf(book, "The way of the program").at(-1)).toBe(lines(2, 2)[1]);
  });

  it("starts a Chapter N bookmark at the top of the page that prints its title", () => {
    const [opener, body] = [lines(2, 3), long(4)];
    const book = read(
      pdf(
        [["Basics", ...long(1)], lines(3, 2), ["In this chapter", ...opener, "quicksort", ...body], ["Trees", ...long(5)]],
        [bookmark("Chapter 1 Basics", 0), bookmark("Chapter 2 Quicksort", 1), bookmark("Chapter 3 Trees", 3)],
      ),
    );
    expect(textOf(book, "Chapter 2 Quicksort")).toEqual(["In this chapter", ...opener, "quicksort", ...body]);
    expect(textOf(book, "Chapter 1 Basics").at(-1)).toBe(lines(3, 2)[2]);
  });

  it("starts at the top of the destination page when the title is not printed", () => {
    const opener = long(2);
    const book = read(
      pdf(
        [["Getting Started", ...long(1)], opener, ["Third Steps", ...long(3)]],
        [bookmark("Getting Started", 0), bookmark("Chapter 2 Pictures Only", 1), bookmark("Third Steps", 2)],
      ),
    );
    expect(textOf(book, "Chapter 2 Pictures Only")).toEqual(opener);
  });

  it("starts a nested Chapter N bookmark with sections at the top of the page that prints its title", () => {
    const opener = lines(2, 2);
    const book = read(
      pdf(
        [
          ["Part One", ...long(1)],
          ["In this chapter", ...opener, "Quicksort", ...long(3), "Partitioning", ...long(4)],
          ["Chapter 3", "Merge Sort", ...long(5), "Merging", ...long(6)],
        ],
        [
          bookmark("Part One", 0, [
            bookmark("Chapter 2 Quicksort", 1, [bookmark("Partitioning", 1)]),
            bookmark("Chapter 3 Merge Sort", 2, [bookmark("Merging", 2)]),
          ]),
        ],
      ),
    );
    expect(textOf(book, "Chapter 2 Quicksort").slice(0, 4)).toEqual(["In this chapter", ...opener, "Quicksort"]);
    expect(textOf(book, "Chapter 3 Merge Sort").slice(0, 2)).toEqual(["Chapter 3", "Merge Sort"]);
  });

  it("starts a nested bookmark without sections at its heading line, even when it is labelled like a Part", () => {
    const book = read(
      laidOutAt45LinesAPage([
        {
          title: "Chapter 5 Trees",
          chars: 500,
          startsPage: true,
          children: [
            { title: "Part 1 Adding nodes", chars: 12000 },
            { title: "Part 2 Deleting nodes", chars: 12000 },
          ],
        },
        { title: "Chapter 6 Heaps", chars: 9000, startsPage: true },
      ]),
    );
    expect(textOf(book, "Part 2 Deleting nodes")[0]).toBe("Part 2 Deleting nodes");
    expect(pdfPagesOf(book, "Part 2 Deleting nodes").first).toBe(pdfPagesOf(book, "Part 1 Adding nodes").last);
  });
});

describe("front and back matter", () => {
  it("drops front and back matter", () => {
    const lists = long(6);
    const book = read(
      pdf(
        [
          ["Cover art"],
          ["Contents", ...lines(3, 1)],
          ["Preface", ...lines(3, 2)],
          ["Acknowledgments", ...lines(3, 3)],
          ["Arrays", ...long(4)],
          ["Lists", ...lists],
          ["Trees", ...long(5)],
          ["Appendix A. Term References", ...lines(3, 7)],
          ["Index", "array, four", "list, five"],
        ],
        [
          bookmark("Cover", 0),
          bookmark("Contents", 1),
          bookmark("Preface", 2, [bookmark("Acknowledgments", 3)]),
          bookmark("Arrays", 4),
          bookmark("Lists", 5),
          bookmark("Trees", 6),
          bookmark("Appendix A. Term References", 7),
          bookmark("Index", 8),
        ],
      ),
    );
    expect(outlineOf(book.sections)).toEqual(["Arrays", "Lists", "Trees"]);
    expect(textOf(book, "Lists")).toEqual(["Lists", ...lists]);
  });

  it("drops front matter whose title starts with a front-matter word", () => {
    const front = ["Preface by Scott Chacon", "Foreword to the Second Edition", "Dedications", "Acknowledgements", "About the Author", "Contributors", "License"];
    const chapters = ["Arrays", "Lists", "Trees"];
    const all = [...front, ...chapters];
    const book = read(
      pdf(
        all.map((title, i) => [title, ...long(i + 1)]),
        all.map((title, i) => bookmark(title, i)),
      ),
    );
    expect(outlineOf(book.sections)).toEqual(chapters);
  });

  it("drops a title page, lists of figures, tables and listings, and references", () => {
    const chapters = ["Arrays", "Lists", "Trees"];
    const all = ["Title Page", "List of Figures", "List of Tables", "List of Listings", ...chapters, "References"];
    const book = read(
      pdf(
        all.map((title, i) => [title, ...long(i + 1)]),
        all.map((title, i) => bookmark(title, i)),
      ),
    );
    expect(outlineOf(book.sections)).toEqual(chapters);
  });

  it("drops a top-level glossary but keeps a chapter's glossary section", () => {
    const book = read(
      laidOutAt45LinesAPage([
        {
          title: "Arrays",
          chars: 500,
          children: [
            { title: "Array Basics", chars: 12000 },
            { title: "Glossary", chars: 12000 },
          ],
        },
        { title: "Lists", chars: 9000 },
        { title: "Glossary", chars: 9000 },
      ]),
    );
    expect(outlineOf(book.sections)).toEqual([["Arrays", ["Array Basics", "Glossary"]], "Lists"]);
  });

  it("keeps chapters whose titles start with index, contents or references", () => {
    const chapters = ["Index Structures", "Contents of a Commit", "References and Pointers"];
    const book = read(
      pdf(
        chapters.map((title, i) => [title, ...long(i + 1)]),
        chapters.map((title, i) => bookmark(title, i)),
      ),
    );
    expect(outlineOf(book.sections)).toEqual(chapters);
  });

  it("drops top-level pages labelled in roman numerals before the first chapter", () => {
    const book = read(
      pdf(
        [["Pro Git"], ["Contents", ...lines(3, 1)], ["Why This Book?", ...lines(3, 2)], lines(3, 3), ["Arrays", ...long(4)], ["Lists", ...long(5)], ["Afterword", ...long(6)]],
        [bookmark("Pro Git", 0), bookmark("Contents", 1), bookmark("Why This Book?", 2), bookmark("Arrays", 4), bookmark("Lists", 5), bookmark("Afterword", 6)],
        ["ii", "iii", "xi", "xii", "1", "2", "xiii"],
      ),
    );
    expect(outlineOf(book.sections)).toEqual(["Arrays", "Lists", "Afterword"]);
  });

  it("keeps front pages when the PDF has no page labels", () => {
    const book = read(
      pdf(
        [["Why This Book?", ...long(1)], ["Arrays", ...long(2)], ["Lists", ...long(3)]],
        [bookmark("Why This Book?", 0), bookmark("Arrays", 1), bookmark("Lists", 2)],
      ),
    );
    expect(outlineOf(book.sections)).toEqual(["Why This Book?", "Arrays", "Lists"]);
  });

  it("ends the last section at an index the outline leaves out", () => {
    const trees = long(3);
    const book = read(
      pdf(
        [["Arrays", ...long(1)], ["Lists", ...long(2)], ["Trees", ...trees], ["Index", "array, one", "tree, three"], ["Index", "vertex, two"]],
        [bookmark("Arrays", 0), bookmark("Lists", 1), bookmark("Trees", 2)],
      ),
    );
    expect(textOf(book, "Trees")).toEqual(["Trees", ...trees]);
    expect(pdfPagesOf(book, "Trees").last).toBe(2);
  });
});

describe("page furniture", () => {
  it("removes running heads and footers that carry the page number", () => {
    const [a, b, c, d, e] = [long(1), lines(4, 2), lines(4, 3), lines(4, 4), lines(4, 5)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Basics", ...a],
          ["2 Chapter 1. Basics", ...b, "2 | Chapter 1: Basics"],
          ["1.1. Loops 3", "1.1 Loops", ...c, "Loops | 3"],
          ["Chapter 1 I Basics4", ...d],
          ["5Loops", ...e],
          ["Chapter 2", "Lists", ...long(6)],
          ["Chapter 3", "Trees", ...long(7)],
        ],
        [bookmark("Basics", 0, [bookmark("Loops", 2)]), bookmark("Lists", 5), bookmark("Trees", 6)],
        ["1", "2", "3", "4", "5", "6", "7"],
      ),
    );
    expect(textOf(book, "Basics")).toEqual(["Chapter 1", "Basics", ...a, ...b, "1.1 Loops", ...c, ...d, ...e]);
  });

  it("removes bare page numbers but keeps numbers in the body", () => {
    const [a, b, c, d, e] = [long(1), lines(4, 2), lines(4, 3), lines(4, 4), lines(4, 5)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Introduction", ...a, "1"],
          ["§1.1 Introduction", ...b.slice(0, 2), "2", ...b.slice(2), "2"],
          [...c, "3"],
          ["§1.2 Introduction", ...d, "4"],
          [...e, "5"],
          ["Chapter 2", "Lists", ...long(6), "6"],
          ["Chapter 3", "Trees", ...long(7), "7"],
        ],
        [bookmark("Introduction", 0), bookmark("Lists", 5), bookmark("Trees", 6)],
        ["1", "2", "3", "4", "5", "6", "7"],
      ),
    );
    expect(textOf(book, "Introduction")).toEqual(["Chapter 1", "Introduction", ...a, ...b.slice(0, 2), "2", ...b.slice(2), ...c, ...d, ...e]);
  });

  it("removes a running head that echoes a section title once", () => {
    const [a, b, c, d, e] = [long(1), lines(3, 2), lines(2, 3), lines(3, 4), lines(4, 5)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Introduction", ...a, "1.1 The Need for Efficiency", ...b, "1"],
          ["The Need for Efficiency §1.1", ...c, "1.2 Mathematical Background", ...d, "2"],
          ["Mathematical Background §1.2", ...e, "3"],
          ["Chapter 2", "Lists", ...long(6), "4"],
          ["Chapter 3", "Trees", ...long(7), "5"],
        ],
        [
          bookmark("Introduction", 0, [bookmark("The Need for Efficiency", 0), bookmark("Mathematical Background", 1)]),
          bookmark("Lists", 3),
          bookmark("Trees", 4),
        ],
        ["1", "2", "3", "4", "5"],
      ),
    );
    expect(textOf(book, "Introduction")).toEqual([
      "Chapter 1",
      "Introduction",
      ...a,
      "1.1 The Need for Efficiency",
      ...b,
      ...c,
      "1.2 Mathematical Background",
      ...d,
      ...e,
    ]);
  });

  it("removes running heads glued to figure text but keeps numbered body lines", () => {
    const [a, b, c, d] = [long(1), lines(3, 2), lines(3, 3), lines(3, 4)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Strings", ...a, "1"],
          ["§1.1 Stringsadd(2,e)", ...b, "2. Strings are immutable, so this fails.", "2"],
          ["Interfaces §1.2x · · ·", ...c, "3"],
          ["1.3. Leap of faith 57n 3 recurse 2", ...d, "4"],
          ["Chapter 2", "Lists", ...long(5), "5"],
          ["Chapter 3", "Trees", ...long(6), "6"],
        ],
        [bookmark("Strings", 0, [bookmark("Interfaces", 0), bookmark("Leap of faith", 0)]), bookmark("Lists", 4), bookmark("Trees", 5)],
        ["1", "2", "3", "4", "5", "6"],
      ),
    );
    expect(textOf(book, "Strings")).toEqual(["Chapter 1", "Strings", ...a, ...b, "2. Strings are immutable, so this fails.", ...c, ...d]);
  });

  it("keeps code, math and sentences at a page edge that resemble running heads", () => {
    const [a, b, c, d] = [long(1), lines(3, 2), lines(3, 3), lines(3, 4)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Strings", ...a, "1"],
          [...b, "≤ n − 1 + n log(n/2) + 1/2", "2"],
          ["strings(15, 10) + [33]", ...c, "3"],
          ["< n + n log(n/2)", ...d, "leap of faith.", "4"],
          ["Chapter 2", "Lists", ...long(5), "5"],
          ["Chapter 3", "Trees", ...long(6), "6"],
        ],
        [bookmark("Strings", 0, [bookmark("Leap of faith", 0)]), bookmark("Lists", 4), bookmark("Trees", 5)],
        ["1", "2", "3", "4", "5", "6"],
      ),
    );
    expect(textOf(book, "Strings")).toEqual([
      "Chapter 1",
      "Strings",
      ...a,
      ...b,
      "≤ n − 1 + n log(n/2) + 1/2",
      "strings(15, 10) + [33]",
      ...c,
      "< n + n log(n/2)",
      ...d,
      "leap of faith.",
    ]);
  });

  it("removes a stamp line printed at an edge of more than half the pages", () => {
    const stamp = "Licensed to reader@example.com";
    const [a, b, c] = [long(1), long(2), long(3)];
    const book = read(
      pdf(
        [["Arrays", ...a, stamp], ["Lists", ...b, stamp], ["Trees", ...c, stamp]],
        [bookmark("Arrays", 0), bookmark("Lists", 1), bookmark("Trees", 2)],
      ),
    );
    expect(["Arrays", "Lists", "Trees"].map((title) => textOf(book, title))).toEqual([["Arrays", ...a], ["Lists", ...b], ["Trees", ...c]]);
  });

  it("keeps a code line that sits at the top of two nearby pages", () => {
    const [a, b] = [lines(30, 2), lines(30, 3)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Turtles", ...lines(30, 1)],
          ["34 Chapter 1. Turtles", "def circle(t, r):", "circumference = 2 * math.pi * r", ...a, "Finally, we can rewrite circle to use arc:"],
          ["1.8. A development plan 35", "def circle(t, r):", "arc(t, r, 360)", ...b],
          ["Chapter 2", "Stacks", ...long(4)],
          ["Chapter 3", "Queues", ...long(5)],
        ],
        [bookmark("Turtles", 0), bookmark("Stacks", 3), bookmark("Queues", 4)],
        ["33", "34", "35", "36", "37"],
      ),
    );
    expect(textOf(book, "Turtles").slice(32)).toEqual([
      "def circle(t, r):",
      "circumference = 2 * math.pi * r",
      ...a,
      "Finally, we can rewrite circle to use arc:",
      "def circle(t, r):",
      "arc(t, r, 360)",
      ...b,
    ]);
  });

  it("keeps a heading that repeats the running head above it", () => {
    const [a, b, c] = [lines(4, 1), lines(4, 2), lines(4, 3)];
    const book = read(
      pdf(
        [
          ["Chapter 1", "Introduction to algorithms", ...a],
          ["2 Chapter 1 I Introduction to algorithms", ...lines(4, 4)],
          ["3Binary search", "Binary search", ...b],
          ["Chapter 1 I Introduction to algorithms4", ...lines(4, 5)],
          ["5Binary search", ...c],
          ["Chapter 2", "Selection sort", ...lines(3, 6)],
        ],
        [bookmark("Chapter 1 Introduction to Algorithms", 0, [bookmark("Binary search", 2)]), bookmark("Chapter 2 Selection Sort", 5)],
        ["1", "2", "3", "4", "5", "6"],
      ),
    );
    const text = textOf(book, "Chapter 1 Introduction to Algorithms");
    expect(text.slice(0, 2)).toEqual(["Chapter 1", "Introduction to algorithms"]);
    expect(text).toContain("Binary search");
    expect(text.filter((line) => /Binary search|algorithms\d|^\d/.test(line))).toEqual(["Binary search"]);
  });
});

describe("hyphens", () => {
  it("joins words hyphenated across a line break, also across a page break, and keeps both pages", () => {
    const rest = long(3);
    const book = read(
      pdf(
        [
          ["Arrays", "an array grows by doubling, which keeps the cost of append con-", "stant on average and the impossi\u2010"],
          ["2 Arrays", "bly large array still fits", ...rest],
          ["Lists", ...long(1)],
          ["Trees", ...long(2)],
        ],
        [bookmark("Arrays", 0), bookmark("Lists", 2), bookmark("Trees", 3)],
        ["1", "2", "3", "4"],
      ),
    );
    const joined = "an array grows by doubling, which keeps the cost of append constant on average and the impossibly large array still fits";
    expect(textOf(book, "Arrays")).toEqual(["Arrays", joined, ...rest]);
    expect(book.lines.find((line) => line.text === joined)?.pages).toEqual({ first: 0, last: 1 });
  });
});

describe("page labels", () => {
  it("takes printed pages from the PDF's page labels", () => {
    const labels = ["i", "ii", "1", "2", "3", "4"];
    const book = read(
      pdf(
        [["Preface", ...lines(3, 1)], lines(3, 2), ["Arrays", ...long(3)], ["Lists", ...long(4)], ["Trees", ...long(5)], lines(3, 6)],
        [bookmark("Preface", 0), bookmark("Arrays", 2), bookmark("Lists", 3), bookmark("Trees", 4)],
        labels,
      ),
    );
    expect(book.pageLabels).toEqual(labels);
    expect(["Arrays", "Lists", "Trees"].map((title) => pdfPagesOf(book, title))).toEqual([
      { first: 2, last: 2 },
      { first: 3, last: 3 },
      { first: 4, last: 5 },
    ]);
    expect(["Arrays", "Lists", "Trees"].map((title) => printedPagesOf(book, title))).toEqual([
      { first: "1", last: "1" },
      { first: "2", last: "2" },
      { first: "3", last: "4" },
    ]);
  });

  it("infers printed pages from page-edge numbers when the PDF has no labels", () => {
    const book = read(
      pdf(
        [
          ["Contents", ...lines(3, 1)],
          lines(3, 2),
          ["Arrays", ...long(3), "1"],
          [...lines(3, 4), "2"],
          ["Lists", ...long(5), "3"],
          ["4", "Trees", ...long(6)],
          [...lines(3, 7), "5"],
        ],
        [bookmark("Contents", 0), bookmark("Arrays", 2), bookmark("Lists", 4), bookmark("Trees", 5)],
      ),
    );
    expect(book.pageLabels).toEqual(["-1", "0", "1", "2", "3", "4", "5"]);
    expect(["Arrays", "Lists", "Trees"].map((title) => printedPagesOf(book, title))).toEqual([
      { first: "1", last: "2" },
      { first: "3", last: "3" },
      { first: "4", last: "5" },
    ]);
    expect(book.lines.map((line) => line.text).filter((text) => /^\d+$/.test(text))).toEqual([]);
  });
});

describe("rejections", () => {
  const pages = Array.from({ length: 10 }, (_, i) => lines(4, i + 1));
  const noBookmarks = { kind: "rejected", reason: expect.stringContaining("bookmarks do not outline the book") };
  const scanned = { kind: "rejected", reason: expect.stringContaining("looks scanned") };

  it("rejects an outline with fewer than 3 bookmarks", () => {
    expect(bookFromPdf(pdf(pages, [bookmark("Arrays", 0), bookmark("Lists", 5)]))).toEqual(noBookmarks);
  });

  it("rejects an outline that covers less than half the pages", () => {
    expect(bookFromPdf(pdf(pages, [bookmark("Arrays", 0), bookmark("Lists", 1), bookmark("Trees", 2)]))).toEqual(noBookmarks);
  });

  it("rejects an outline that holds only front and back matter", () => {
    expect(bookFromPdf(pdf(pages, [bookmark("Cover", 0), bookmark("Contents", 1), bookmark("Index", 9)]))).toEqual(noBookmarks);
  });

  it("rejects an outline with fewer than 3 bookmarks left after front and back matter", () => {
    const bookmarks = [bookmark("Cover", 0), bookmark("Contents", 1), bookmark("Chapter 1 Arrays", 2), bookmark("Index", 9)];
    expect(bookFromPdf(pdf(pages, bookmarks))).toEqual(noBookmarks);
  });

  it("rejects bookmarks that hold no text of their own", () => {
    const bookmarks = [bookmark("Arrays", 0), bookmark("Lists", 0), bookmark("Trees", 0), bookmark("Index", 0)];
    const indexPages = [["Index", "array, one", "list, two", "tree, three"], ["vertex, four", "graph, five", "edge, six"]];
    expect(bookFromPdf(pdf(indexPages, bookmarks))).toEqual(noBookmarks);
  });

  it("rejects a PDF whose pages hold only a stamp line", () => {
    const stamped = pages.map(() => ["Digitized by the Internet Archive in 2024"]);
    const bookmarks = [bookmark("Chapter 1 Arrays", 0), bookmark("Chapter 2 Lists", 4), bookmark("Chapter 3 Trees", 8)];
    expect(bookFromPdf(pdf(stamped, bookmarks))).toEqual(scanned);
  });

  it("rejects a PDF whose pages hold only running heads and page numbers", () => {
    const heads = pages.map((_, i) => [`${i + 1} | Data Structures`, String(i + 1)]);
    expect(bookFromPdf(pdf(heads, [bookmark("Arrays", 0), bookmark("Lists", 4), bookmark("Trees", 8)]))).toEqual(scanned);
  });

  it("rejects a PDF where most pages have no text", () => {
    const blank = pages.map((page, i) => (i < 4 ? page : []));
    expect(bookFromPdf(pdf(blank, [bookmark("Arrays", 0), bookmark("Lists", 4), bookmark("Trees", 8)]))).toEqual(scanned);
  });
});
