import { readConceptHistories, readWeights } from "../../db/history.js";
import { listSources, readConcept } from "../../db/library.js";
import { todaysSpend } from "../../db/spend.js";
import type { Concept } from "../../library/concept.js";
import { reviewKinds } from "../../reviews/kinds.js";
import { type AttemptResult, runAttempt, sessionCommands } from "../../reviews/runner.js";
import { pickNext, reviewStatus, scheduleConcepts } from "../../schedule/queue.js";
import { type App, type Command, type ExitCode, UsageError } from "../command.js";
import { dateAndDaysAway, dollars, noBooksYet, spentToday, untilMidnight } from "../format.js";
import { suggestionsAbout } from "./suggest.js";

export const reviewCommand: Command = {
  name: "review",
  usage: "review",
  summary: "review the next due concept with a Socratic tutor",
  async run(app, args) {
    if (args.length > 0) throw new UsageError();
    if (listSources(app.db).length === 0) {
      app.terminal.print(noBooksYet);
      return 0;
    }
    const schedule = scheduleConcepts(readConceptHistories(app.db), readWeights(app.db).weights);
    const next = pickNext(schedule, app.now());
    if (next === null) {
      const { nextDueOn } = reviewStatus(schedule, app.now());
      app.terminal.print(
        nextDueOn === null ? "Nothing is due." : `Nothing is due. The next concept comes due on ${dateAndDaysAway(nextDueOn, app.now())}.`,
      );
      return 0;
    }
    const spend = todaysSpend(app.db, app.now());
    if (spend.spentMicrousd >= spend.capMicrousd) {
      app.terminal.warn(
        `recall: today's spend of ${dollars(spend.spentMicrousd)} has reached the ${dollars(spend.capMicrousd)} daily cap, so a review cannot start. ` +
          `The cap resets at midnight, ${untilMidnight(app.now())}. To review now, raise it with: recall config daily-cap <dollars>`,
      );
      return 1;
    }
    const concept = readConcept(app.db, next);
    if (concept === undefined) throw new Error(`concept ${next} is due but cannot be read`);
    const claude = app.claude();
    const [kind] = reviewKinds;
    app.terminal.print(`${concept.title} (${[concept.bookTitle, ...printedPages(concept)].join(", ")})`);
    app.terminal.print(spentToday(spend));
    app.terminal.print(`Answer in your own words. Type ${sessionCommands.finish} for your grade, or ${sessionCommands.quit} to stop without one.`);
    return reportResult(app, concept, await runAttempt({ db: app.db, claude, terminal: app.terminal, now: app.now, kind, concept }));
  },
};

function reportResult(app: App, concept: Concept, result: AttemptResult): ExitCode {
  switch (result.outcome) {
    case "graded":
      app.terminal.print(`Next review of ${concept.title}: ${dateAndDaysAway(result.dueOn, app.now())}.`);
      if (result.tunedOnReviews !== null) app.terminal.print(`The schedule was tuned to your ${result.tunedOnReviews} reviews.`);
      for (const suggestion of suggestionsAbout(app.db, concept.id)) app.terminal.print(suggestion);
      return 0;
    case "quit":
      app.terminal.print(`\nStopped without a grade, so ${concept.title} stays due.`);
      return 0;
    case "capped":
      app.terminal.warn(`recall: the daily cap stopped this review before it was graded, so ${concept.title} stays due.`);
      app.terminal.warn(result.cap.message);
      return 1;
    case "failed":
      app.terminal.warn(`recall: ${result.failure.message}`);
      app.terminal.warn(`The review stopped before it was graded, so ${concept.title} stays due. What you said is saved with attempt ${result.attemptId}.`);
      return 1;
  }
}

function printedPages({ pages }: Concept): string[] {
  if (pages === null) return [];
  return [pages.first === pages.last ? `p. ${pages.first}` : `pp. ${pages.first}–${pages.last}`];
}
