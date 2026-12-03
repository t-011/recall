import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { migrations } from "./schema.js";

export type Db = Database.Database;

export class NewerSchemaError extends Error {
  constructor(readonly found: number) {
    super(`this database was written by a newer recall (schema ${found}, this recall knows ${migrations.length})`);
  }
}

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = wal");
  db.pragma("foreign_keys = on");
  try {
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

function migrate(db: Db): void {
  const version = z.number().int().parse(db.pragma("user_version", { simple: true }));
  if (version > migrations.length) throw new NewerSchemaError(version);
  migrations.slice(version).forEach((sql, index) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version + index + 1}`);
    })();
  });
}
