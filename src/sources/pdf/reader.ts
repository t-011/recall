import type { Reader } from "../book.js";
import { bookFromPdf } from "./book.js";
import { readPdfDocument, type PdfDocument } from "./document.js";

export const pdfReader: Reader = {
  name: "pdf",
  reads: (fileName) => fileName.toLowerCase().endsWith(".pdf"),
  async read(bytes) {
    let document: PdfDocument;
    try {
      document = await readPdfDocument(bytes);
    } catch (error) {
      return { kind: "rejected", reason: `it is not a PDF recall can open (${error instanceof Error ? error.message : String(error)})` };
    }
    return bookFromPdf(document);
  },
};
