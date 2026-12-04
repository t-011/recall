import { expect, test } from "vitest";
import { commands } from "../../src/cli/commands/index.js";
import { runCli } from "../../src/cli/run.js";
import { writeSetting } from "../../src/db/settings.js";
import { testApp } from "../support/app.js";
import { insertApiCall, insertReview } from "../support/history.js";
import { saveDataStructures } from "../support/library.js";

const ingestedOn = new Date("2026-12-01T09:00:00");

test("with no books it says how to add one", async () => {
  const app = testApp();

  expect(await runCli(["status"], app, commands)).toBe(0);

  expect(app.printed).toEqual(['No books yet. Add one with "recall ingest <file.pdf>".', 'Run "recall help" to see every command.']);
});

test("a new book's concepts are all due, nothing is scheduled yet and nothing is spent", async () => {
  const app = testApp();
  saveDataStructures(app.db, ingestedOn);

  expect(await runCli(["status"], app, commands)).toBe(0);

  expect(app.printed).toEqual([
    'Due today: 0 reviews and 2 new concepts. Run "recall review" to start.',
    "Nothing is scheduled after today yet.",
    "Spent today: $0.00 of the $2.00 daily cap.",
    "Library: 1 book, 2 concepts.",
  ]);
});

test("shows overdue reviews, the next due date after today, and only today's spend against the cap", async () => {
  const app = testApp();
  const { queues, stacks } = saveDataStructures(app.db, ingestedOn);
  insertReview(app.db, { node: queues.id, endedAt: new Date("2026-11-20T09:00:00"), rating: 3 });
  insertReview(app.db, { node: stacks.id, endedAt: new Date("2026-12-04T08:00:00"), rating: 3 });
  insertApiCall(app.db, { at: new Date("2026-12-03T22:00:00"), costMicrousd: 900_000 });
  insertApiCall(app.db, { at: new Date("2026-12-04T08:00:00"), costMicrousd: 120_000 });
  writeSetting(app.db, "daily-cap", "1.5");

  await runCli(["status"], app, commands);

  expect(app.printed).toEqual([
    'Due today: 1 review and 0 new concepts. Run "recall review" to start.',
    "Next due after today: 2026-12-07, in 3 days.",
    "Spent today: $0.12 of the $1.50 daily cap.",
    "Library: 1 book, 2 concepts.",
  ]);
});

test("says so when nothing is due today", async () => {
  const app = testApp();
  const { queues, stacks } = saveDataStructures(app.db, ingestedOn);
  insertReview(app.db, { node: queues.id, endedAt: new Date("2026-12-04T08:00:00"), rating: 1 });
  insertReview(app.db, { node: stacks.id, endedAt: new Date("2026-12-04T08:30:00"), rating: 3 });

  await runCli(["status"], app, commands);

  expect(app.printed.slice(0, 2)).toEqual(["Nothing is due today.", "Next due after today: 2026-12-05, tomorrow."]);
});

test("recall with no command shows the status", async () => {
  const app = testApp();
  saveDataStructures(app.db, ingestedOn);

  expect(await runCli([], app, commands)).toBe(0);

  expect(app.printed[0]).toBe('Due today: 0 reviews and 2 new concepts. Run "recall review" to start.');
});

test("recall help lists status and review", async () => {
  const app = testApp();

  expect(await runCli(["help"], app, commands)).toBe(0);

  expect(app.printed.join("\n")).toMatch(/status .*show what is due/);
  expect(app.printed.join("\n")).toMatch(/review .*review the next due concept/);
});
