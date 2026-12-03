import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commands } from "../../src/cli/commands/index.js";
import { runCli } from "../../src/cli/run.js";
import { testApp, type TestApp } from "../support/app.js";
import { chaptersFromNewPages, writeAsciiPdf, type ChapterSpec } from "../support/pdf-writer.js";
import { plainLines, plainTextOfAbout } from "../support/prose.js";

let folder: string;
let garden: string;
let shelf: string;

const intro = plainLines(3, 1);
const breadthFirst = plainTextOfAbout(12000, 2);
const depthFirst = plainTextOfAbout(12000, 3);
const heaps = plainTextOfAbout(8000, 4);
const stacks = plainTextOfAbout(8000, 5);
const queues = plainTextOfAbout(8000, 6);
const deques = plainTextOfAbout(8000, 7);
const gardenChapters: ChapterSpec[] = [
  {
    title: "Graphs",
    body: intro,
    children: [
      { title: "Breadth First", body: breadthFirst },
      { title: "Depth First", body: depthFirst },
    ],
  },
  { title: "Heaps", body: heaps },
];
const shelfChapters: ChapterSpec[] = [
  { title: "Stacks", body: stacks },
  { title: "Queues", body: queues },
  { title: "Deques", body: deques },
];

const charsOf = (...parts: [string, string[]][]) => parts.flatMap(([title, body]) => [title, ...body]).join("\n").length;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "recall-tree-"));
  garden = join(folder, "garden.pdf");
  writeFileSync(garden, writeAsciiPdf({ ...chaptersFromNewPages(gardenChapters), title: "Graph Gardens" }));
  shelf = join(folder, "shelf.pdf");
  writeFileSync(shelf, writeAsciiPdf(chaptersFromNewPages(shelfChapters)));
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function appWithBooks(...files: string[]): Promise<TestApp> {
  const app = testApp();
  for (const file of files) expect(await runCli(["ingest", file, "--yes"], app, commands)).toBe(0);
  app.printed.length = 0;
  return app;
}

describe("recall tree", () => {
  it("says how to add a book when there is none", async () => {
    const app = testApp();
    expect(await runCli(["tree"], app, commands)).toBe(0);
    expect(app.printed).toEqual(['No books yet. Add one with "recall ingest <file.pdf>".']);
  });

  it("prints every saved book with the id of each group and concept", async () => {
    const app = await appWithBooks(garden, shelf);
    expect(await runCli(["tree"], app, commands)).toBe(0);
    expect(app.printed).toEqual([
      "Graph Gardens (garden.pdf)",
      "   1  Graphs",
      `   2    Graphs  pp. 1–5  ${charsOf(["Graphs", intro], ["Breadth First", breadthFirst])} chars`,
      `   3    Depth First  pp. 6–9  ${charsOf(["Depth First", depthFirst])} chars`,
      `   4  Heaps  pp. 10–12  ${charsOf(["Heaps", heaps])} chars`,
      "",
      "shelf (shelf.pdf)",
      `   5  Stacks  pp. 1–3  ${charsOf(["Stacks", stacks])} chars`,
      `   6  Queues  pp. 4–6  ${charsOf(["Queues", queues])} chars`,
      `   7  Deques  pp. 7–9  ${charsOf(["Deques", deques])} chars`,
    ]);
  });

  it("prints only the books whose title or file name holds the words given, in any case", async () => {
    const app = await appWithBooks(garden, shelf);
    await runCli(["tree", "graph", "GARDENS"], app, commands);
    expect(app.printed[0]).toBe("Graph Gardens (garden.pdf)");
    expect(app.printed).not.toContain("shelf (shelf.pdf)");

    app.printed.length = 0;
    await runCli(["tree", "SHELF.pdf"], app, commands);
    expect(app.printed[0]).toBe("shelf (shelf.pdf)");
    expect(app.printed).toHaveLength(4);
  });

  it("fails when no book matches", async () => {
    const app = await appWithBooks(garden);
    expect(await runCli(["tree", "cooking"], app, commands)).toBe(1);
    expect(app.warned).toEqual(['recall: no book matches "cooking". Run "recall tree" to list them all.']);
  });
});
