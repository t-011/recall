import { describe, expect, it } from "vitest";
import { readPdfDocument } from "../../../src/sources/pdf/document.js";
import { writeAsciiPdf } from "../../support/pdf-writer.js";

describe("readPdfDocument", () => {
  it("reads page lines, page labels and nested bookmarks with explicit and named destinations", async () => {
    const bytes = writeAsciiPdf({
      pages: [
        ["A Tiny Book"],
        ["Chapter 1", "Arrays", "An array (a block)   of slots."],
        ["1.1 Growth", "Doubling keeps appends cheap."],
        ["Chapter 2", "Lists"],
      ],
      labels: [
        { firstPage: 0, style: "r" },
        { firstPage: 1, style: "D", start: 1 },
      ],
      bookmarks: [
        { title: "Arrays", page: 1, children: [{ title: "Growth", page: 2, namedDestination: "growth" }] },
        { title: "Lists", page: 3 },
      ],
    });

    expect(await readPdfDocument(bytes)).toEqual({
      title: null,
      pages: [
        ["A Tiny Book"],
        ["Chapter 1", "Arrays", "An array (a block) of slots."],
        ["1.1 Growth", "Doubling keeps appends cheap."],
        ["Chapter 2", "Lists"],
      ],
      labels: ["i", "1", "2", "3"],
      bookmarks: [
        { title: "Arrays", page: 1, children: [{ title: "Growth", page: 2, children: [] }] },
        { title: "Lists", page: 3, children: [] },
      ],
    });
  });

  it("reads a PDF without bookmarks or labels", async () => {
    const document = await readPdfDocument(writeAsciiPdf({ pages: [["Only page"]], bookmarks: [] }));
    expect(document).toEqual({ title: null, pages: [["Only page"]], labels: null, bookmarks: [] });
  });

  it("reads the title the PDF gives itself", async () => {
    const document = await readPdfDocument(writeAsciiPdf({ pages: [["Only page"]], bookmarks: [], title: "  A Tiny   Book " }));
    expect(document.title).toBe("A Tiny Book");
  });
});
