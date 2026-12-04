import { readConceptHistories, readWeights } from "../../db/history.js";
import { listSources } from "../../db/library.js";
import { todaysSpend } from "../../db/spend.js";
import { reviewStatus, scheduleConcepts } from "../../schedule/queue.js";
import { type Command, UsageError } from "../command.js";
import { dateAndDaysAway, noBooksYet, plural, spentToday } from "../format.js";

export const statusCommand: Command = {
  name: "status",
  usage: "status",
  summary: "show what is due and what recall has spent today (the default)",
  async run(app, args) {
    if (args.length > 0) throw new UsageError();
    const books = listSources(app.db).length;
    if (books === 0) {
      app.terminal.print(noBooksYet);
      app.terminal.print('Run "recall help" to see every command.');
      return 0;
    }
    const schedule = scheduleConcepts(readConceptHistories(app.db), readWeights(app.db).weights);
    const { dueToday, newConcepts, nextDueOn } = reviewStatus(schedule, app.now());
    app.terminal.print(
      dueToday + newConcepts === 0
        ? "Nothing is due today."
        : `Due today: ${plural(dueToday, "review")} and ${plural(newConcepts, "new concept")}. Run "recall review" to start.`,
    );
    app.terminal.print(nextDueOn === null ? "Nothing is scheduled after today yet." : `Next due after today: ${dateAndDaysAway(nextDueOn, app.now())}.`);
    app.terminal.print(spentToday(todaysSpend(app.db, app.now())));
    app.terminal.print(`Library: ${plural(books, "book")}, ${plural(schedule.length, "concept")}.`);
    return 0;
  },
};
