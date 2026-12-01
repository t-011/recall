# recall: handoff

*Written 2 Dec 2026, for the next agent working on this project.*

**Read [SPEC.md](SPEC.md) first.** It holds the architecture, modules, edge cases, schema, CLI commands and milestones. This file only covers what the spec doesn't: why the project exists, what's already decided and why, the user's preferences, and where to start.

---

## Current state

- This folder holds only `SPEC.md` and this file. **No code, no Cargo workspace, no git repo yet.**
- Both Mermaid diagrams in the spec were checked and render without errors.
- Nothing has been built or tested.

## Why this project exists

1. **A tool the user will actually use.** The user is a software engineering student who wants to revise concepts they've already learned (DSA, C++ quirks, etc.) for real understanding, not just recall. Their reasoning: people write less code by hand now, but you still need to understand the concepts to read and debug code.
2. **Portfolio for internship applications.** It's the user's main project for applying to AI and ed-tech companies. It replaced an earlier idea (an AI Arabic-practice app). What makes it count on a resume:
   - **The grader eval** (SPEC §5.10): a measured "the grader matches my grades X% of the time" is the headline result.
   - **Real users:** a handful of classmates preparing for coding interviews.
   - **Easy to try:** a demo GIF in the README (`vhs` or `asciinema`) and a one-line install (`cargo install` / Homebrew).

The user's DSA study plan is at `../../learning/PLAN.md`. It gives roughly two weeks to one project, which is why the milestones are cut small. Their own DSA material is the natural first PDF to ingest and test with.

## Decisions already made (don't reopen these without asking)

| Decision | Why |
|---|---|
| **CLI first, not a web app** | The user pushed back on a web app. A single binary runs everywhere, review sessions are back-and-forth text, and they live in the terminal. A full-screen TUI, then a Rust GPUI app, may come later, which is why `recall-core` must stay free of any CLI code. |
| **Rust** | User's choice (they want GPUI later and have Rust experience). Anthropic has no official Rust SDK, so `llm` calls the HTTP API directly. |
| **SQLite from day one** | The user first floated "JSON at first, then SQLite". The spec goes straight to SQLite because the data is relational and the review log must be kept permanently, and the user accepted the spec. If they bring JSON up again, explain the trade-off rather than silently switching. |
| **Table of contents first** | The user's idea: if the PDF has a table of contents, use it and tweak it. **The user said they'll work out the tweak logic themselves later**, so build the ladder in SPEC §5.3 but don't over-design the cleanup step without asking them. |
| **Only leaves are scheduled; FSRS grades are 1–4** | The user first described a 1–5 or 1–10 scale. The FSRS library's 1–4 rating was agreed. |
| **Separate tutor and grader calls** | The user's plan: a strong model (they named Opus 5.5 or Fable 5.2) runs the Socratic session, and grading happens at the end, possibly by a different model later. The spec defaults every role to `claude-opus-5-5` and makes the grader swappable through config. |
| **Socratic prompt based on Jane Street's `socratic-tutor` skill** | The user asked for this specifically. It's MIT-licensed, so credit it. |

## The user's ideas for later (designed for, not in v1)

- **Automatic split and merge.** If you're consistently good at one part of a concept and weak at another (the user's example: good at DFS, weak at BFS within "trees"), the app suggests splitting it. It can also suggest merging. This is SPEC §5.8. The user likes this feature most, so make sure 0.3 records sub-skill scores in a way v2 can use.
- **Links between concepts across categories** (a graph on top of the tree). The user called this "very late".
- **Letting the user rearrange, merge and split** the suggested concept list when first ingesting a PDF. This one *is* in v1, as the draft/commit flow.

## How the user likes to work

- **Respond to their points before suggesting alternatives.** When they push back ("talk to me about the points I've given first"), engage with their reasoning before offering your own.
- **Short answers when they ask for one.**
- They described the product from the user's side and expect the agent to turn it into engineering.
- Ask before doing something that's hard to undo (e.g. `git init`, adding a GitHub remote, publishing anything).

## Where to start

1. **Ask** whether to `git init` this folder and what to call the project (`recall` is a working name, see SPEC §9).
2. **Milestone 0.1** (SPEC §8): the Cargo workspace with `recall-core` and `recall-cli`, then `store` (migrations, WAL mode) and `tree` (paths, `ls`, `new`, `mv`, `merge`, `split`, `rm`, plus the `tree_events` log). No AI or network code. Test the tree invariants and edge cases from SPEC §5.2.
3. **PDF spike, in parallel or right after:** compare `pdfium-render` against shelling out to `pdftotext` / `mutool` on two or three real PDFs (one with bookmarks, one without, one with code blocks). Check outline extraction and the printed-page-vs-PDF-page offset (SPEC §5.3). Show the user the results before choosing; MuPDF bindings are AGPL-licensed.
4. Then 0.2 through 0.4 in order.

**Open questions:** SPEC §9 lists them. Ask the user instead of guessing, especially for regrade behaviour and how a parent's score is calculated.

## Claude API facts behind SPEC §5.9

These were checked on 30 Nov 2026 against the `claude-api` skill. **Re-check them with that skill before writing the `llm` module**, because the API changes often.

- Model IDs: `claude-opus-5-5` (default), `claude-fable-5-2`, `claude-sonnet-5-5`, `claude-haiku-5-5`. No date suffixes.
- Opus 5.5: thinking is always on (leave the `thinking` field out), effort defaults to `medium` (always set `output_config.effort` explicitly), and `temperature` and assistant prefill are rejected.
- Structured output uses `output_config.format`. **Schemas can't contain themselves and can't use `minimum`/`maximum`**, which is why the outline is a flat list with parent IDs and grades are an enum.
- Refusals: check `stop_reason`. The skill recommends `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta header for Opus 5.5 and Fable 5.2.
- Raw HTTP uses the header `anthropic-version: 2026-10-21`.

## Suggested skills

- **`claude-api`**: load it before writing anything in `llm`, `tutor` or `grade`. Rust has no official SDK, so read its `curl/examples.md` and the structured-output section. Use its `build-eval` subcommand when starting milestone 0.4 (the grader eval).
- **`engineering:testing-strategy`**: for planning tests of the tree invariants and the FSRS split/merge rules in 0.1–0.3.
- **`code-review`**: run on each milestone's diff before calling it done.
- **`engineering:documentation`**: for the README, the demo GIF and the install instructions once 0.3 works.
