import { describe, expect, it } from "vitest";
import { readConceptHistories } from "../../src/db/history.js";
import { readConcept } from "../../src/db/library.js";
import type { NodeId } from "../../src/library/ids.js";
import type { TestApp } from "../support/app.js";
import { insertReview } from "../support/history.js";
import { appWithBooks, idOf, lineageRows, recall, savedRowCounts, studiedOutline } from "../support/library.js";

const monday = new Date("2026-11-30T09:00:00");
const tuesday = new Date("2026-12-01T09:00:00");

function reviewDatesOf(app: TestApp, id: NodeId): Date[] | undefined {
  return readConceptHistories(app.db)
    .find((history) => history.id === id)
    ?.reviews.map((review) => review.endedAt);
}

async function expectRefused(app: TestApp, args: string[], warning: string): Promise<void> {
  const before = { rows: savedRowCounts(app), outline: studiedOutline(app) };
  expect(await recall(app, ...args)).toBe(1);
  expect(app.warned).toEqual([`recall: ${warning}`]);
  expect({ rows: savedRowCounts(app), outline: studiedOutline(app) }).toEqual(before);
}

const id = (app: TestApp, title: string) => String(idOf(app, title));

describe("recall tree rename", () => {
  it("gives a part a new title of every word after its id", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "rename", id(app, "Big O notation"), "Big", "O,", "the", "basics")).toBe(0);
    expect(app.printed).toEqual(["Renamed Big O notation to Big O, the basics."]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O, the basics", "Sorting", "  Selection sort", "Recursion"]);
  });

  it("refuses an id that names nothing or an archived part, and changes nothing", async () => {
    const app = appWithBooks();
    await expectRefused(app, ["tree", "rename", "999", "Anything"], 'there is no group or concept with id 999. Run "recall tree --all" to see every id.');

    const recursion = id(app, "Recursion");
    await recall(app, "tree", "archive", recursion);
    await expectRefused(app, ["tree", "rename", recursion, "Anything"], `Recursion (${recursion}) is archived. Run "recall tree restore ${recursion}" to bring it back first.`);
  });

  it("refuses the title the part already has", async () => {
    const app = appWithBooks();
    const recursion = id(app, "Recursion");
    await expectRefused(app, ["tree", "rename", recursion, "Recursion"], `Recursion (${recursion}) already has that title.`);
  });

  it("shows its usage without a title", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "rename", id(app, "Recursion"))).toBe(2);
    expect(app.warned).toEqual(["usage: recall tree rename <id> <title…>"]);
  });
});

describe("recall tree move", () => {
  it("moves a part into a group at a position counted from 1", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "move", id(app, "Recursion"), id(app, "Searching"), "1")).toBe(0);
    expect(app.printed).toEqual(["Moved Recursion from position 3 at the top level to position 1 in Searching."]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Recursion", "  Binary search", "  Big O notation", "Sorting", "  Selection sort"]);
  });

  it("moves a group with everything in it, to the end unless a position is given, and to the top level", async () => {
    const app = appWithBooks();
    await recall(app, "tree", "move", id(app, "Sorting"), id(app, "Searching"));
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O notation", "  Sorting", "    Selection sort", "Recursion"]);

    await recall(app, "tree", "move", id(app, "Big O notation"), "top", "1");
    expect(app.printed).toEqual(["Moved Big O notation from position 2 in Searching to position 1 at the top level."]);
    expect(studiedOutline(app)).toEqual(["Big O notation", "Searching", "  Binary search", "  Sorting", "    Selection sort", "Recursion"]);
  });

  it("archives a group the move leaves empty, in the same edit", async () => {
    const app = appWithBooks();
    const sorting = idOf(app, "Sorting");
    expect(await recall(app, "tree", "move", id(app, "Selection sort"), "top")).toBe(0);
    expect(app.printed).toEqual([
      "Moved Selection sort from position 1 in Sorting to position 3 at the top level, and archived the group Sorting it left empty.",
    ]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O notation", "Recursion", "Selection sort"]);
    expect(app.db.prepare("select archived_at from node where id = ?").pluck().get(sorting)).toBe(app.now().getTime());
    expect(savedRowCounts(app).edits).toBe(3);
  });

  it("refuses a move into the part itself or anything inside it", async () => {
    const app = appWithBooks();
    const searching = id(app, "Searching");
    await recall(app, "tree", "group", "Halving", id(app, "Binary search"));
    const halving = id(app, "Halving");
    await expectRefused(app, ["tree", "move", searching, halving], `Halving (${halving}) is inside Searching (${searching}), so Searching cannot move into it.`);
    await expectRefused(app, ["tree", "move", searching, searching], `Searching (${searching}) cannot move into itself.`);
  });

  it("refuses a move into another book, into a concept, or past the end of a group", async () => {
    const app = appWithBooks();
    const binary = id(app, "Binary search");
    const weighted = id(app, "Weighted");
    await expectRefused(app, ["tree", "move", binary, weighted], `Weighted (${weighted}) is in Graph Notes, and a part can only move within its own book.`);
    const recursion = id(app, "Recursion");
    await expectRefused(app, ["tree", "move", binary, recursion], `Recursion (${recursion}) is a concept, and only a group can hold other parts. Move into a group, or to top.`);
    const searching = id(app, "Searching");
    await expectRefused(app, ["tree", "move", recursion, searching, "4"], `Searching (${searching}) holds 2 other parts, so the position must be from 1 to 3.`);
  });

  it("refuses a move to where the part already is", async () => {
    const app = appWithBooks();
    const recursion = id(app, "Recursion");
    await expectRefused(app, ["tree", "move", recursion, "top"], `Recursion (${recursion}) is already there.`);
    const binary = id(app, "Binary search");
    await expectRefused(app, ["tree", "move", binary, id(app, "Searching"), "1"], `Binary search (${binary}) is already there.`);
  });

  it("shows its usage for a position that is not a number from 1", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "move", id(app, "Recursion"), "top", "0")).toBe(2);
    expect(app.warned).toEqual(['recall: "0" is not a position number. Count positions from 1.', "usage: recall tree move <id> <group-id|top> [<position>]"]);
  });
});

describe("recall tree group", () => {
  it("wraps sibling parts in a new group where the first of them was, and prints the new group's id", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "group", "Sorting and recursion", id(app, "Sorting"), id(app, "Recursion"))).toBe(0);
    const group = idOf(app, "Sorting and recursion");
    expect(app.printed).toEqual(["Grouped Sorting and Recursion into the new group Sorting and recursion.", `${String(group).padStart(4)}  Sorting and recursion`]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O notation", "Sorting and recursion", "  Sorting", "    Selection sort", "  Recursion"]);
  });

  it("refuses parts of different groups or books", async () => {
    const app = appWithBooks();
    const [binary, recursion, breadth] = [id(app, "Binary search"), id(app, "Recursion"), id(app, "Breadth-first search")];
    await expectRefused(app, ["tree", "group", "Mixed", binary, recursion], `Binary search (${binary}) and Recursion (${recursion}) are not in the same group, so they cannot be grouped together.`);
    await expectRefused(app, ["tree", "group", "Mixed", recursion, breadth], `Recursion (${recursion}) and Breadth-first search (${breadth}) are not in the same group, so they cannot be grouped together.`);
    await expectRefused(app, ["tree", "group", "Twice", binary, binary], `${binary} is listed twice.`);
  });

  it("asks for quotes around a title of several words", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "group", "Search", "basics", id(app, "Binary search"))).toBe(2);
    expect(app.warned).toEqual(['recall: "basics" is not an id. Put a title of more than one word in quotes.', "usage: recall tree group <title> <id>…"]);
  });
});

describe("recall tree add", () => {
  it("makes a concept from a range of the book's lines at the end of its top level", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "add", "grokking", "15-16", "Base cases and index")).toBe(0);
    const added = idOf(app, "Base cases and index");
    expect(app.printed).toEqual(["Added Base cases and index from lines 15–16.", `${String(added).padStart(4)}  Base cases and index`]);
    expect(studiedOutline(app).at(-1)).toBe("Base cases and index");
    expect(readConcept(app.db, added)?.text).toBe("Every recursion needs a base case.\nIndex");
  });

  it("refuses lines outside the book, and a book that is unknown or not named clearly", async () => {
    const app = appWithBooks();
    await expectRefused(app, ["tree", "add", "grokking", "16-17", "Past the end"], "Grokking Basics has lines 1 to 16, so lines 16–17 are not all in it.");
    await expectRefused(app, ["tree", "add", "cooking", "1-2", "Soup"], 'no book matches "cooking". Run "recall tree" to list them all.');
    await expectRefused(app, ["tree", "add", "G", "1-2", "Either"], '"G" matches 2 books: Grokking Basics, Graph Notes. Give more of one title.');
  });

  it("shows its usage for a range that is not one or runs backwards", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "add", "grokking", "16-15", "Backwards")).toBe(2);
    expect(app.warned[0]).toBe("recall: 16-15 runs backwards. Give the first line, then the last.");
    expect(await recall(app, "tree", "add", "grokking", "15", "One number")).toBe(2);
    expect(app.warned[0]).toBe('recall: "15" is not a range of lines, like 120-135.');
  });
});

describe("recall tree split", () => {
  it("makes the lines before the given line one concept and the rest another, in the old concept's place", async () => {
    const app = appWithBooks();
    const bigO = idOf(app, "Big O notation");
    expect(await recall(app, "tree", "split", String(bigO), "7")).toBe(0);
    const [first, second] = [idOf(app, "Big O notation (1 of 2)"), idOf(app, "Big O notation (2 of 2)")];
    expect(app.printed).toEqual([
      "Split Big O notation at line 7 into 2 concepts.",
      `${String(first).padStart(4)}  Big O notation (1 of 2)`,
      `${String(second).padStart(4)}  Big O notation (2 of 2)`,
    ]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O notation (1 of 2)", "  Big O notation (2 of 2)", "Sorting", "  Selection sort", "Recursion"]);
    expect(readConcept(app.db, first)?.text).toBe("Big O notation\nBig O counts the steps an algorithm takes.");
    expect(readConcept(app.db, second)?.text).toBe("Simple search is O(n).\nBinary search is O(log n).");
    expect(lineageRows(app)).toEqual([
      [bigO, first],
      [bigO, second],
    ]);
  });

  it("archives the old concept, and each half is offered for review with the old concept's reviews", async () => {
    const app = appWithBooks();
    const bigO = idOf(app, "Big O notation");
    insertReview(app.db, { node: bigO, endedAt: monday, rating: 3 });
    await recall(app, "tree", "split", String(bigO), "7");
    expect(reviewDatesOf(app, bigO)).toBeUndefined();
    expect(reviewDatesOf(app, idOf(app, "Big O notation (1 of 2)"))).toEqual([monday]);
    expect(reviewDatesOf(app, idOf(app, "Big O notation (2 of 2)"))).toEqual([monday]);
  });

  it("refuses a line outside the concept, its first line, and a group", async () => {
    const app = appWithBooks();
    const bigO = id(app, "Big O notation");
    await expectRefused(app, ["tree", "split", bigO, "9"], `line 9 is not in Big O notation (${bigO}), which has lines 5–8.`);
    await expectRefused(app, ["tree", "split", bigO, "5"], `line 5 is the first line of Big O notation (${bigO}). Split at a later line, so both concepts have text.`);
    const searching = id(app, "Searching");
    await expectRefused(app, ["tree", "split", searching, "3"], `Searching (${searching}) is a group, and only concepts can be split.`);
    await expectRefused(app, ["tree", "split", "999", "3"], 'there is no group or concept with id 999. Run "recall tree --all" to see every id.');
  });
});

describe("recall tree merge", () => {
  it("joins concepts into one, titled by the first and in its place, with all their lines in book order", async () => {
    const app = appWithBooks();
    const [selection, bigO] = [idOf(app, "Selection sort"), idOf(app, "Big O notation")];
    expect(await recall(app, "tree", "merge", String(selection), String(bigO))).toBe(0);
    const merged = idOf(app, "Selection sort");
    expect(app.printed).toEqual([
      "Merged Selection sort and Big O notation into Selection sort.",
      `${String(merged).padStart(4)}  Selection sort`,
    ]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "Sorting", "  Selection sort", "Recursion"]);
    expect(readConcept(app.db, merged)?.text).toBe(
      ["Big O notation", "Big O counts the steps an algorithm takes.", "Simple search is O(n).", "Binary search is O(log n).", "Chapter 2", "Selection sort", "Selection sort picks the smallest item each pass."].join("\n"),
    );
    expect(lineageRows(app)).toEqual([
      [bigO, merged],
      [selection, merged],
    ]);
  });

  it("takes a title from --title and archives every group left empty", async () => {
    const app = appWithBooks();
    await recall(app, "tree", "merge", id(app, "Binary search"), "--title", "Searching and sorting", id(app, "Big O notation"), id(app, "Selection sort"));
    expect(app.printed[0]).toBe("Merged Binary search, Big O notation and Selection sort into Searching and sorting, and archived the group Sorting it left empty.");
    expect(studiedOutline(app)).toEqual(["Searching", "  Searching and sorting", "Recursion"]);
  });

  it("offers the merged concept for review with the reviews of every concept merged into it", async () => {
    const app = appWithBooks();
    const [binary, recursion] = [idOf(app, "Binary search"), idOf(app, "Recursion")];
    insertReview(app.db, { node: recursion, endedAt: monday, rating: 2 });
    insertReview(app.db, { node: binary, endedAt: tuesday, rating: 4 });
    await recall(app, "tree", "merge", String(binary), String(recursion));
    expect(reviewDatesOf(app, idOf(app, "Binary search"))).toEqual([monday, tuesday]);
    expect(reviewDatesOf(app, binary)).toBeUndefined();
    expect(reviewDatesOf(app, recursion)).toBeUndefined();
  });

  it("refuses concepts of different books, groups, and a concept listed twice", async () => {
    const app = appWithBooks();
    const [binary, breadth, searching] = [id(app, "Binary search"), id(app, "Breadth-first search"), id(app, "Searching")];
    await expectRefused(app, ["tree", "merge", binary, breadth], `Binary search (${binary}) and Breadth-first search (${breadth}) are in different books, and only concepts of one book can merge.`);
    await expectRefused(app, ["tree", "merge", searching, binary], `Searching (${searching}) is a group, and only concepts can be merged.`);
    await expectRefused(app, ["tree", "merge", binary, binary], `${binary} is listed twice.`);
  });

  it("shows its usage with fewer than two concepts", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "merge", id(app, "Binary search"))).toBe(2);
    expect(app.warned).toEqual(["recall: give at least two concepts to merge.", "usage: recall tree merge <id> <id>… [--title <title>]"]);
  });
});

describe("recall tree archive and restore", () => {
  it("stops studying and showing an archived concept but keeps its history, and shows it marked with --all", async () => {
    const app = appWithBooks();
    const recursion = idOf(app, "Recursion");
    insertReview(app.db, { node: recursion, endedAt: monday, rating: 3 });
    expect(await recall(app, "tree", "archive", String(recursion))).toBe(0);
    expect(app.printed).toEqual(["Archived Recursion."]);
    expect(studiedOutline(app)).not.toContain("Recursion");
    expect(reviewDatesOf(app, recursion)).toBeUndefined();
    expect(app.db.prepare("select count(*) from attempt where node_id = ?").pluck().get(recursion)).toBe(1);

    await recall(app, "tree", "--all", "grokking");
    expect(app.printed.at(-1)).toMatch(new RegExp(`^ +${recursion}  Recursion \\(archived\\)  pp\\. 4–4`));

    expect(await recall(app, "tree", "restore", String(recursion))).toBe(0);
    expect(app.printed).toEqual(["Restored Recursion."]);
    expect(reviewDatesOf(app, recursion)).toEqual([monday]);
  });

  it("archives a group with its last concept, and restores the group with that concept", async () => {
    const app = appWithBooks();
    const selection = id(app, "Selection sort");
    await recall(app, "tree", "archive", selection);
    expect(app.printed).toEqual(["Archived Selection sort and the group Sorting it left empty."]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O notation", "Recursion"]);

    const sorting = id(app, "Sorting");
    await expectRefused(app, ["tree", "restore", sorting], `everything in Sorting (${sorting}) is archived. Restore a part of it, and the group comes back with that part.`);

    await recall(app, "tree", "restore", selection);
    expect(app.printed).toEqual(["Restored Selection sort and the group Sorting above it."]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "  Big O notation", "Sorting", "  Selection sort", "Recursion"]);
  });

  it("hides everything in an archived group, and restoring one part brings back only that part and its group", async () => {
    const app = appWithBooks();
    const searching = id(app, "Searching");
    await recall(app, "tree", "archive", searching);
    expect(studiedOutline(app)).toEqual(["Sorting", "  Selection sort", "Recursion"]);
    await recall(app, "tree", "--all", "grokking");
    expect(app.printed.slice(1, 4).map((line) => line.replace(/  pp\..*/, ""))).toEqual([
      `${searching.padStart(4)}  Searching (archived)`,
      `${id(app, "Binary search").padStart(4)}    Binary search (archived)`,
      `${id(app, "Big O notation").padStart(4)}    Big O notation (archived)`,
    ]);

    await recall(app, "tree", "restore", id(app, "Binary search"));
    expect(app.printed).toEqual(["Restored Binary search and the group Searching above it."]);
    expect(studiedOutline(app)).toEqual(["Searching", "  Binary search", "Sorting", "  Selection sort", "Recursion"]);
  });

  it("refuses to restore a part that is not archived", async () => {
    const app = appWithBooks();
    const recursion = id(app, "Recursion");
    await expectRefused(app, ["tree", "restore", recursion], `Recursion (${recursion}) is not archived.`);
  });
});

describe("recall tree help", () => {
  it("lists every way to edit a tree", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "help")).toBe(0);
    expect(app.printed.slice(1).map((line) => line.trim().split(/\s{2,}/)[0])).toEqual([
      "tree rename <id> <title…>",
      "tree move <id> <group-id|top> [<position>]",
      "tree group <title> <id>…",
      "tree add <book> <first-line>-<last-line> <title…>",
      "tree split <id> <line>",
      "tree merge <id> <id>… [--title <title>]",
      "tree archive <id>",
      "tree restore <id>",
      "tree log [<book>]",
    ]);
  });
});
