import { expect, test } from "vitest";
import { commands } from "../../src/cli/commands/index.js";
import { runCli } from "../../src/cli/run.js";
import { testApp } from "../support/app.js";

test("lists every setting with its default", async () => {
  const app = testApp();
  expect(await runCli(["config"], app, commands)).toBe(0);
  expect(app.printed).toEqual([
    "daily-cap       2      US dollars recall may spend on Claude each day",
    "grade-override  on     after a review, let you replace the grader's grade with your own",
  ]);
});

test("a changed setting is shown from then on", async () => {
  const app = testApp();
  expect(await runCli(["config", "grade-override", "off"], app, commands)).toBe(0);
  expect(await runCli(["config", "daily-cap", "3.5"], app, commands)).toBe(0);
  app.printed.length = 0;

  await runCli(["config", "grade-override"], app, commands);
  await runCli(["config", "daily-cap"], app, commands);
  expect(app.printed).toEqual(["off", "3.5"]);
});

test("an invalid value is refused and leaves the setting alone", async () => {
  const app = testApp();
  expect(await runCli(["config", "daily-cap", "lots"], app, commands)).toBe(2);
  expect(app.warned[0]).toContain('"lots" is not a valid daily-cap');

  app.printed.length = 0;
  await runCli(["config", "daily-cap"], app, commands);
  expect(app.printed).toEqual(["2"]);
});

test("an unknown command prints help and fails", async () => {
  const app = testApp();
  expect(await runCli(["fly"], app, commands)).toBe(2);
  expect(app.warned).toEqual(['recall: unknown command "fly"']);
  expect(app.printed[0]).toBe("usage: recall <command>\n");
});
