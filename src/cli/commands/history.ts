import { type AttemptGrade, type PastAttempt, readPastAttempts } from "../../db/attempts.js";
import { readConcept } from "../../db/library.js";
import { ratingNames } from "../../grading/rating.js";
import type { AttemptOutcome } from "../../reviews/attempt.js";
import { calendarDateOf } from "../../schedule/calendar.js";
import { type Command, UsageError } from "../command.js";
import { columns, dollars } from "../format.js";
import { parseNodeId } from "./tree-edits.js";

const outcomeNames = { finished: "graded", capped: "capped", quit: "quit", failed: "failed" } as const satisfies Record<AttemptOutcome, string>;

export const historyCommand: Command = {
  name: "history",
  usage: "history [<concept-id>]",
  summary: "list past reviews, newest first, with each grade, who gave it, its cost and its attempt id",
  async run(app, [arg, ...extra]) {
    if (extra.length > 0) throw new UsageError();
    const conceptId = arg === undefined ? undefined : parseNodeId(arg);
    const concept = conceptId === undefined ? undefined : readConcept(app.db, conceptId);
    if (conceptId !== undefined && concept === undefined) {
      app.terminal.warn(`recall: there is no concept with id ${conceptId}. Run "recall tree --all" to see every id.`);
      return 1;
    }
    const attempts = readPastAttempts(app.db, conceptId);
    if (attempts.length === 0) {
      app.terminal.print(concept === undefined ? 'No reviews yet. Run "recall review" to start.' : `No reviews of ${concept.title} yet.`);
      return 0;
    }
    const header = ["attempt", "date", "outcome", "grade", "given by", "cost", "concept"];
    for (const line of columns([header, ...attempts.map(historyRow)], [0, 5])) app.terminal.print(line);
    return 0;
  },
};

function historyRow({ id, concept, startedAt, outcome, grade, costMicrousd }: PastAttempt): string[] {
  return [
    String(id),
    calendarDateOf(startedAt),
    outcome === null ? "not ended" : outcomeNames[outcome],
    grade === null ? "" : ratingNames[grade.rating],
    grade === null ? "" : givenBy(grade),
    dollars(costMicrousd),
    concept.title,
  ];
}

function givenBy(grade: AttemptGrade): string {
  if (grade.by === "grader") return "the grader";
  if (grade.graders === null) return "you";
  return grade.graders === grade.rating ? "you and the grader" : `you, over the grader's ${ratingNames[grade.graders]}`;
}
