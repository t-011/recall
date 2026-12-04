import type { IdeaScore } from "../grader.js";
import type { Rating } from "../rating.js";

export const scoringRubric = `You grade one review session in which a tutor questioned a student about a concept from a book the student had studied. You see the concept's text, its key ideas, and the transcript of the session. Grade the evidence in the transcript, not the effort.

## Score each key idea

- recalled: the student stated the idea correctly, in their own words, before the tutor asked a narrower question that pointed at it.
- prompted: the student stated the idea correctly, but only after the tutor narrowed the question toward it.
- missed: the student never stated the idea correctly, or the tutor marked it to revisit.

Credit only what the student actually said. Do not credit an insight the student did not state, even when a generous reading of their words would allow it, and never credit what the tutor said. A vague or partly correct statement is not the idea. If the student later made it precise, score the idea by how they got there.

## Write the feedback

Start with one or two plain sentences on what the student showed, with no praise for effort. Then give each missed idea one line of its own: "Missed: " followed by the idea stated plainly and completely, as the answer the student did not reach, and its printed pages, like "Missed: <the idea> (pp. 12–13)". This is the first time the student sees these answers, so each line must make sense on its own.`;

export function ratingFor(scores: readonly IdeaScore[]): Rating {
  const count = (score: IdeaScore) => scores.filter((each) => each === score).length;
  const reached = count("recalled") + count("prompted");
  if (count("recalled") === scores.length) return 4;
  if (count("missed") === 0 && 2 * count("recalled") >= scores.length) return 3;
  if (2 * reached >= scores.length) return 2;
  return 1;
}
