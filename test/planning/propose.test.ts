import { describe, expect, it } from "vitest";
import { proposeConcepts } from "../../src/planning/propose.js";
import type { ProposedNode } from "../../src/planning/proposal.js";
import { linesIn, type Book, type BookLine, type LineRange, type Section } from "../../src/sources/book.js";
import { plainTextOfAbout, sentencesOfAbout } from "../support/prose.js";

type Spec = { title: string; children?: Spec[] } & ({ chars: number } | { body: string[] });

function bookOf(specs: Spec[]): Book {
  const lines: BookLine[] = [];
  let seed = 1;
  const place = (spec: Spec): Section => {
    const first = lines.length;
    const body = "body" in spec ? spec.body : plainTextOfAbout(spec.chars, seed);
    seed++;
    for (const text of [spec.title, ...body]) lines.push({ text, pages: null });
    const children = (spec.children ?? []).map(place);
    return { title: spec.title, lines: { first, last: lines.length - 1 }, children };
  };
  const sections = specs.map(place);
  return { title: null, lines, pageLabels: null, sections };
}

interface Concept {
  title: string;
  path: string[];
  lines: LineRange;
  text: string[];
}

function conceptsOf(book: Book, nodes: ProposedNode[] = proposeConcepts(book), path: string[] = []): Concept[] {
  return nodes.flatMap((node) =>
    node.kind === "group"
      ? conceptsOf(book, node.children, [...path, node.title])
      : [{ title: node.title, path, lines: node.lines, text: linesIn(book.lines, node.lines).map((line) => line.text) }],
  );
}

function conceptAt(book: Book, index: number): Concept {
  const concept = conceptsOf(book)[index];
  if (concept === undefined) throw new Error(`no concept at ${index}`);
  return concept;
}

const chars = (concept: Concept) => concept.text.join("\n").length;

type Shape = string | [string, Shape[]];
function shapeOf(nodes: ProposedNode[]): Shape[] {
  return nodes.map((node) => (node.kind === "group" ? [node.title, shapeOf(node.children)] : node.title));
}
const shape = (book: Book) => shapeOf(proposeConcepts(book));

describe("whole sections", () => {
  it("keeps a bookmark with sections whole when its subtree is at most 20,000 characters", () => {
    const book = bookOf([
      { title: "Arrays", chars: 3000, children: [{ title: "Array Basics", chars: 6000 }, { title: "Array Growth", chars: 6000 }] },
      { title: "Lists", chars: 5000 },
    ]);
    expect(shape(book)).toEqual(["Arrays", "Lists"]);
    expect(conceptAt(book, 0).text).toContain("Array Growth");
  });

  it("gives one group per chapter under a single root, or one concept per chapter that fits", () => {
    const book = bookOf([
      {
        title: "Handbook",
        chars: 300,
        children: [
          { title: "Arrays", chars: 500, children: [{ title: "Array Basics", chars: 12000 }, { title: "Array Growth", chars: 12000 }] },
          { title: "Lists", chars: 500, children: [{ title: "List Basics", chars: 4000 }, { title: "List Growth", chars: 4000 }] },
          { title: "Trees", chars: 500, children: [{ title: "Tree Basics", chars: 4000 }, { title: "Tree Walks", chars: 4000 }] },
        ],
      },
    ]);
    expect(shape(book)).toEqual([["Handbook", [["Arrays", ["Arrays", "Array Growth"]], "Lists", "Trees"]]]);
    expect(conceptsOf(book).map((concept) => concept.path)).toEqual([["Handbook", "Arrays"], ["Handbook", "Arrays"], ["Handbook"], ["Handbook"]]);
  });

  it("proposes concepts whose line ranges follow one another through the book", () => {
    const book = bookOf([
      { title: "Arrays", chars: 500, children: [{ title: "Array Basics", chars: 12000 }, { title: "Array Growth", chars: 12000 }] },
      { title: "Lists", chars: 1500 },
      { title: "Trees", chars: 30000 },
    ]);
    const ranges = conceptsOf(book).map((concept) => concept.lines);
    expect(ranges[0]?.first).toBe(0);
    expect(ranges.at(-1)?.last).toBe(book.lines.length - 1);
    ranges.slice(1).forEach((range, i) => expect(range.first).toBe((ranges[i]?.last ?? 0) + 1));
  });
});

describe("merging", () => {
  it("merges small sections inside a group, titled by their parts, and never across groups", () => {
    const book = bookOf([
      {
        title: "Arrays",
        chars: 500,
        children: [
          { title: "Array Basics", chars: 18000 },
          { title: "Array Growth", chars: 4000 },
          { title: "Array Summary", chars: 4000 },
        ],
      },
      { title: "Lists", chars: 500, children: [{ title: "List Basics", chars: 4000 }, { title: "List Internals", chars: 18000 }] },
    ]);
    expect(shape(book)).toEqual([["Arrays", ["Arrays", "Array Growth; Array Summary"]], "Lists"]);
    expect(conceptsOf(book).map((concept) => concept.path)).toEqual([["Arrays"], ["Arrays"], []]);
    expect(conceptAt(book, 0).text).toContain("Array Basics");
    expect(conceptAt(book, 1).text).toContain("Array Summary");
  });

  it("collapses a group whose pieces all merge into one concept titled by the group", () => {
    const book = bookOf([
      {
        title: "Functions",
        chars: 500,
        children: [
          { title: "Function Calls", chars: 5000 },
          { title: "Math Functions", chars: 5000 },
          { title: "Composition", chars: 5000 },
          { title: "Glossary", chars: 2500 },
          { title: "Exercises", chars: 2500 },
        ],
      },
      { title: "Iteration", chars: 9000 },
    ]);
    expect(shape(book)).toEqual(["Functions", "Iteration"]);
    expect(chars(conceptAt(book, 0))).toBeGreaterThan(20_000);
    expect(conceptAt(book, 0).text).toContain("Exercises");
  });

  it("joins a short section left alone after merging to its smaller neighbour, up to 26,000 characters", () => {
    const book = bookOf([
      {
        title: "Lists",
        chars: 500,
        children: [
          ...["Basics", "Mutation", "Traversal", "Slices", "Methods", "Aliasing"].map((name) => ({ title: `List ${name}`, chars: 2800 })),
          { title: "Exercises", chars: 4000 },
        ],
      },
      { title: "Dictionaries", chars: 9000 },
    ]);
    expect(shape(book)).toEqual(["Lists", "Dictionaries"]);
  });

  it("never merges a section into the pieces of a split sibling", () => {
    const book = bookOf([
      {
        title: "Trees",
        chars: 500,
        children: [
          { title: "Binary Trees", chars: 500, children: [{ title: "Tree Walks", chars: 12000 }, { title: "Tree Search", chars: 12000 }] },
          { title: "Tree Notes", chars: 2000 },
        ],
      },
      { title: "Heaps", chars: 9000 },
    ]);
    expect(shape(book)).toEqual([["Trees", [["Binary Trees", ["Binary Trees", "Tree Search"]], "Tree Notes"]], "Heaps"]);
  });

  it("never merges short chapters that have sections, whatever the bookmarks are called", () => {
    const unit = (n: number): Spec => ({
      title: `Unit ${n}`,
      chars: 300,
      children: [
        { title: `Unit ${n} Lesson`, chars: 2000 },
        { title: `Unit ${n} Practice`, chars: 2000 },
      ],
    });
    const book = bookOf([{ title: "Book One", chars: 300, children: [3, 4, 5, 6, 7, 8].map(unit) }, { title: "Book Two", chars: 9000 }]);
    expect(shape(book)).toEqual([["Book One", ["Book One; Unit 3", "Unit 4", "Unit 5", "Unit 6", "Unit 7", "Unit 8"]], "Book Two"]);
    expect(conceptAt(book, 0).text).toEqual(expect.arrayContaining(["Book One", "Unit 3", "Unit 3 Lesson", "Unit 3 Practice"]));
    expect(conceptAt(book, 0).text).not.toContain("Unit 4");
  });

  it("lets a section under 3,000 characters stretch a merge past 20,000 characters, up to 26,000", () => {
    const book = bookOf([
      { title: "Arrays", chars: 21000 },
      { title: "Array Notes", chars: 2000 },
      { title: "Lists", chars: 5000 },
    ]);
    expect(shape(book)).toEqual(["Arrays; Array Notes", "Lists"]);
  });

  it("merges tiny chapters of an outline that lists no sections", () => {
    const book = bookOf([
      { title: "Heaps", chars: 500, children: [{ title: "Heap Basics", chars: 8000 }] },
      { title: "Arrays", chars: 1500 },
      { title: "Lists", chars: 1500 },
      { title: "Trees", chars: 1500 },
    ]);
    expect(shape(book)).toEqual(["Heaps", "Arrays; Lists; Trees"]);
  });
});

describe("intros and scraps", () => {
  it("prepends a short intro that is still alone to the first concept of the group after it", () => {
    const book = bookOf([
      {
        title: "Graphs",
        chars: 1000,
        children: [
          { title: "Graph Search", chars: 500, children: [{ title: "Breadth First", chars: 12000 }, { title: "Depth First", chars: 12000 }] },
          { title: "Graph Paths", chars: 10000 },
        ],
      },
      { title: "Heaps", chars: 9000 },
    ]);
    expect(shape(book)).toEqual([["Graphs", [["Graph Search", ["Graph Search", "Depth First"]], "Graph Paths"]], "Heaps"]);
    const first = conceptAt(book, 0).text;
    expect(first[0]).toBe("Graphs");
    expect(first).toContain("Breadth First");
  });

  it("keeps a short intro alone when prepending it would pass 26,000 characters", () => {
    const book = bookOf([
      {
        title: "Lists",
        chars: 2800,
        children: [
          { title: "Linked Lists", chars: 500, children: [{ title: "Singly Linked", chars: 24000 }, { title: "Doubly Linked", chars: 12000 }] },
          { title: "Skip Lists", chars: 12000 },
        ],
      },
      { title: "Trees", chars: 12000 },
    ]);
    expect(shape(book)).toEqual([["Lists", ["Lists", ["Linked Lists", ["Linked Lists", "Doubly Linked"]], "Skip Lists"]], "Trees"]);
    for (const concept of conceptsOf(book)) expect(chars(concept)).toBeLessThanOrEqual(26_000);
  });

  it("keeps an intro of 3,000 characters or more as its own concept", () => {
    const book = bookOf([
      {
        title: "Graphs",
        chars: 4000,
        children: [
          { title: "Graph Search", chars: 500, children: [{ title: "Breadth First", chars: 12000 }, { title: "Depth First", chars: 12000 }] },
          { title: "Graph Paths", chars: 10000 },
        ],
      },
      { title: "Heaps", chars: 9000 },
    ]);
    expect(shape(book)).toEqual([["Graphs", ["Graphs", ["Graph Search", ["Graph Search", "Depth First"]], "Graph Paths"]], "Heaps"]);
  });

  it("joins a scrap under 3,000 characters to the whole section before it, which keeps its title", () => {
    const book = bookOf([
      {
        title: "Patterns",
        chars: 500,
        children: [
          { title: "Component Domains", chars: 12000 },
          { title: "Domain Services", chars: 300, children: [{ title: "Service Basics", chars: 8000 }] },
          { title: "Summary", chars: 500 },
        ],
      },
    ]);
    expect(shape(book)).toEqual([["Patterns", ["Patterns", "Domain Services"]]]);
    expect(conceptAt(book, 1).text).toContain("Summary");
  });

  it("names a scrap first when it joins the section after it", () => {
    const book = bookOf([
      {
        title: "Graphs",
        chars: 400,
        children: [
          { title: "Search", chars: 300, children: [{ title: "Breadth First", chars: 11000 }] },
          { title: "Paths", chars: 300, children: [{ title: "Shortest Paths", chars: 11000 }] },
        ],
      },
    ]);
    expect(shape(book)).toEqual([["Graphs", ["Graphs; Search", "Paths"]]]);
    expect(conceptAt(book, 0).text.slice(0, 2)).toEqual(["Graphs", expect.any(String)]);
  });

  it("leaves a scrap alone when joining it would pass 26,000 characters", () => {
    const book = bookOf([{ title: "Big", chars: 2500, children: [{ title: "Huge Leaf", chars: 24500 }] }, { title: "Next", chars: 9000 }]);
    expect(shape(book)).toEqual([["Big", ["Big", "Huge Leaf"]], "Next"]);
  });

  it("prepends a Part's short intro to its first chapter's first concept, which keeps the chapter's title", () => {
    const book = bookOf([
      { title: "Chapter 1. No Best Practices", chars: 12000 },
      {
        title: "Part I. Pulling Things Apart",
        chars: 2000,
        children: [
          {
            title: "Chapter 2. Discerning Coupling",
            chars: 7000,
            children: [
              { title: "Architecture Quanta", chars: 12000 },
              { title: "Sysops Saga: Quanta", chars: 7000 },
            ],
          },
          { title: "Chapter 3. Architectural Modularity", chars: 9000, children: [{ title: "Modularity Drivers", chars: 15000 }] },
        ],
      },
    ]);
    expect(shape(book)).toEqual([
      "Chapter 1. No Best Practices",
      [
        "Part I. Pulling Things Apart",
        [
          ["Chapter 2. Discerning Coupling", ["Chapter 2. Discerning Coupling", "Architecture Quanta", "Sysops Saga: Quanta"]],
          ["Chapter 3. Architectural Modularity", ["Chapter 3. Architectural Modularity", "Modularity Drivers"]],
        ],
      ],
    ]);
    const chapter2 = conceptAt(book, 1);
    expect(chapter2.path).toEqual(["Part I. Pulling Things Apart", "Chapter 2. Discerning Coupling"]);
    expect(chapter2.text[0]).toBe("Part I. Pulling Things Apart");
    expect(chapter2.text).toContain("Chapter 2. Discerning Coupling");
    expect(chapter2.text).not.toContain("Architecture Quanta");
  });
});

describe("oversized sections", () => {
  const chunkTitles = (title: string, n: number) => Array.from({ length: n }, (_, k) => `${title} (${k + 1} of ${n})`);

  it("turns a bookmark without sections over 26,000 characters into a group of near-equal chunks cut at sentence ends", () => {
    const growth = sentencesOfAbout(64_000, 50);
    const book = bookOf([
      { title: "Array Growth", body: growth },
      { title: "Lists", chars: 9000 },
      { title: "Trees", chars: 9000 },
    ]);
    expect(shape(book)).toEqual([["Array Growth", chunkTitles("Array Growth", 4)], "Lists", "Trees"]);
    const chunks = conceptsOf(book).slice(0, 4);
    const whole = ["Array Growth", ...growth].join("\n");
    expect(chunks.map((chunk) => chunk.text.join("\n")).join("\n")).toBe(whole);
    for (const chunk of chunks) {
      expect(chunk.path).toEqual(["Array Growth"]);
      expect(chars(chunk)).toBeLessThanOrEqual(26_000);
      expect(Math.abs(chars(chunk) - whole.length / 4)).toBeLessThan(whole.length / 16);
    }
    for (const chunk of chunks.slice(0, -1)) expect(chunk.text.at(-1)).toMatch(/\.$/);
  });

  it("keeps a bookmark without sections of up to 26,000 characters as one concept", () => {
    const book = bookOf([
      { title: "Arrays", chars: 24000 },
      { title: "Lists", chars: 9000 },
      { title: "Trees", chars: 9000 },
    ]);
    expect(shape(book)).toEqual(["Arrays", "Lists", "Trees"]);
  });

  it("prepends a short intro to the first chunk of the big section after it", () => {
    const book = bookOf([
      { title: "Arrays", chars: 500, children: [{ title: "Array Growth", body: sentencesOfAbout(64_000, 50) }, { title: "Array Notes", chars: 5000 }] },
      { title: "Lists", chars: 9000 },
      { title: "Trees", chars: 9000 },
    ]);
    expect(shape(book)).toEqual([["Arrays", [["Array Growth", chunkTitles("Array Growth", 4)], "Array Notes"]], "Lists", "Trees"]);
    const first = conceptAt(book, 0);
    expect(first.text[0]).toBe("Arrays");
    expect(first.text).toContain("Array Growth");
    expect(chars(first)).toBeLessThanOrEqual(26_000);
  });

  it("cuts a group's own intro over 26,000 characters into chunks", () => {
    const book = bookOf([
      {
        title: "Graphs",
        body: sentencesOfAbout(30_000, 50),
        children: [
          { title: "Graph Search", chars: 8000 },
          { title: "Graph Paths", chars: 8000 },
        ],
      },
      { title: "Lists", chars: 9000 },
      { title: "Trees", chars: 9000 },
    ]);
    expect(shape(book)).toEqual([["Graphs", [...chunkTitles("Graphs", 2), "Graph Search", "Graph Paths"]], "Lists", "Trees"]);
    for (const concept of conceptsOf(book)) expect(chars(concept)).toBeLessThanOrEqual(26_000);
  });
});
