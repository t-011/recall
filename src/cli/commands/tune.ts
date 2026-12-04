import { countReviews, readConceptHistories, readWeights, saveWeights } from "../../db/history.js";
import { reviewsBeforeFirstTuning, reviewsForNextTuning, tuneWeights } from "../../schedule/tuning.js";
import { type Command, UsageError } from "../command.js";
import { plural } from "../format.js";

export const tuneCommand: Command = {
  name: "tune",
  usage: "tune",
  summary: "fit the schedule to your graded reviews now, without Claude",
  async run(app, args) {
    if (args.length > 0) throw new UsageError();
    const reviewCount = countReviews(app.db);
    if (reviewCount < reviewsBeforeFirstTuning) {
      app.terminal.warn(
        `recall: tuning needs ${reviewsBeforeFirstTuning} graded reviews and you have ${reviewCount}, ${reviewsBeforeFirstTuning - reviewCount} short. ` +
          `recall tunes by itself at ${reviewsBeforeFirstTuning}, and until then the schedule uses the FSRS default weights.`,
      );
      return 1;
    }
    saveWeights(app.db, { weights: await tuneWeights(readConceptHistories(app.db)), reviewCount, at: app.now() });
    app.terminal.print(
      `Tuned the schedule to your ${plural(reviewCount, "graded review")}. recall tunes it again by itself at ${reviewsForNextTuning(readWeights(app.db))}.`,
    );
    return 0;
  },
};
