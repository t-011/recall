import { describe, expect, it } from "vitest";
import { testApp } from "../support/app.js";
import { appWithBooks, idOf, recall } from "../support/library.js";

describe("recall tree log", () => {
  it("lists a book's edits newest first, each with its time, kind and what it did in words", async () => {
    const app = appWithBooks();
    const at = (time: string) => app.setNow(new Date(`2026-12-04T${time}:00`));
    at("10:00");
    await recall(app, "tree", "split", String(idOf(app, "Big O notation")), "7");
    at("10:05");
    await recall(app, "tree", "rename", String(idOf(app, "Recursion")), "Recursion basics");
    at("10:10");
    await recall(app, "tree", "group", "Linear", String(idOf(app, "Sorting")), String(idOf(app, "Recursion basics")));
    at("10:15");
    await recall(app, "tree", "move", String(idOf(app, "Recursion basics")), "top", "1");
    at("10:20");
    await recall(app, "tree", "add", "grokking", "16-16", "Index");
    at("10:25");
    await recall(app, "tree", "merge", String(idOf(app, "Binary search")), String(idOf(app, "Big O notation (1 of 2)")));
    at("10:30");
    await recall(app, "tree", "archive", String(idOf(app, "Selection sort")));
    at("10:35");
    await recall(app, "tree", "restore", String(idOf(app, "Selection sort")));

    expect(await recall(app, "tree", "log", "grokking")).toBe(0);
    expect(app.printed).toEqual([
      "Grokking Basics (grokking.pdf)",
      "2026-12-04 10:35  restore  restored Selection sort and the groups Linear and Sorting above it",
      "2026-12-04 10:30  archive  archived Selection sort and the groups Sorting and Linear it left empty",
      "2026-12-04 10:25  merge    merged Binary search and Big O notation (1 of 2) into Binary search",
      "2026-12-04 10:20  add      added Index from line 16",
      "2026-12-04 10:15  move     moved Recursion basics from position 2 in Linear to position 1 at the top level",
      "2026-12-04 10:10  group    grouped Sorting and Recursion basics into the new group Linear",
      "2026-12-04 10:05  rename   renamed Recursion to Recursion basics",
      "2026-12-04 10:00  split    split Big O notation at line 7 into 2 concepts",
      "2026-12-01 09:00  ingest   ingested 4 concepts in 2 groups",
    ]);
  });

  it("lists every book's edits without a book, and refuses a book that matches nothing", async () => {
    const app = appWithBooks();
    expect(await recall(app, "tree", "log")).toBe(0);
    expect(app.printed).toEqual([
      "Grokking Basics (grokking.pdf)",
      "2026-12-01 09:00  ingest  ingested 4 concepts in 2 groups",
      "",
      "Graph Notes (graphs.pdf)",
      "2026-12-02 09:00  ingest  ingested 2 concepts in 1 group",
    ]);

    expect(await recall(app, "tree", "log", "cooking")).toBe(1);
    expect(app.warned).toEqual(['recall: no book matches "cooking". Run "recall tree" to list them all.']);
  });

  it("says how to add a book when there is none", async () => {
    const app = testApp();
    expect(await recall(app, "tree", "log")).toBe(0);
    expect(app.printed).toEqual(['No books yet. Add one with "recall ingest <file.pdf>".']);
  });
});
