import { z } from "zod";
import { parseSettings, type Settings } from "../settings.js";
import type { Db } from "./open.js";

const settingRow = z.object({ key: z.string(), value: z.string() });

export function readSettings(db: Db): Settings {
  const rows = z.array(settingRow).parse(db.prepare("select key, value from setting").all());
  return parseSettings(new Map(rows.map(({ key, value }) => [key, value])));
}

export function writeSetting(db: Db, key: string, value: string): void {
  db.prepare("insert into setting (key, value) values (?, ?) on conflict (key) do update set value = excluded.value").run(key, value);
}
