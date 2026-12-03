import { describe, expect, it } from "vitest";
import { z } from "zod";
import { findSourceBySha, listSources, readConcept, readTree, saveBook, type NewBook } from "../../src/db/library.js";
import { openDb, type Db } from "../../src/db/open.js";
import { treeEdit } from "../../src/library/edits.js";
import type { NodeId } from "../../src/library/ids.js";
import type { TreeNode } from "../../src/library/tree.js";
import type { Book } from "../../src/sources/book.js";

const book: Book = {
  title: "A Tiny Book",
  lines: [
    { text: "Chapter 1", pages: { first: 1, last: 1 } },
    { text: "Arrays", pages: { first: 1, last: 1 } },
    { text: "An array is a block of slots.", pages: { first: 1, last: 1 } },
    { text: "1.1 Growth", pages: { first: 2, last: 2 } },
    { text: "Doubling keeps appends cheap on average.", pages: { first: 2, last: 3 } },
    { text: "Chapter 2", pages: { first: 3, last: 3 } },
    { text: "Lists", pages: { first: 3, last: 3 } },
    { text: "A list links one node to the next.", pages: { first: 4, last: 4 } },
  ],
  pageLabels: ["i", "1", "2", "3", "4"],
  sections: [],
};

const newBook: NewBook = {
  reader: "pdf",
  sha256: "a".repeat(64),
  fileName: "tiny.pdf",
  title: "A Tiny Book",
  book,
  tree: [
    {
      kind: "group",
      title: "Arrays",
      children: [
        { kind: "concept", title: "Arrays", lines: { first: 0, last: 2 } },
        { kind: "concept", title: "Growth", lines: { first: 3, last: 4 } },
      ],
    },
    { kind: "concept", title: "Lists", lines: { first: 5, last: 7 } },
  ],
  at: new Date("2026-12-04T09:00:00"),
};

function savedTree(db: Db): TreeNode[] {
  const [source] = listSources(db);
  if (source === undefined) throw new Error("no book saved");
  return readTree(db, source.id);
}

function idOf(db: Db, kind: TreeNode["kind"], title: string): NodeId {
  const everyNode = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap((node) => [node, ...(node.kind === "group" ? everyNode(node.children) : [])]);
  const found = everyNode(savedTree(db)).find((node) => node.kind === kind && node.title === title);
  if (found === undefined) throw new Error(`no ${kind} titled ${title}`);
  return found.id;
}

describe("saveBook", () => {
  it("saves the tree, which reads back in book order with an id for every group and concept", () => {
    const db = openDb(":memory:");
    saveBook(db, newBook);
    expect(savedTree(db)).toEqual([
      {
        kind: "group",
        id: expect.any(Number),
        title: "Arrays",
        archived: false,
        children: [
          { kind: "concept", id: expect.any(Number), title: "Arrays", archived: false, spans: [{ first: 0, last: 2 }] },
          { kind: "concept", id: expect.any(Number), title: "Growth", archived: false, spans: [{ first: 3, last: 4 }] },
        ],
      },
      { kind: "concept", id: expect.any(Number), title: "Lists", archived: false, spans: [{ first: 5, last: 7 }] },
    ]);
  });

  it("numbers siblings from 0 in book order", () => {
    const db = openDb(":memory:");
    saveBook(db, newBook);
    expect(db.prepare("select title, position from node order by id").raw().all()).toEqual([
      ["Arrays", 0],
      ["Arrays", 0],
      ["Growth", 1],
      ["Lists", 1],
    ]);
  });

  it("records the ingest as a tree edit that holds the saved tree", () => {
    const db = openDb(":memory:");
    saveBook(db, newBook);
    const rows = z.array(z.object({ at: z.number(), edit: z.string() })).parse(db.prepare("select at, edit from tree_edit").all());
    expect(rows.map((row) => ({ at: row.at, edit: treeEdit.parse(JSON.parse(row.edit)) }))).toEqual([
      { at: newBook.at.getTime(), edit: { kind: "ingest", tree: savedTree(db) } },
    ]);
  });

  it("saves nothing when any part of the book cannot be saved", () => {
    const db = openDb(":memory:");
    const broken: NewBook = { ...newBook, tree: [...newBook.tree, { kind: "concept", title: "Backwards", lines: { first: 7, last: 5 } }] };
    expect(() => saveBook(db, broken)).toThrow();
    expect(listSources(db)).toEqual([]);
    expect(db.prepare("select count(*) from line").pluck().get()).toBe(0);
  });
});

describe("finding books", () => {
  it("finds a saved book by its SHA-256 and lists every book in the order they were saved", () => {
    const db = openDb(":memory:");
    const first = saveBook(db, newBook);
    const second = saveBook(db, { ...newBook, sha256: "b".repeat(64), fileName: "other.pdf", title: "Other", at: new Date("2026-12-05T09:00:00") });
    expect(findSourceBySha(db, "a".repeat(64))).toEqual({
      id: first,
      reader: "pdf",
      sha256: "a".repeat(64),
      fileName: "tiny.pdf",
      title: "A Tiny Book",
      ingestedAt: newBook.at,
    });
    expect(findSourceBySha(db, "c".repeat(64))).toBeUndefined();
    expect(listSources(db).map((source) => source.id)).toEqual([first, second]);
  });
});

describe("readConcept", () => {
  it("reads a concept with the titles of the groups above it, its printed pages and its text", () => {
    const db = openDb(":memory:");
    const source = saveBook(db, newBook);
    const growth = idOf(db, "concept", "Growth");
    expect(readConcept(db, growth)).toEqual({
      id: growth,
      sourceId: source,
      bookTitle: "A Tiny Book",
      title: "Growth",
      path: ["Arrays"],
      pages: { first: "2", last: "3" },
      text: "1.1 Growth\nDoubling keeps appends cheap on average.",
      textWithPages: "[page 2]\n1.1 Growth\nDoubling keeps appends cheap on average.",
    });
    expect(readConcept(db, idOf(db, "concept", "Lists"))).toMatchObject({ path: [], pages: { first: "3", last: "4" } });
  });

  it("marks where each printed page starts inside the text, so a reader can cite pages", () => {
    const db = openDb(":memory:");
    saveBook(db, newBook);
    expect(readConcept(db, idOf(db, "concept", "Lists"))?.textWithPages).toBe(
      "[page 3]\nChapter 2\nLists\n[page 4]\nA list links one node to the next.",
    );
  });

  it("reads no printed pages for a book without pages", () => {
    const db = openDb(":memory:");
    const pageless: Book = { ...book, pageLabels: null, lines: book.lines.map((line) => ({ ...line, pages: null })) };
    saveBook(db, { ...newBook, book: pageless });
    expect(readConcept(db, idOf(db, "concept", "Arrays"))).toMatchObject({
      pages: null,
      text: "Chapter 1\nArrays\nAn array is a block of slots.",
      textWithPages: "Chapter 1\nArrays\nAn array is a block of slots.",
    });
  });

  it("reads nothing for a group", () => {
    const db = openDb(":memory:");
    saveBook(db, newBook);
    expect(readConcept(db, idOf(db, "group", "Arrays"))).toBeUndefined();
  });
});
