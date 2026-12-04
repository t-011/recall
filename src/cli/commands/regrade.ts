import { CapReached } from "../../claude/claude.js";
import { ClaudeFailure } from "../../claude/failure.js";
import { saveGraderGrade } from "../../db/attempts.js";
import { readIdeas } from "../../db/ideas.js";
import { readConcept } from "../../db/library.js";
import type { Evidence, Grader, ProposedGrade } from "../../grading/grader.js";
import { ratingNames } from "../../grading/rating.js";
import type { AttemptId } from "../../reviews/attempt.js";
import type { IdeaId } from "../../reviews/ideas.js";
import { reviewKinds } from "../../reviews/kinds.js";
import { calendarDateOf } from "../../schedule/calendar.js";
import { type App, type Command, UsageError } from "../command.js";
import { columns } from "../format.js";
import { dueDatesMovedBy, type FinishedAttempt, findFinishedAttempt, parseAttemptId, reportMovedDueDates } from "./grade.js";

export const regradeCommand: Command = {
  name: "regrade",
  usage: "regrade <attempt-id>",
  summary: "grade a past review again with its kind's current grader, and show the old grade beside the new",
  async run(app, [id, ...extra]) {
    if (id === undefined || extra.length > 0) throw new UsageError();
    const attempt = findFinishedAttempt(app, parseAttemptId(id));
    if (attempt === undefined) return 1;
    const kind = reviewKinds.find((each) => each.name === attempt.kind);
    if (kind === undefined) {
      app.terminal.warn(`recall: attempt ${attempt.id} is a ${attempt.kind} review, and this recall has no grader for that kind.`);
      return 1;
    }
    const concept = readConcept(app.db, attempt.concept.id);
    if (concept === undefined || attempt.record === null) throw new Error(`attempt ${attempt.id} is finished but its concept or record is missing`);
    const before = attempt.graderGrade;
    const ideas = before.ideas.length > 0 ? before.ideas.map(({ id, text }) => ({ id, text })) : readIdeas(app.db, concept.id);
    const now = await gradeAgain(app, kind.grader, { concept, ideas, record: attempt.record }, attempt.id);
    if (now === undefined) return 1;
    const moved = dueDatesMovedBy(app.db, () => saveGraderGrade(app.db, attempt.id, { ...now, grader: kind.grader.name, at: app.now() }));
    app.terminal.print(
      `Regraded attempt ${attempt.id} on ${concept.title} with ${kind.grader.name}. Before is the grade ${before.grader} gave on ${calendarDateOf(before.at)}.`,
    );
    app.terminal.print("");
    for (const line of sideBySide(attempt, now)) app.terminal.print(`  ${line}`);
    app.terminal.print("");
    app.terminal.print(now.feedback);
    app.terminal.print("");
    if (attempt.yours === null) reportMovedDueDates(app, moved);
    else app.terminal.print(`Your own grade, ${ratingNames[attempt.yours]}, still decides the schedule.`);
    return 0;
  },
};

async function gradeAgain(app: App, grader: Grader, evidence: Evidence, attempt: AttemptId): Promise<ProposedGrade | undefined> {
  const claude = app.claude();
  try {
    return await grader.grade(evidence, claude, attempt);
  } catch (error) {
    if (!(error instanceof CapReached || error instanceof ClaudeFailure)) throw error;
    app.terminal.warn(`recall: ${error.message}`);
    app.terminal.warn(`No new grade was added, so attempt ${attempt} keeps the grades it had.`);
    return undefined;
  }
}

function sideBySide({ graderGrade: before }: FinishedAttempt, now: ProposedGrade): string[] {
  const scoreBefore = (id: IdeaId) => before.ideas.find((idea) => idea.id === id)?.score ?? "";
  return columns([
    ["before", "now", ""],
    [ratingNames[before.rating], ratingNames[now.rating], "grade"],
    ...now.ideas.map((idea) => [scoreBefore(idea.id), idea.score, idea.text]),
  ]);
}
