import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parse } from "@babel/parser";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "..");

function typescriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return typescriptFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

test("source and tests carry no comments", () => {
  const found = ["src", "test"].flatMap((folder) =>
    typescriptFiles(join(root, folder)).flatMap((file) => {
      const comments = parse(readFileSync(file, "utf8"), { sourceType: "module", plugins: ["typescript"] }).comments ?? [];
      return comments.map((comment) => `${relative(root, file)}:${comment.loc?.start.line ?? 0}`);
    }),
  );
  expect(found).toEqual([]);
});
