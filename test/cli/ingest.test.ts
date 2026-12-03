import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { commands } from "../../src/cli/commands/index.js";
import { runCli } from "../../src/cli/run.js";
import { listSources, readConcept, readTree } from "../../src/db/library.js";
import type { TreeNode } from "../../src/library/tree.js";
import { testApp, type TestApp } from "../support/app.js";
import { chaptersFromNewPages, writeAsciiPdf } from "../support/pdf-writer.js";
import { aboutSevenThousandChars } from "../support/prose.js";

let folder: string;
let tiny: string;
let shelf: string;
const savedVisual = process.env["VISUAL"];

const mergedText = [
  "Chapter 1",
  "Arrays",
  "An array stores values in one block of memory.",
  "1.1 Growth",
  "Doubling the block keeps appends cheap on average.",
  "Chapter 2",
  "Lists",
  "A linked list stores each value in its own node.",
].join("\n");

const shelfChapters = ["Arrays", "Lists", "Stacks", "Queues"].map((title, i) => ({ title, body: aboutSevenThousandChars(i + 1) }));

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "recall-ingest-"));
  tiny = join(folder, "tiny.pdf");
  writeFileSync(
    tiny,
    writeAsciiPdf({
      pages: [
        ["Contents", "Arrays 1", "Lists 3"],
        ["Chapter 1", "Arrays", "An array stores values in one block of memory.", "1"],
        ["1.1 Growth", "Doubling the block keeps appends cheap on aver-", "age.", "2"],
        ["Chapter 2", "Lists", "A linked list stores each value in its own node.", "3"],
        ["Index", "array, 1", "list, 3"],
      ],
      labels: [
        { firstPage: 0, style: "r" },
        { firstPage: 1, style: "D", start: 1 },
      ],
      bookmarks: [
        { title: "Contents", page: 0 },
        { title: "Arrays", page: 1, children: [{ title: "Growth", page: 2, namedDestination: "growth" }] },
        { title: "Lists", page: 3 },
        { title: "Index", page: 4 },
      ],
    }),
  );
  shelf = join(folder, "shelf.pdf");
  writeFileSync(
    shelf,
    writeAsciiPdf({ ...chaptersFromNewPages(shelfChapters), title: "Data Structures Shelf" }),
  );
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

afterEach(() => {
  if (savedVisual === undefined) delete process.env["VISUAL"];
  else process.env["VISUAL"] = savedVisual;
});

function useEditorThatReplaces(replacements: [string, string][]): void {
  const script = join(mkdtempSync(join(folder, "editor-")), "edit-plan.mjs");
  writeFileSync(
    script,
    [
      'import { readFileSync, writeFileSync } from "node:fs";',
      "const file = process.argv[2];",
      'let text = readFileSync(file, "utf8");',
      `for (const [from, to] of ${JSON.stringify(replacements)}) text = text.includes(from) ? text.replace(from, to) : text;`,
      "writeFileSync(file, text);",
    ].join("\n"),
  );
  process.env["VISUAL"] = `node "${script}"`;
}

function savedTree(app: TestApp): TreeNode[] {
  const [source] = listSources(app.db);
  if (source === undefined) throw new Error("no book saved");
  return readTree(app.db, source.id);
}

describe("recall ingest", () => {
  it("shows the proposed tree and saves it without asking when told --yes", async () => {
    const app = testApp();
    expect(await runCli(["ingest", tiny, "--yes"], app, commands)).toBe(0);
    expect(app.printed).toEqual([
      `   1  Arrays; Lists  pp. 1–3  ${mergedText.length} chars`,
      "tiny.pdf: 1 concept in 0 groups.",
      'Saved 1 concept in 0 groups. Run "recall tree" to see their ids.',
    ]);
    expect(app.questions).toEqual([]);
    const [source] = listSources(app.db);
    expect(source).toMatchObject({ reader: "pdf", fileName: "tiny.pdf", title: "tiny", ingestedAt: app.now() });
    const [concept] = savedTree(app);
    expect(concept && readConcept(app.db, concept.id)).toMatchObject({
      title: "Arrays; Lists",
      path: [],
      pages: { first: "1", last: "3" },
      text: mergedText,
    });
  });

  it("names a book by the title it gives itself", async () => {
    const app = testApp();
    await runCli(["ingest", shelf, "--yes"], app, commands);
    expect(listSources(app.db)[0]?.title).toBe("Data Structures Shelf");
  });

  it.each(["y", "yes", ""])("asks before saving and saves on %j", async (answer) => {
    const app = testApp({ answers: [answer] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(0);
    expect(app.questions).toEqual(["Save 4 concepts? [Y]es, [e]dit, [n]o "]);
    expect(savedTree(app).map((node) => node.title)).toEqual(["Arrays", "Lists", "Stacks", "Queues"]);
  });

  it("saves nothing when told no", async () => {
    const app = testApp({ answers: ["n"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(1);
    expect(app.printed.at(-1)).toBe("Nothing saved.");
    expect(listSources(app.db)).toEqual([]);
  });

  it("asks again after an answer it does not know", async () => {
    const app = testApp({ answers: ["maybe", "y"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(0);
    expect(app.printed).toContain("Answer y to save, e to edit the plan, or n to stop.");
    expect(app.questions).toHaveLength(2);
  });

  it("changes nothing when the same file is ingested again", async () => {
    const app = testApp();
    await runCli(["ingest", tiny, "--yes"], app, commands);
    const renamed = join(folder, "renamed.pdf");
    copyFileSync(tiny, renamed);
    app.printed.length = 0;

    expect(await runCli(["ingest", renamed, "--yes"], app, commands)).toBe(0);
    expect(app.printed).toEqual(["Already ingested tiny.pdf on 2026-12-04: 1 concept. Nothing changed."]);
    expect(listSources(app.db)).toHaveLength(1);
    expect(app.db.prepare("select count(*) from node").pluck().get()).toBe(1);
  });

  it("rejects a PDF without bookmarks and saves nothing", async () => {
    const flat = join(folder, "flat.pdf");
    writeFileSync(flat, writeAsciiPdf({ pages: [["Arrays"], ["Lists"]], bookmarks: [{ title: "Arrays", page: 0 }] }));
    const app = testApp();
    expect(await runCli(["ingest", flat, "--yes"], app, commands)).toBe(1);
    expect(app.warned).toEqual([
      "recall: cannot ingest flat.pdf: its bookmarks do not outline the book. recall needs a PDF whose bookmarks list its chapters and sections.",
    ]);
    expect(listSources(app.db)).toEqual([]);
  });

  it("names the kinds of file it reads when given another kind", async () => {
    const app = testApp();
    expect(await runCli(["ingest", join(folder, "notes.txt")], app, commands)).toBe(1);
    expect(app.warned).toEqual(["recall: cannot ingest notes.txt: recall reads pdf files."]);
  });

  it("says when the file does not exist", async () => {
    const app = testApp();
    const missing = join(folder, "missing.pdf");
    expect(await runCli(["ingest", missing], app, commands)).toBe(1);
    expect(app.warned).toEqual([`recall: cannot ingest ${missing}: there is no such file.`]);
  });

  it("shows its usage when no file is given", async () => {
    const app = testApp();
    expect(await runCli(["ingest"], app, commands)).toBe(2);
    expect(app.warned).toEqual(["usage: recall ingest <file> [--yes]"]);
  });
});

describe("editing the plan", () => {
  it("renames, drops and merges concepts, shows the new tree, and saves it", async () => {
    useEditorThatReplaces([
      ["keep   1  Arrays", "keep   1  Arrays and their growth"],
      ["keep   2  Lists", "drop   2  Lists"],
      ["keep   4  Queues", "merge  4  Queues"],
    ]);
    const app = testApp({ answers: ["e", "y"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(0);

    const [arrays, , stacks, queues] = shelfChapters.map(({ title, body }) => [title, ...body].join("\n"));
    const stacksAndQueues = `${stacks}\n${queues}`;
    expect(app.questions).toEqual(["Save 4 concepts? [Y]es, [e]dit, [n]o ", "Save 2 concepts? [Y]es, [e]dit, [n]o "]);
    expect(app.printed.slice(5, 8)).toEqual([
      `   1  Arrays and their growth  pp. 1–3  ${arrays?.length} chars`,
      `   2  Stacks  pp. 7–12  ${stacksAndQueues.length} chars`,
      "shelf.pdf: 2 concepts in 0 groups.",
    ]);
    const saved = savedTree(app);
    expect(saved.map((node) => node.title)).toEqual(["Arrays and their growth", "Stacks"]);
    expect(saved[1] && readConcept(app.db, saved[1].id)?.text).toBe(stacksAndQueues);
  });

  it("names the line of a plan it cannot read and asks again", async () => {
    useEditorThatReplaces([["keep   2  Lists", "squash 2  Lists"]]);
    const app = testApp({ answers: ["e", "n"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(1);
    expect(app.warned).toEqual(['recall: line 2 of the plan: "squash" is not an action. Use keep, drop or merge.']);
    expect(app.questions).toHaveLength(2);
    expect(listSources(app.db)).toEqual([]);
  });

  it("reopens a plan it could not read with the edits left in", async () => {
    useEditorThatReplaces([
      ["squash", "drop  "],
      ["keep   2  Lists", "squash 2  Lists"],
    ]);
    const app = testApp({ answers: ["e", "e", "y"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(0);
    expect(savedTree(app).map((node) => node.title)).toEqual(["Arrays", "Stacks", "Queues"]);
  });

  it("leaves the plan unchanged when the editor fails", async () => {
    process.env["VISUAL"] = "false";
    const app = testApp({ answers: ["e", "y"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(0);
    expect(app.warned).toEqual(["recall: the editor did not finish, so the plan is unchanged."]);
    expect(savedTree(app)).toHaveLength(4);
  });

  it("saves nothing when the plan leaves out every concept", async () => {
    useEditorThatReplaces(shelfChapters.map(({ title }, i): [string, string] => [`keep   ${i + 1}  ${title}`, `drop   ${i + 1}  ${title}`]));
    const app = testApp({ answers: ["e"] });
    expect(await runCli(["ingest", shelf], app, commands)).toBe(1);
    expect(app.printed.slice(-2)).toEqual(["The plan leaves out every concept.", "Nothing saved."]);
    expect(listSources(app.db)).toEqual([]);
  });
});
