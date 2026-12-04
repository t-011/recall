# recall

recall turns textbooks you have studied into a tree of concepts. Each day it quizzes you on one due concept at a time with a Socratic tutor. An independent grader then gives you a grade from 1 to 4, and recall schedules the next review with FSRS.

## Install

You need Node.js 22.14 or later and an Anthropic API key.

1. Install the dependencies and build:

	```sh
	npm ci
	npm run build
	npm link
	```

2. Set your API key:

	```sh
	export ANTHROPIC_API_KEY=<your key>
	```

recall keeps its data in `~/.recall/recall.db`. To use another file, set `RECALL_DB`.

## Commands

| Command | What it does |
| --- | --- |
| `recall` | Same as `recall status`. |
| `recall status` | Shows what is due today, the next due date, today's spend against the daily cap, and how many books and concepts you have. |
| `recall ingest <file> [--yes]` | Reads a bookmarked PDF and proposes a concept tree. You can save it, edit it in your editor, or stop. `--yes` saves without asking. |
| `recall tree [<book>]` | Shows the concept tree of each book, with the id of every part. |
| `recall review` | Reviews the next due concept with the Socratic tutor, grades it, and shows the next due date. |
| `recall config [<setting> [<value>]]` | Shows or changes a setting. |
| `recall help` | Lists every command. |

In a review, answer each question in your own words. Type `/done` when you want your grade, or `/quit` to stop without one. A session also ends after 15 answers. The tutor never gives the answer. The grader's feedback names each idea you missed, with its pages.

Settings:

- `daily-cap` is the most recall may spend on Claude each day, in US dollars. The default is `2`. A review stops when it reaches the cap, and the concept stays due.
- `grade-override` lets you accept the grader's grade or type your own after each review. The default is `on`.

## Credits

The tutor prompt in `src/reviews/socratic/prompt.ts` is adapted from the [socratic-tutor skill in janestreet/agent_skills](https://github.com/janestreet/agent_skills/tree/main/socratic-tutor). The grading rule against crediting an insight the student did not state, in `src/grading/socratic-rubric-1/rubric.ts`, comes from the same skill. Rules that recall keeps use the skill's wording. recall changes the skill as follows:

- It removes the intent guard, the diagnostic, the skill map and its levels, spaced review, the final assessment, and the save and resume commands.
- It scopes each session to one concept, the concept's text with printed page numbers, and the concept's 3 to 6 key ideas.
- It opens by asking the student to say what they remember about the concept in their own words.
- The tutor never gives the answer. After at most 2 narrower questions on an idea, it marks the idea to revisit, names its printed pages, and moves on. The skill explains the answer after 2 or 3 failed attempts instead.
- The tutor never grades. A separate grader scores each idea and gives the missed answers in its feedback. The skill's levels and level rules are gone.
- It removes the short explanations of new material, the practical exercises, and the "show progress", "harder", "easier", "just tell me", "save state", and "resume from:" commands. When asked to just tell the answer, the tutor says the answer comes with the grade.
- It moves on from an idea that the student has already explained without being asked.
- It ends the session with an `end_session` tool.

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
