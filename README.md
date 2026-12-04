# recall

recall turns textbooks you have studied into a tree of concepts. Each day it quizzes you on one due concept at a time with a Socratic tutor. An independent grader then gives you a grade from 1 to 4, and recall schedules the next review with FSRS.

## Install

You need Node.js 22.14 or later and Claude Code.

1. Install the dependencies and build:

	```sh
	npm ci
	npm run build
	npm link
	```

2. Install [Claude Code](https://claude.com/claude-code), then run it once to log in:

	```sh
	claude
	```

recall asks Claude through your own Claude Code login, so reviews count toward the same usage limits as the rest of your Claude use. recall hides `ANTHROPIC_API_KEY` from Claude Code, so a key set in your shell is never billed.

recall keeps its data in `~/.recall/recall.db`. To use another file, set `RECALL_DB`.

## Commands

| Command | What it does |
| --- | --- |
| `recall` | Same as `recall status`. |
| `recall status` | Shows what is due today, the next due date, and how many books and concepts you have. |
| `recall ingest <file> [--yes]` | Reads a bookmarked PDF and proposes a concept tree. You can save it, edit it in your editor, or stop. `--yes` saves without asking. |
| `recall tree [--all] [<book>]` | Shows the concept tree of each book, with the id of every part. `--all` also shows archived parts. |
| `recall tree <edit> …` | Reshapes a tree: `rename`, `move`, `group`, `add`, `split`, `merge`, `archive` and `restore`. `recall tree log` lists every edit, and `recall tree help` shows how to call each one. A split or merged concept keeps the reviews of the concepts it came from. |
| `recall show <id>` | Shows a concept's text with the book's line numbers, to pick a line to split at. |
| `recall review` | Reviews the next due concept with the Socratic tutor, grades it, and shows the next due date. |
| `recall history [<id>]` | Lists past reviews, newest first, with each one's grade and who gave it. |
| `recall grade <attempt> <1-4>` | Sets your own grade on a past review. Your grade decides the schedule. |
| `recall regrade <attempt>` | Grades a past review again with the current grader, and shows the old grade beside the new one. |
| `recall suggest` | Suggests concepts to split or merge, from how you did on their key ideas in your last 3 reviews. |
| `recall stats` | Shows your reviews and retention, how often you agreed with the grader, how much of each ingested tree you changed, and the state of the schedule. |
| `recall tune` | Fits the schedule to your own reviews now. recall also does this by itself at 100 graded reviews, and again each time the count doubles. It runs on your machine and never calls Claude. |
| `recall config [<setting> [<value>]]` | Shows or changes a setting. |
| `recall help` | Lists every command. |

In a review, answer each question in your own words. Type `/done` when you want your grade, or `/quit` to stop without one. A session also ends after 15 answers. The tutor never gives the answer. The grader's feedback names each idea you missed, with its pages.

Settings:

- `grade-override` lets you accept the grader's grade or type your own after each review, and allows `recall grade` later. The default is `on`. Turn it off if you want the grader's grade to stand every time, so that you can't let yourself off easy.

## Credits

The tutor prompt in `src/reviews/socratic/prompt.ts` is adapted from the [socratic-tutor skill in janestreet/agent_skills](https://github.com/janestreet/agent_skills/tree/main/socratic-tutor). The grading rule against crediting an insight the student did not state, in `src/grading/socratic-rubric-1/rubric.ts`, comes from the same skill. Rules that recall keeps use the skill's wording. recall changes the skill as follows:

- It removes the intent guard, the diagnostic, the skill map and its levels, spaced review, the final assessment, and the save and resume commands.
- It scopes each session to one concept, the concept's text with printed page numbers, and the concept's 3 to 6 key ideas.
- It opens by asking the student to say what they remember about the concept in their own words.
- The tutor never gives the answer. After at most 2 narrower questions on an idea, it marks the idea to revisit, names its printed pages, and moves on. The skill explains the answer after 2 or 3 failed attempts instead.
- The tutor never grades. A separate grader scores each idea and gives the missed answers in its feedback. The skill's levels and level rules are gone.
- It removes the short explanations of new material, the practical exercises, and the "show progress", "harder", "easier", "just tell me", "save state", and "resume from:" commands. When asked to just tell the answer, the tutor says the answer comes with the grade.
- It moves on from an idea that the student has already explained without being asked.
- The tutor ends the session by marking its reply as finished.

The skill is used under the MIT License:

```
The MIT License

Copyright (c) 2026 Jane Street Group, LLC <opensource-contacts@janestreet.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
