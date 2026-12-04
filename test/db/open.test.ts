import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { NewerSchemaError, openDb } from "../../src/db/open.js";

function tempDbPath(): string {
  return join(mkdtempSync(join(tmpdir(), "recall-")), "nested", "recall.db");
}

test("opening creates the file and its folder, and reopening keeps the data", () => {
  const path = tempDbPath();
  const first = openDb(path);
  first.prepare("insert into setting (key, value) values ('grade-override', 'off')").run();
  first.close();

  const second = openDb(path);
  expect(second.prepare("select value from setting where key = 'grade-override'").pluck().get()).toBe("off");
  second.close();
});

test("a database from a newer recall is refused", () => {
  const path = tempDbPath();
  const db = openDb(path);
  db.pragma("user_version = 999");
  db.close();

  expect(() => openDb(path)).toThrow(NewerSchemaError);
});
