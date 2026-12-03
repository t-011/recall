import type { Reader } from "./book.js";
import { pdfReader } from "./pdf/reader.js";

export const readers: readonly Reader[] = [pdfReader];

export function readerFor(fileName: string): Reader | undefined {
  return readers.find((reader) => reader.reads(fileName));
}
