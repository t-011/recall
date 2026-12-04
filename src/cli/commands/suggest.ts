import { readIdeaScoresByConcept } from "../../db/attempts.js";
import { readBookTrees, readConcept } from "../../db/library.js";
import type { Db } from "../../db/open.js";
import { type ConceptEvidence, gradedReviewsToJudgeBy, involves, smallConceptChars, suggestChanges, type Suggestion } from "../../insight/suggestions.js";
import type { NodeId } from "../../library/ids.js";
import { type Command, UsageError } from "../command.js";
import { plural } from "../format.js";

export const suggestCommand: Command = {
  name: "suggest",
  usage: "suggest",
  summary: "list the concepts your grades suggest splitting or merging, with the command for each",
  async run(app, args) {
    if (args.length > 0) throw new UsageError();
    const suggestions = currentSuggestions(app.db);
    if (suggestions.length === 0) {
      app.terminal.print(`No suggestions. recall suggests a split or a merge once a concept's last ${gradedReviewsToJudgeBy} graded reviews point to one.`);
      return 0;
    }
    for (const suggestion of suggestions) app.terminal.print(describeSuggestion(suggestion));
    return 0;
  },
};

export function suggestionsAbout(db: Db, concept: NodeId): string[] {
  return currentSuggestions(db)
    .filter((suggestion) => involves(suggestion, concept))
    .map(describeSuggestion);
}

function currentSuggestions(db: Db): Suggestion[] {
  const evidence = [...readIdeaScoresByConcept(db)].flatMap(([id, scoresNewestFirst]): [NodeId, ConceptEvidence][] => {
    const concept = readConcept(db, id);
    return concept === undefined ? [] : [[id, { chars: concept.text.length, scoresNewestFirst }]];
  });
  return suggestChanges(readBookTrees(db), new Map(evidence));
}

function describeSuggestion(suggestion: Suggestion): string {
  const lastReviews = `your last ${gradedReviewsToJudgeBy} reviews`;
  switch (suggestion.kind) {
    case "split": {
      const { concept, leading, ideas, atLine } = suggestion;
      const [first, other] = ideas;
      const pattern =
        leading === "recalled"
          ? `you recalled its first ${plural(first, "idea")} and needed help with the other ${other}`
          : `you needed help with its first ${plural(first, "idea")} and recalled the other ${other}`;
      return (
        `Split ${concept.title} (${concept.id})? On each of ${lastReviews} ${pattern}. ` +
        `recall cannot tell where in the text they divide, so this cuts it at its middle line: recall tree split ${concept.id} ${atLine + 1}`
      );
    }
    case "merge": {
      const [first, second] = suggestion.concepts;
      return (
        `Merge ${first.title} (${first.id}) and ${second.title} (${second.id})? Both are under ${smallConceptChars} characters, ` +
        `and you recalled every idea of both on each of ${lastReviews}. To join them: recall tree merge ${first.id} ${second.id}`
      );
    }
  }
}
