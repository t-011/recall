import { expect, test } from "vitest";
import { commands } from "../../src/cli/commands/index.js";
import { runCli } from "../../src/cli/run.js";
import { testApp } from "../support/app.js";

test("lists every setting with its default", async () => {
  const app = testApp();
  expect(await runCli(["config"], app, commands)).toBe(0);
  expect(app.printed).toEqual([
    "grade-override  on     after a review, let you replace the grader's grade with your own",
  ]);
});

test("a changed setting is shown from then on", async () => {
  const app = testApp();
  expect(await runCli(["config", "grade-override", "off"], app, commands)).toBe(0);
  expect(app.printed).toEqual(["grade-override is now off"]);
  app.printed.length = 0;

  await runCli(["config", "grade-override"], app, commands);
  expect(app.printed).toEqual(["off"]);
});

test("an invalid value is refused and leaves the setting alone", async () => {
  const app = testApp();
  expect(await runCli(["config", "grade-override", "sometimes"], app, commands)).toBe(2);
  expect(app.warned[0]).toContain('"sometimes" is not a valid grade-override');

  app.printed.length = 0;
  await runCli(["config", "grade-override"], app, commands);
  expect(app.printed).toEqual(["on"]);
});

test("an unknown command prints help and fails", async () => {
  const app = testApp();
  expect(await runCli(["fly"], app, commands)).toBe(2);
  expect(app.warned).toEqual(['recall: unknown command "fly"']);
  expect(app.printed[0]).toBe("usage: recall <command>\n");
});
