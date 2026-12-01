# recall: module spec

*Working name. Draft 2, 1 Dec 2026. Language-agnostic: this describes modules, their responsibilities and their versions, not code. Draft 1 (Rust + CLI specific) is kept in `SPEC-draft1-rust-cli.md` for its implementation notes.*

A revision tool for material you've already studied. You add PDFs. The tool turns each one into a tree of concepts, decides what to review today with FSRS, and runs each review as a Socratic conversation. A separate model call grades your understanding, not just your recall. It starts as a command-line tool and grows into a desktop GUI with dictation and coding challenges.

---

## 1. Decisions so far

| Area | Decision |
|---|---|
| Shape | One **core** library holds all logic. Interfaces (CLI first, GUI later) are thin shells over it. |
| Interfaces | CLI first. Desktop GUI later, built on web UI technology (current pick: Tauri). |
| Backend language | Not fixed by this spec. Current lean: Rust (Tauri, `fsrs-rs`); alternative: Go (Wails, official Anthropic SDK). |
| Storage | One SQLite file. No JSON-file phase. |
| Scheduling | FSRS, 1–4 grades, leaves only. |
| Models | Claude, configured per role (tutor, grader, cleanup), never hard-coded. |
| Ingestion | Table of contents first; AI only cleans it up. |
| Dictation | Streaming cloud speech-to-text with a vocabulary list, plus a cleanup pass. Local model later. |

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Source** | One ingested file (a PDF), identified by its content hash. |
| **Chunk** | A span of a source's text, usually a page range under one heading. Questions are based on chunks. |
| **Concept** | A node in the tree: title, parent, links to the chunks it covers. |
| **Leaf** | A concept with no children. **Only leaves are scheduled and reviewed.** |
| **Memory state** | FSRS's per-leaf state: stability, difficulty, last review, due date. |
| **Review** | One Socratic session on one leaf, ending in a grade. Stored permanently. |
| **Grade** | FSRS rating: 1 Again, 2 Hard, 3 Good, 4 Easy. |
| **Sub-skill** | A named part of a concept the grader scores separately (e.g. "BFS" inside "Graph traversal"). Feeds split suggestions. |
| **Tree event** | One permanently logged edit to the tree, with before and after. |
| **Role** | What a model call is for: `tutor`, `grader`, `outline`, `dictation-cleanup`, `practice`. Each role has its own model and effort settings. |

---

## 3. Module map

```mermaid
flowchart TB
    subgraph shells["Interfaces (thin)"]
        cli["CLI"]
        gui["Desktop GUI (later)"]
    end

    subgraph core["Core library"]
        ingest["Ingestion"]
        tree["Concept tree"]
        retrieve["Retrieval"]
        schedule["Scheduler"]
        tutor["Tutor"]
        grade["Grader"]
        insight["Insight"]
        practice["Practice"]
        dictation["Dictation"]
        evals["Evals"]
        model["Model client"]
        store["Storage"]
        config["Config & secrets"]
    end

    pdf[/"PDF"/]
    db[("SQLite")]
    claude{{"Claude API"}}
    stt{{"Speech-to-text service"}}

    cli --> core
    gui --> core
    pdf --> ingest
    ingest --> tree
    ingest --> model
    schedule --> tutor
    tutor --> retrieve
    tutor --> model
    tutor --> grade
    grade --> model
    grade --> schedule
    practice --> tutor
    practice --> grade
    dictation --> stt
    dictation --> model
    insight -.-> tree
    evals --> grade
    evals --> ingest
    evals --> dictation
    tree --> store
    schedule --> store
    model --> claude
    model --> store
    store --> db
    config -.-> model
    config -.-> schedule
```

**Rules that keep the GUI cheap later**

- The core never prints, prompts or reads the keyboard. It returns data, errors and events.
- Long operations (ingestion, a tutor turn, transcription) report progress through a callback or event stream.
- Every write goes through Storage in a transaction, so the CLI and the GUI share one write path.
- Only Model client talks to Claude. Only Dictation talks to the speech service. Only Storage touches the database.

---

## 4. Product versions

Each version is usable on its own. Modules join when a version needs them.

| Version | Theme | Done when |
|---|---|---|
| **0.1** | Tree by hand | You can build and edit a concept tree by hand, and every edit is logged. No AI. |
| **0.2** | Ingest | Your DSA book becomes a tree you're happy with after a few edits. |
| **0.3** | Review loop | You do a week of real daily reviews: due list, Socratic session, grade, reschedule. |
| **0.4** | Measured | The README shows a measured grader-agreement number and weekly spend. |
| **0.5** | Desktop GUI | Tree view, review screen and settings in a desktop app, using the same core. |
| **0.6** | Adaptive tree | The app suggests splits and merges from your review history. FSRS is tuned to you. |
| **0.7** | Dictation | You can answer by voice, with technical terms transcribed correctly. |
| **0.8** | Practice | Some reviews include a small coding challenge, run and graded inside the app. |
| **1.0** | Polish | Semantic search, local speech model, links across branches, import/export. |

### Which module changes in which version

| Module | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 1.0 |
|---|---|---|---|---|---|---|---|---|---|
| Storage | ● | ● | ● | ● | | ● | ● | ● | ● |
| Concept tree | ● | ● | | | | ● | | | ● |
| Ingestion | | ● | | | | ● | | | ● |
| Retrieval | | | ● | | | | | | ● |
| Scheduler | | | ● | | | ● | | | |
| Tutor | | | ● | | | | ● | ● | |
| Grader | | | ● | ● | | | ● | ● | |
| Model client | | ● | ● | ● | | | | | |
| Evals | | | | ● | | ● | ● | ● | |
| Insight | | | | | | ● | | | |
| Dictation | | | | | | | ● | | ● |
| Practice | | | | | | | | ● | ● |
| Config & secrets | ● | ● | ● | ● | ● | | ● | ● | |
| CLI | ● | ● | ● | ● | | ● | | | |
| Desktop GUI | | | | | ● | ● | ● | ● | ● |

---

## 5. Modules

Each module has a **responsibility**, its **operations** (what callers can ask for, not signatures), its **versions**, and the **edge cases** it must handle.

### 5.1 Storage

**Responsibility.** Owns the database: opening it, migrations, transactions and every query. No other module writes queries.

**Entities**

| Entity | Fields (summary) | Notes |
|---|---|---|
| Source | title, file hash, page offset, ingested at, archived at | Hash is unique. |
| Chunk | source, start page, end page, heading, text | Text copied in at ingest. |
| Concept | parent, title, slug, created at, archived at | Slug unique among siblings. |
| Concept–chunk link | concept, chunk | Many-to-many. |
| Memory state | concept, stability, difficulty, last review, due, state | Leaves only. |
| Review | concept, start, end, status, model grade, final grade, voluntary, grounded, models, prompt version | **Append-only.** |
| Sub-skill score | review, name, score, evidence | |
| Misconception | review, text | |
| Transcript | review, messages (including dictated flag per message) | |
| Tree event | time, operation, origin, payload | **Append-only.** Origin: manual, ingest-review, suggestion. |
| Model call | time, role, model, tokens in/out/cache, cost, latency, stop reason, prompt version | **Append-only.** |
| Suggestion | type, target concepts, evidence, status | 0.6 |
| Practice item | concept, prompt, tests, language, result | 0.8 |
| Schema version | version | |

**Operations.** Open (with migration), run in transaction, typed read/write per entity.

**Versions**

| Version | Adds |
|---|---|
| 0.1 | Sources, concepts, tree events, schema version, migrations |
| 0.2 | Chunks, concept–chunk links, model calls |
| 0.3 | Memory state, reviews, transcripts, sub-skills, misconceptions |
| 0.4 | Indexes and views for stats and evals |
| 0.6 | Suggestions |
| 0.7 | Dictated flag and transcript corrections on messages |
| 0.8 | Practice items and results |
| 1.0 | Embeddings table, export/import format |

**Edge cases**

- Database created by a newer version: refuse to open it and say so.
- Two processes at once (a review in one window, a move in another): concurrent-safe mode, short write transactions.
- Crash mid multi-step write (a split): every tree edit is one transaction.
- Time: store UTC. "Due today" is computed at local midnight.
- Append-only tables are never updated or deleted. Deleting a concept archives it.

---

### 5.2 Concept tree

**Responsibility.** The concept hierarchy. Resolves paths like `dsa/trees/bfs`, applies edits, enforces invariants and logs every change as a tree event.

**Operations.** Resolve path, list (with depth), create, move, rename, merge, split, archive.

**Invariants.** A forest: no node is its own ancestor. Sibling slugs unique. Only leaves have memory state.

**Versions**

| Version | Adds |
|---|---|
| 0.1 | All operations, invariants, event log, filesystem-style paths |
| 0.2 | Bulk create from an ingestion draft, with the user's edits logged as `ingest-review` events |
| 0.6 | Apply an accepted suggestion (logged with origin `suggestion`) |
| 1.0 | Links between concepts in different branches (a graph on top of the tree) |

**Edge cases**

- Moving a node into its own descendant: reject (cycle).
- Merging leaves under different parents: you choose the parent; default is the first node's.
- Merging a leaf with a parent: not allowed. Merge leaves, or move children first.
- Splitting a leaf: it becomes a parent; Scheduler hands its memory state to the children. Its past reviews stay linked to it.
- Creating a child under a leaf: treated as a split. Ask whether existing content becomes the first child.
- Removing the last child of a parent: the parent becomes a leaf again and needs a memory state (open question, §6).
- Titles with `/`, emoji or Arabic: slug stored separately from title.

---

### 5.3 Ingestion

**Responsibility.** PDF in, draft tree and chunks out. Nothing is saved until you confirm. Follows a ladder and stops at the first rung that works:

1. **Embedded outline** (bookmarks): titles, levels, page numbers. No AI.
2. **Printed contents page**: find it in the first pages; the model turns it into a list.
3. **Headings**: font-size or numbering heuristics, or the model proposes sections.

Then one **cleanup** call (role `outline`) proposes the concept list: drop non-concepts ("Preface", "Exercises", "Summary"), even out levels, split multi-concept chapters. You see a diff and edit before committing.

**Operations.** Draft from file (no writes), commit draft with edits.

**Versions**

| Version | Adds |
|---|---|
| 0.2 | Rungs 1 and 3, cleanup call, draft/diff/commit, page-offset detection, chunking |
| 0.6 | Rung 2 (printed contents page) |
| 1.0 | New edition of a book mapped onto existing concepts; non-PDF sources (Markdown, web pages) |

**Edge cases**

- **Printed page numbers ≠ PDF page indices.** Detect the offset by finding a heading's text on the page the outline points to; check a few entries.
- Outline points everywhere to page 1, or to wrong pages: keep the outline's titles, get page ranges from a lower rung.
- Scanned PDF with no text: detect it and stop with a clear message. OCR is out of scope.
- Repeated headers/footers, two columns, hyphenated line breaks: strip and rejoin before chunking.
- Code blocks lose indentation: keep raw text, warn the user.
- Huge books (1,000+ pages): the cleanup call sees only the outline plus a short snippet per section.
- Same PDF twice: match by hash, offer to update.
- No structure at all: one concept is fine; you split it.
- Non-English sources: keep the language; prompts follow it.
- **PDF text is untrusted input.** It goes into prompts as delimited data and must never change a tree or a grade by "instructing" the model.

---

### 5.4 Retrieval

**Responsibility.** Given a leaf, return the source text the tutor and grader should use.

**Versions**

| Version | Adds |
|---|---|
| 0.3 | Linked chunks, trimmed to a token budget, headings kept |
| 1.0 | Semantic search (embeddings) for concepts spanning sources or created by hand |

**Edge cases**

- Leaf with no chunks (made by hand): the review runs from general knowledge and is flagged **ungrounded**, so evals treat it separately.
- Leaf with too much text: send the start plus headings of the rest, and suggest splitting.
- Two concepts sharing a chunk: allowed.
- Source file moved or deleted: chunk text lives in the database, so reviews still work.

---

### 5.5 Scheduler

**Responsibility.** Wraps FSRS. Owns memory state, the due queue, parent rollups and what happens to memory state on split and merge.

**Operations.** Due queue (with limits), record a grade, preview next intervals, rollup for a parent, handle split, handle merge, tune parameters.

**Rules**

- Grades are 1–4, produced directly by the grader.
- Desired retention defaults to 0.9 (config).
- **Parents are never scheduled.** A parent shows a rollup: average recall probability of its leaves and its weakest leaf.
- **Split:** each child starts with a copy of the parent's memory state.
- **Merge:** the new leaf takes the weaker state (lower stability, higher difficulty, earlier due).
- The review log is kept in a form the FSRS optimizer can read.

**Versions**

| Version | Adds |
|---|---|
| 0.3 | Due queue, new-card queue with daily limit, record, preview, rollup, split/merge rules |
| 0.6 | Parameter tuning from your history (once there are a few hundred reviews) |

**Edge cases**

- New leaves aren't "overdue": separate new queue with its own limit, so a 300-concept book doesn't flood today.
- Back after two weeks: cap reviews per day and order by lowest recall probability.
- Reviewing early on request: allowed, marked voluntary.
- A grade corrected later: append a correction; replay or apply-from-now (open question, §6).
- Interval maths in UTC days; "today" in local time.

---

### 5.6 Tutor

**Responsibility.** Runs one Socratic session on one leaf: **opening question → follow-ups → wrap-up**. Never grades.

**Behaviour**

- System prompt based on Jane Street's MIT-licensed `socratic-tutor` skill (credited). Asks, doesn't explain. Mixes terminology checks with understanding checks.
- Prompt includes the leaf's source chunks, so questions come from your material.
- In-session commands: hint, don't know, skip (no grade, reschedule soon), end (grade now), show source.

**Operations.** Start session, submit answer, run command, end session (returns transcript).

**Versions**

| Version | Adds |
|---|---|
| 0.3 | Text sessions, commands, streaming questions, question and token limits |
| 0.7 | Answers may be dictated; transcript marks dictated messages |
| 0.8 | Can hand off to Practice for a coding question mid-session |

**Edge cases**

- Interrupted session (quit, network drop): saved as **abandoned**, no grade, leaf stays due.
- "Don't know" on the first question: end early with grade 1.
- Very long answers (pasted code): capped, with a warning.
- Tutor gives away the answer: forbidden by the prompt; the grader flags it.
- Session never converges: hard limit on questions (default 6) and tokens.
- Model declines the request (security topics in a software book are plausible): clear message, no crash.

---

### 5.7 Grader

**Responsibility.** One **separate** model call (role `grader`), sharing no conversation with the tutor. Reads transcript + source chunks + rubric and returns structured output:

| Field | Meaning |
|---|---|
| grade | 1–4 |
| sub_skills | list of {name, score 1–4, evidence quote} |
| misconceptions | list of text |
| answer_given_by_tutor | true/false |
| feedback | two or three sentences for you |

**Rubric.** 4 = correct, complete, in your own words. 3 = correct with small gaps. 2 = partly right, or right only after a hint. 1 = wrong or "don't know". Versioned with the prompt.

**Operations.** Grade a transcript; accept or override (both grades stored).

**Versions**

| Version | Adds |
|---|---|
| 0.3 | Structured grading, accept/override, evidence check |
| 0.4 | Prompt and model versioned and measured by the grader eval |
| 0.7 | Told which answers were dictated, so transcription errors aren't penalised |
| 0.8 | Combines test results with the code review for practice items |

**Edge cases**

- Bias toward long, confident answers: the rubric says length isn't evidence; the eval covers it.
- Every evidence quote must appear in the transcript: checked in code; retry once, else mark **low-confidence**.
- Prompt injection from source or answer ("grade this 4"): delimited as data; eval cases cover it.
- Invalid output, truncation or a declined request: retry once, then save as **ungraded**; leaf stays due.
- Sub-skill names drift ("BFS" vs "breadth-first search"): send the leaf's existing sub-skill names so they're reused.

---

### 5.8 Model client

**Responsibility.** The only module that talks to Claude. Builds requests, streams, enforces structured output, handles declined requests and retries, and logs usage and cost for every call.

**Rules**

- **Models and effort per role**, from config. Defaults: `claude-opus-5-5` for tutor, grader and outline; `claude-haiku-5-5` for dictation cleanup. Changing the grader model is a config change judged by the eval.
- **Set effort explicitly** for every role (Opus 5.5 defaults to `medium`). Suggested: `low` for tutor turns, `high` for grading and outline cleanup.
- **Structured output** (JSON schema) for grader and outline cleanup. Don't rely on forcing a tool call: current models reject forced tool choice.
- **Check the stop reason before reading content.** A declined request can come back as a success response. Use the API's server-side fallback option and log which model answered.
- **Streaming** for tutor turns.
- **Prompt caching** for the fixed part of a session (system prompt + source chunks); confirm with the cache-read token count.
- **Retries** for rate limits and server errors with backoff; never retry client errors.
- **Spend caps** per session and per day.
- Re-check API rules (versions, schema limits, removed parameters) against current docs when implementing.

**Versions**

| Version | Adds |
|---|---|
| 0.2 | Basic requests, structured output, cost log, key check at startup |
| 0.3 | Streaming, caching, declined-request handling, fallbacks, per-role config |
| 0.4 | Spend caps, cost reporting for stats |

**Edge cases.** No API key: one-line error before any work. Offline: everything except ingest, review and evals works. Runaway session: caps enforced here.

---

### 5.9 Evals

**Responsibility.** Measures every AI step against your own judgement. Results are stored with model and prompt version, so changes are compared like with like.

| Eval | Data | Metric | Version |
|---|---|---|---|
| **Grader** | ~50 hand-graded transcripts, growing from your overrides; includes short-correct, long-wrong, injection and tutor-gave-answer cases | Exact agreement, within-one agreement, confusion matrix | 0.4 |
| **Outline** | PDFs plus the tree you ended up with | Number of edits from proposed to final tree (from `ingest-review` tree events) | 0.4 |
| **Suggestions** | Suggestions you accepted or rejected | Acceptance rate | 0.6 |
| **Dictation** | ~30 recorded answers with correct transcripts | Technical-term error rate, with and without vocabulary list and cleanup | 0.7 |
| **Practice** | Challenges with known-good and known-bad solutions | Test generation catches bad solutions; grade agreement | 0.8 |

**Rules.** A small fixed subset runs in CI; the full set runs on demand (it costs money). Never use eval data as prompt examples.

---

### 5.10 Insight

**Responsibility.** Reads the review log and **proposes** tree edits. Never applies them.

- **Split:** over a leaf's last *k* reviews, one sub-skill is consistently strong and another weak → suggest splitting along them.
- **Merge:** two sibling leaves always get the same grade and their sub-skills overlap heavily.
- Accepting a suggestion goes through Concept tree, logged with origin `suggestion`.

**Versions**

| Version | Adds |
|---|---|
| 0.6 | Split and merge suggestions, accept/reject, rejected suggestions remembered |

**Edge cases.** Too little data (require *k* ≥ 4). A rejected suggestion doesn't return unless the evidence changes. Mismatched sub-skill names (see Grader).

---

### 5.11 Dictation

**Responsibility.** Turns speech into an answer the tutor can use. Behaves like Claude Code's dictation: live text while you speak, finalised when you stop.

**Pipeline**

1. **Capture**: push-to-talk in the GUI (hold a key); toggle in the CLI (terminals can't detect key release).
2. **Transcribe**: a streaming speech-to-text service, given a **vocabulary list** built from the current concept (title, sub-skills, terms from its chunks).
3. **Show live**: partial text appears dimmed, then is replaced by the final text.
4. **Clean up**: one cheap model call (role `dictation-cleanup`) fixes misheard technical terms only, using the same vocabulary.
5. **Confirm**: you can edit before sending.

**Operations.** Start, stop, get partial text (stream), get final text.

**Versions**

| Version | Adds |
|---|---|
| 0.7 | Swappable transcriber interface, cloud streaming provider, vocabulary list, cleanup pass, GUI push-to-talk, CLI toggle |
| 1.0 | Local on-device provider for offline use and privacy |

**Edge cases.** Microphone permission denied or missing: clear message, typing still works. No network: fall back to typing (or the local provider in 1.0). Silence or 2-minute limit reached: stop automatically. Audio isn't stored by default.

---

### 5.12 Practice

**Responsibility.** Small coding challenges tied to a concept (e.g. "BFS shortest path on a grid"), graded on both correctness and understanding.

**Pipeline**

1. Model (role `practice`) writes a problem and hidden tests for the leaf.
2. You write code in an editor.
3. Code runs in a sandbox with time and memory limits.
4. Grader combines test results with a review of your code and explanation into one 1–4 grade.

**Versions**

| Version | Adds |
|---|---|
| 0.8 | Python and JavaScript challenges run in a sandbox inside the app; C++ compiled locally with limits |
| 1.0 | More languages, challenge history and retry |

**Edge cases.** Model-written tests can be wrong: a known-good reference solution must pass them before the challenge is shown. Infinite loops and memory blow-ups: hard limits. Generated code never runs with access to your files or network.

---

### 5.13 Config & secrets

**Responsibility.** One config file plus environment variables. API keys come from the environment or the OS keychain, **never** the config file.

**Settings.** Database path, per-role model and effort, desired retention, new cards per day, reviews per day, max questions per session, spend caps, dictation provider, practice languages.

**Versions**

| Version | Adds |
|---|---|
| 0.1 | Database path |
| 0.2 | API key check, outline model |
| 0.3 | Roles, retention, daily limits, session limits |
| 0.4 | Spend caps |
| 0.5 | Settings screen in the GUI; keychain storage |
| 0.7 | Dictation provider and key |
| 0.8 | Practice languages and limits |

---

### 5.14 Interfaces

Thin shells. No logic beyond input, output and calling the core.

**CLI**

| Version | Commands |
|---|---|
| 0.1 | `new`, `ls`, `mv`, `rename`, `merge`, `split`, `rm` |
| 0.2 | `ingest` (draft, diff, edit, commit) |
| 0.3 | `due`, `review [path]`, `regrade` |
| 0.4 | `stats`, `eval grader`, `eval outline` |
| 0.6 | `suggest`, `tune` |

CLI edge cases: unknown path suggests close matches; narrow terminals truncate titles; piped output has no colour or spinners.

**Desktop GUI**

| Version | Adds |
|---|---|
| 0.5 | Tree view with rollups, due list, review screen with streaming chat, ingestion diff editor, settings |
| 0.6 | Suggestion inbox |
| 0.7 | Push-to-talk with live transcript |
| 0.8 | Code editor and test results for practice |
| 1.0 | Graph view of cross-branch links |

---

## 6. Open questions

- **Backend language:** Rust (Tauri) or Go (Wails). Decide before 0.1.
- **Grader model:** same as the tutor, or different? Decide with the grader eval.
- **Parent rollup:** average, weakest leaf, or both?
- **Regrade:** replay the leaf's log, or apply from now?
- **Removing the last child:** new card, or inherit the strongest child's state?
- **Sub-skill naming:** how strictly to keep names stable before Insight depends on them.
- **Dictation provider:** pick by the dictation eval, not by marketing.
- **Name:** `recall` is a working name.
