import { describe, expect, it } from "vitest";
import { appWithBooks, idOf, recall } from "../support/library.js";

describe("recall show", () => {
  it("prints a concept's book, group, pages and lines, then its text with the book's line numbers", async () => {
    const app = appWithBooks();
    expect(await recall(app, "show", String(idOf(app, "Big O notation")))).toBe(0);
    expect(app.printed).toEqual([
      "Big O notation",
      "Book:  Grokking Basics (grokking.pdf)",
      "Group: Searching",
      "Pages: 2–2",
      "Lines: 5–8",
      "",
      "5  Big O notation",
      "6  Big O counts the steps an algorithm takes.",
      "7  Simple search is O(n).",
      "8  Binary search is O(log n).",
    ]);
  });

  it("says when a concept sits at the top level, lines up the gutter, and leaves out pages a book does not have", async () => {
    const app = appWithBooks();
    await recall(app, "show", String(idOf(app, "Recursion")));
    expect(app.printed.slice(2, 4)).toEqual(["Group: none, it is at the top level", "Pages: 4–4"]);
    expect(app.printed.slice(6)).toEqual(["12  Chapter 3", "13  Recursion", "14  A recursive function calls itself.", "15  Every recursion needs a base case."]);

    await recall(app, "show", String(idOf(app, "Dijkstra")));
    expect(app.printed.slice(0, 4)).toEqual(["Dijkstra", "Book:  Graph Notes (graphs.pdf)", "Group: Weighted", "Lines: 3–4"]);
  });

  it("marks an archived concept", async () => {
    const app = appWithBooks();
    const recursion = String(idOf(app, "Recursion"));
    await recall(app, "tree", "archive", recursion);
    expect(await recall(app, "show", recursion)).toBe(0);
    expect(app.printed[0]).toBe("Recursion (archived)");
  });

  it("refuses a group or an id that names nothing, and shows its usage for anything but an id", async () => {
    const app = appWithBooks();
    expect(await recall(app, "show", "999")).toBe(1);
    expect(app.warned).toEqual(['recall: there is no concept with id 999. Run "recall tree --all" to see every id.']);

    const searching = idOf(app, "Searching");
    expect(await recall(app, "show", String(searching))).toBe(1);
    expect(app.warned).toEqual([`recall: Searching (${searching}) is a group. Run "recall tree" to see the concepts in it.`]);

    expect(await recall(app, "show", "big-o")).toBe(2);
    expect(app.warned).toEqual(['recall: "big-o" is not an id. Run "recall tree" to see the id of every part.', "usage: recall show <id>"]);
  });
});
