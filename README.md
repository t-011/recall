# recall

`recall` turns textbooks you have studied into an editable tree of concepts in SQLite. Each day it picks the next due concept, quizzes you with a Socratic tutor that never gives away the answer, scores the transcript with a separate rubric-based grader, and schedules the next review with FSRS.

```mermaid
flowchart LR
    pdf["Bookmarked PDF<br/>(pdfjs-dist)"] --> plan["Concept Planner<br/>(planning/)"]
    plan -->|"edit in $EDITOR"| db[("SQLite<br/>~/.recall/recall.db")]
    db -->|"due queue<br/>(FSRS replay)"| tutor["Socratic Tutor<br/>(reviews/)"]
    tutor <-->|"Q&A transcript"| user["You (CLI)"]
    tutor -->|"finished session"| grader["Independent Grader<br/>(grading/)"]
    grader -->|"grade 1–4 + feedback"| db
    db -->|"100+ reviews"| opt["Local FSRS Optimizer<br/>(native binding)"]
    opt -->|"tuned weights"| db
    db --> insight["Tree Suggestions<br/>(insight/)"]
```

## Design Highlights

- **Separated tutor and grader:** The tutor only probes what you remember (at most 2 narrower follow-ups per key idea, then cites the printed page numbers and moves on). A separate grader evaluates the finished transcript against the concept's 3–6 key ideas, preventing the tutor from grading leniently or leaking answers mid-session.
- **Replayed FSRS schedule:** Schedules are computed by replaying review history through `ts-fsrs`. Splitting or merging a concept preserves the review history of the concepts it came from, and overriding or regrading a past attempt recomputes the schedule cleanly.
- **Local weight optimization:** At 100 graded reviews (and each time the count doubles), `recall` fits personal FSRS weights locally via `@open-spaced-repetition/binding` without calling an LLM.
- **Subscription-backed Claude bridge:** `recall` invokes the Claude Code CLI under your existing login and explicitly strips `ANTHROPIC_API_KEY` from the child environment so a shell API key is never billed.

## Install

Requires Node.js 22.14+ and [Claude Code](https://claude.com/claude-code).

```sh
npm ci
npm run build
npm link
```

Log in to Claude Code once before running `recall`:

```sh
claude
```

Data is stored in `~/.recall/recall.db`. Set `RECALL_DB` to override the path.

## Walkthrough

```sh
# 1. Ingest a bookmarked PDF into a concept tree (opens in $EDITOR to tweak before saving)
recall ingest ~/Documents/Books/Software_Architecture_The_Hard_Parts.pdf

# 2. Inspect or reshape the tree
recall tree
recall show <concept-id>

# 3. Review the next due concept with the Socratic tutor
recall review

# 4. Inspect retention, grader agreement, tree edits, and FSRS tuning
recall stats
recall suggest
recall tune
```

During a review, answer each question in your own words. Type `/done` to finish and get graded, or `/quit` to exit without recording a grade (a session also ends after 15 answers). The grader's feedback lists every idea you missed along with its printed page numbers.

## Commands

| Command | What it does |
| --- | --- |
| `recall` | Same as `recall status`. |
| `recall status` | Shows what is due today, the next due date, and how many books and concepts you have. |
| `recall ingest <file> [--yes]` | Reads a bookmarked PDF and proposes a concept tree. Save, edit in `$EDITOR`, or cancel. `--yes` saves without prompting. |
| `recall tree [--all] [<book>]` | Prints the concept tree of each book with ids. `--all` includes archived concepts. |
| `recall tree <edit> ...` | Reshapes a tree: `rename`, `move`, `group`, `add`, `split`, `merge`, `archive`, `restore`. `recall tree log` lists edit history; `recall tree help` shows usage. |
| `recall show <id>` | Prints a concept's text with the book's line numbers so you can pick a split point. |
| `recall review` | Runs a Socratic review on the next due concept, grades it, and schedules the next review. |
| `recall history [<id>]` | Lists past reviews newest first with each grade and who assigned it. |
| `recall grade <attempt> <1-4>` | Overrides the grade on a past review and updates the schedule. |
| `recall regrade <attempt>` | Re-runs the current grader on a past transcript and compares old vs. new grades. |
| `recall suggest` | Suggests concepts to split or merge based on key-idea performance over your last 3 reviews. |
| `recall stats` | Shows review count, retention, grader agreement, ingest edit rate, and FSRS tuning state. |
| `recall tune` | Fits FSRS weights locally from your review history (never calls Claude). |
| `recall config [<setting> [<value>]]` | Shows or updates a setting (`grade-override` defaults to `on`; set `off` to lock grader scores). |
| `recall help` | Lists every command. |

## Tests

Type-checks with TypeScript and runs the full Vitest suite (271 tests across 28 files):

```sh
npm run check
```

## Layout

```text
src/
├── sources/    PDF bookmark and page-range text extraction (pdfjs-dist)
├── planning/   Chunking, concept sizing, LLM tree proposal, and $EDITOR plan files
├── library/    Concept tree model, IDs, spans, and history-preserving split/merge edits
├── reviews/    Review runner and Socratic tutor session loop
├── grading/    Independent rubric-based grader and 1–4 rating schema
├── schedule/   FSRS due queue, history replay, and local weight optimization
├── insight/    Grader agreement, ingest-change metrics, and split/merge suggestions
├── db/         SQLite schema, attempt/edit/idea/library/settings stores (better-sqlite3)
├── claude/     Claude Code CLI subprocess bridge with JSON Schema validation
└── cli/        Command parser, terminal I/O, and output formatting
test/           Unit and CLI integration tests across all modules (Vitest)
```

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

```text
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
