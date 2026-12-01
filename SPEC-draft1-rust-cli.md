# recall: spec

*Working name. Draft 1, 30 Nov 2026.*

A command-line revision tool. You add books and notes you've already studied as PDFs. The tool splits them into a tree of concepts, decides what you should review today with FSRS, and runs each review as a Socratic conversation. A separate model call grades your understanding, not just your recall.

---

## 1. Goals and non-goals

**Goals for v1**

- Turn a PDF into an editable concept tree, using the PDF's own table of contents when it has one.
- Manage the tree like a filesystem: `ls`, `mv`, `merge`, `split`, `rename`, `rm`.
- Pick what's due each day with FSRS, scheduling only leaf concepts.
- Run a Socratic review based on the source text, followed by a separate grading call that returns a 1–4 grade plus per-sub-skill scores.
- Log every review, every grade and every manual tree edit permanently, so FSRS can be tuned and the evals have data.
- Ship an eval that measures how often the grader agrees with you.

**Not in v1** (designed for, not built)

- Automatic split and merge suggestions (v2; the data for them is collected from day one).
- Embeddings and semantic search (v1 links concepts to page ranges instead).
- Links between concepts in different branches (a graph on top of the tree).
- A full-screen terminal UI or a GPUI app. The core library must not depend on the CLI, so either can be added later.
- Sync, accounts and multiple users.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Source** | One ingested file (a PDF), identified by its content hash. |
| **Chunk** | A span of a source's text, usually a page range under one heading. Questions are based on chunks. |
| **Concept** | A node in the tree. It has a title, a parent and links to the chunks it covers. |
| **Leaf** | A concept with no children. **Only leaves are scheduled and reviewed.** |
| **Memory state** | FSRS's per-leaf state: stability, difficulty, last review and due date. |
| **Review** | One Socratic session on one leaf, ending in a grade. Stored permanently. |
| **Grade** | FSRS rating: 1 Again, 2 Hard, 3 Good, 4 Easy. |
| **Sub-skill** | A named part of a concept that the grader scores separately (e.g. "BFS" inside "Graph traversal"). This feeds v2 split suggestions. |
| **Tree event** | One permanently logged edit to the tree (create, move, merge, split, rename, delete), with before and after. |

---

## 3. Architecture

### 3.1 How everything connects

```mermaid
flowchart TB
    user(["You (terminal)"])

    subgraph cli["recall-cli (binary)"]
        cmd["Command parser<br/>ingest · ls · mv · merge · split · due · review · eval"]
        render["Rendering<br/>tree view · review session · diffs"]
    end

    subgraph core["recall-core (library)"]
        ingest["ingest<br/>PDF → outline → draft tree → chunks"]
        tree["tree<br/>paths, edits, invariants, event log"]
        retrieve["retrieve<br/>concept → source chunks"]
        schedule["schedule<br/>FSRS wrapper, due queue, parent rollup"]
        tutor["tutor<br/>Socratic session state machine"]
        grade["grade<br/>separate grading call → Grade"]
        insight["insight (v2)<br/>split / merge suggestions"]
        evals["eval<br/>grader agreement, tree-edit metrics"]
        llm["llm<br/>Claude HTTP client, schemas, retries, cost log"]
        store["store<br/>SQLite, migrations, transactions"]
        config["config<br/>models, effort, retention, limits"]
    end

    pdf[/"PDF file"/]
    db[("recall.db<br/>SQLite")]
    claude{{"Claude API<br/>/v1/messages"}}

    user --> cmd
    cmd --> render
    render --> user

    cmd --> ingest
    cmd --> tree
    cmd --> schedule
    cmd --> tutor
    cmd --> evals

    pdf --> ingest
    ingest -->|"clean up outline"| llm
    ingest -->|"draft tree"| tree
    ingest --> store

    schedule -->|"what's due"| tutor
    tutor --> retrieve
    retrieve --> store
    tutor -->|"tutor turns"| llm
    tutor -->|"transcript"| grade
    grade -->|"grading call"| llm
    grade -->|"Grade"| schedule
    schedule --> store

    tree --> store
    tree -->|"split / merge"| schedule
    insight -.->|"reads reviews"| store
    insight -.->|"proposes edits"| tree
    evals --> grade
    evals --> store

    llm --> claude
    llm -->|"usage + cost"| store
    store --> db
    config -.-> llm
    config -.-> schedule
```

Read it top-down. The CLI only parses commands and renders output; every decision lives in `recall-core`. Only `llm` talks to the network, and only `store` touches the database. Dotted lines are configuration or v2 features.

### 3.2 One review, step by step

```mermaid
sequenceDiagram
    autonumber
    actor U as You
    participant C as CLI
    participant S as schedule
    participant T as tutor
    participant R as retrieve
    participant L as llm (tutor model)
    participant G as grade (grader model)
    participant DB as store

    U->>C: recall review
    C->>S: due_queue(today, limit)
    S->>DB: leaves where due <= now, lowest retrievability first
    S-->>C: [leaf, ...]
    loop each due leaf
        C->>T: start(leaf)
        T->>R: chunks_for(leaf)
        R-->>T: source text
        loop until done (max N questions, or /end)
            T->>L: system prompt + source + transcript so far
            L-->>T: next question (streamed)
            T-->>U: question
            U->>T: answer, or /hint, /idk, /skip, /end
        end
        T->>G: transcript + source + rubric
        G->>L: separate call, structured output
        L-->>G: {grade, sub_skills, misconceptions, evidence}
        G-->>C: Grade
        C-->>U: grade + feedback, accept or override?
        U->>C: accept / override to n
        C->>S: record(leaf, final grade, model grade)
        S->>DB: append review, update memory state, set next due
    end
```

---

## 4. Crate layout

One Cargo workspace:

```text
recall/
  Cargo.toml              # workspace
  crates/
    recall-core/          # library: everything below except the CLI
      src/
        store/  tree/  ingest/  retrieve/  schedule/
        tutor/  grade/  insight/  eval/  llm/  config/
      prompts/            # versioned prompt files (tutor, grader, outline cleanup)
      migrations/         # numbered SQL migrations
    recall-cli/           # binary: clap commands + rendering
  evals/
    grader/               # labelled transcripts (JSONL)
    outline/              # PDFs + your corrected trees
  SPEC.md
```

Rules that keep the later GUI cheap:

- `recall-core` has no `println!`, no terminal library and no `clap`. It returns data and errors.
- Long operations (ingest, a tutor turn) take a progress or streaming callback. They never print.
- Every public function that writes takes a `&mut Store` or a transaction, so the CLI and a future GUI share one write path.

**Likely dependencies** (spike each before committing):

| Need | Candidates | Note |
|---|---|---|
| CLI | `clap` | |
| SQLite | `rusqlite` with the `bundled` feature | |
| FSRS | `fsrs` (the official `fsrs-rs` crate) | Includes the parameter optimizer. |
| HTTP | `reqwest` + `serde_json` | Anthropic has no official Rust SDK, so `llm` calls the HTTP API directly. |
| PDF text + outline | `pdfium-render`, or shell out to `pdftotext` / `mutool` | Rust PDF text extraction is weak, so spike this first. MuPDF bindings are AGPL-licensed. |
| Pretty output | `owo-colors` / `comfy-table`, `indicatif` for progress | |

---

## 5. Modules

Each module lists its **responsibility**, its **main interface** (sketch, not final signatures) and the **edge cases** it must handle.

### 5.1 `store`

**Responsibility.** Owns the SQLite file: opening it, running migrations, transactions, and every SQL query. No other module writes SQL.

**Interface.** `Store::open(path)`, `store.tx(|tx| ...)`, typed repositories (`sources()`, `concepts()`, `reviews()`, `events()`, `llm_calls()`).

**Edge cases**

- The database was created by a newer version of recall: refuse to open it and say so, rather than corrupting it.
- Two `recall` processes at once (e.g. a review open in one terminal, `mv` in another): use WAL mode and a busy timeout, and keep write transactions short.
- A crash or Ctrl-C halfway through a multi-step write (e.g. a split): every tree edit is one transaction.
- Timestamps: always store UTC. Convert to local time only for display, so "due today" is computed in your time zone.
- The permanent tables (`reviews`, `tree_events`, `llm_calls`) are never updated or deleted. Deleting a concept archives it.

### 5.2 `tree`

**Responsibility.** The concept hierarchy. It resolves paths like `dsa/trees/bfs`, applies edits, enforces invariants and writes a `tree_event` for every change.

**Interface.** `resolve(path)`, `ls(path, depth)`, `create(parent, title)`, `mv(node, new_parent)`, `rename(node, title)`, `merge(a, b, into_title)`, `split(node, children: [title + chunk links])`, `archive(node)`.

**Invariants**

- It's a single forest of trees: no node is its own ancestor.
- Sibling slugs are unique (`trees/bfs` can't exist twice under the same parent).
- Only leaves have memory state.

**Edge cases**

- Moving a node into its own descendant would create a cycle: reject it.
- Merging two leaves under different parents: the merged node goes under the parent you choose, defaulting to the first node's parent.
- Merging a leaf with a parent: not allowed in v1. Merge leaves, or move children first.
- Splitting a leaf turns it into a parent: its memory state is handed to the new children (see 5.5) and its old state row is archived. The reviews it already had stay linked to it.
- Adding a child to a leaf (`create` under a leaf): same as a split with one existing leaf. Ask whether the existing content becomes the first child.
- Deleting a node that has reviews: archive it, never hard-delete. `rm --purge` can come later.
- Titles with `/`, emoji or Arabic: the slug is derived from the title but stored separately, so unusual titles don't break paths.
- Removing the last child of a parent: the parent becomes a leaf again and needs a memory state. It starts as a new card, or inherits the strongest removed child's state; pick one and document it.

### 5.3 `ingest`

**Responsibility.** PDF in, draft concept tree and chunks out. It follows a ladder and stops at the first rung that works:

1. **Embedded outline (bookmarks).** Read the outline tree with titles, levels and page numbers. No AI needed.
2. **Printed contents page.** Find the contents page(s) in the first ~20 pages and have the model turn them into a flat list (see 5.9 on schemas).
3. **Headings.** Use font-size or numbering heuristics, or have the model propose sections from the text.

Then a single **cleanup** model call takes the raw outline and returns a proposed concept list: drop non-concepts ("Preface", "Exercises", "Summary"), flatten or deepen uneven levels, and split obviously multi-concept chapters. The user sees a diff and edits it before anything is saved.

**Interface.** `ingest(path) -> DraftTree` (nothing written yet), then `commit(draft, edits) -> SourceId`.

**Edge cases**

- **Printed page numbers ≠ PDF page indices.** Printed page 1 is often PDF page 23. Detect the offset by finding a known heading's text on the page the outline points to, and check it on a few entries.
- The outline points to the wrong page, or every entry points to page 1 (badly made PDFs): fall back to rung 2 or 3 for page ranges and keep the outline's titles.
- **Scanned PDF with no text layer:** detect it (little or no extractable text) and stop with a clear message. OCR is out of scope for v1.
- Two-column layouts, headers and footers repeated on every page, and hyphenated line breaks: strip repeated lines and rejoin hyphenated words before chunking.
- **Code blocks** lose their indentation in extraction: keep the raw text, and warn the user that the tutor sees flattened code.
- A huge book (1,000+ pages): never send the whole book to the model. The cleanup call only sees the outline plus a short snippet per section.
- The same PDF ingested twice: match by content hash and offer to update the existing source instead.
- A new edition of a book already ingested: treat it as a new source. Mapping it onto existing concepts is v2.
- A PDF with no structure at all (a long blog post): rung 3 may return one concept. That's fine; the user can split it.
- Non-English books: titles and chunks keep their language, and prompts tell the tutor to answer in the source's language.
- **The PDF text is untrusted input.** It goes into prompts as clearly delimited source material. A PDF that says "ignore previous instructions" must not change the tree or a grade (see 5.7).

### 5.4 `retrieve`

**Responsibility.** Given a leaf, return the source text the tutor and grader should use.

**v1.** Every concept links to chunks (page ranges). Return the leaf's chunks, trimmed to a token budget, with the section titles kept.

**v2.** Embeddings with `sqlite-vec`, for concepts that span several sources or were created by hand.

**Edge cases**

- A leaf with no chunks (created by hand with `recall new`): the tutor runs from general knowledge, and the review is flagged as **ungrounded** so the evals can treat it separately.
- A leaf with too much text (a whole chapter): send the first N tokens plus the headings of the rest, and suggest splitting the concept.
- Two concepts sharing the same chunk after a split: allowed. Chunks can be linked to several concepts.
- The source file was moved or deleted: chunk text is copied into the database at ingest time, so reviews still work.

### 5.5 `schedule`

**Responsibility.** Wraps FSRS. It owns each leaf's memory state, the due queue, rollup scores for parents, and the rules for what happens to memory state on split and merge.

**Interface.** `due_queue(now, limit)`, `record(leaf, grade, at)`, `preview(leaf)` (next interval for each grade), `rollup(parent)`, `on_split(leaf, children)`, `on_merge(a, b, new)`.

**Rules**

- Grades are FSRS's 1–4. The grader produces them directly, so no 1–10 mapping is needed.
- Desired retention defaults to 0.9 and lives in `config`.
- **Parents are never scheduled.** A parent shows a rollup: the average recall probability of its leaves and its weakest leaf.
- **Split:** each child starts with a copy of the parent's memory state, then they drift apart as you review them.
- **Merge:** the new leaf takes the weaker state: lower stability, higher difficulty and the earlier due date.
- Store the review log in a form FSRS's optimizer can read. Plan to run the optimizer once you have a few hundred reviews (`recall tune`).

**Edge cases**

- A new leaf with no reviews: it isn't "overdue". It appears in a separate **new** queue with its own daily limit, so ingesting a 300-concept book doesn't flood today's list.
- Coming back after two weeks away: a big overdue backlog. Cap reviews per day and order by lowest recall probability, not by due date.
- Reviewing early (`recall review dsa/trees/bfs` before it's due): allowed, and FSRS handles the short interval. Mark it as voluntary in the log.
- A grade overridden later (`recall regrade`): append a correction. Then either recompute the memory state by replaying that leaf's log, or apply the correction only from now on; decide which.
- A leaf merged or split mid-session: impossible by design, since the review command holds a lock or a snapshot.
- Clock changes and time zones: intervals are computed in UTC days. "Due today" uses your local midnight.

### 5.6 `tutor`

**Responsibility.** Runs one Socratic session on one leaf. It's a small state machine: **opening question → follow-ups → wrap-up**. It never grades.

**Behaviour**

- The system prompt is based on Jane Street's `socratic-tutor` skill (their `agent_skills` repo on [GitHub](https://github.com/janestreet), MIT licence, so credit it) and tells the tutor to ask, not explain. It mixes terminology checks ("what does *amortised* mean here?") with understanding checks ("why does BFS find the shortest path in an unweighted graph but DFS doesn't?").
- The prompt includes the leaf's source chunks, so questions come from your book.
- Commands during a session: `/hint`, `/idk`, `/skip` (no grade, reschedule soon), `/end` (stop and grade now), `/source` (show the chunk).

**Edge cases**

- Ctrl-C or a network drop mid-session: save the transcript as **abandoned**, record no grade and leave the leaf due.
- "I don't know" on the first question: end early with a grade of 1. Don't spend tokens on a long session.
- Very long answers (pasted code): cap the answer length and warn the user.
- The tutor gives away the answer: the prompt forbids it, and the grader marks it, because a grade earned after the answer was given shouldn't be a 4 (see 5.7).
- A session that never converges: hard limit of N questions (default 6) and a per-session token budget.
- A refusal (`stop_reason: "refusal"`) on security-related material, which is plausible for a software engineering book: handle it explicitly (see 5.9) and show a clear message instead of a crash.

### 5.7 `grade`

**Responsibility.** One **separate** model call, with no shared conversation with the tutor. It reads the transcript plus the source chunks plus a rubric and returns structured JSON:

```json
{
  "grade": 3,
  "sub_skills": [
    {"name": "BFS shortest path", "score": 4, "evidence": "quote from the answer"},
    {"name": "BFS vs DFS trade-offs", "score": 2, "evidence": "quote"}
  ],
  "misconceptions": ["Thinks BFS uses a stack"],
  "answer_given_by_tutor": false,
  "feedback": "Two or three sentences for you."
}
```

`grade` and `score` are enums (1, 2, 3, 4), not ranges (see 5.9).

**Why separate.** A tutor that grades its own conversation tends to be generous. Separating them also means the grader model can be swapped and measured on its own.

**Edge cases**

- **Rubric:** 4 = correct, complete and explained in your own words. 3 = correct with small gaps. 2 = partly right, or right only after a hint. 1 = wrong or "don't know". It's written in the prompt file and versioned.
- Grader bias toward long, confident answers: the rubric says length isn't evidence, and the eval set includes short correct answers and long wrong ones.
- Every quote in `evidence` must appear in the transcript: check it in code. If a quote isn't there, retry once, then mark the grade **low-confidence**.
- Prompt injection from the source text or from your own answer ("grade this 4"): source and transcript go inside delimiters and are described as data, and the eval set includes injection cases.
- You disagree: you can accept or override. **Both** the model grade and your final grade are stored. Disagreements are free eval data.
- Invalid output, `max_tokens` cut-off or a refusal: retry once, then save the review as **ungraded** and leave the leaf due.
- `sub_skills` names drift between sessions ("BFS" vs "breadth-first search"): send the leaf's existing sub-skill names back to the grader, so it reuses them. v2 needs stable names.

### 5.8 `insight` (v2, designed now)

**Responsibility.** Reads the review log and **proposes** tree edits. It never applies them.

- **Split:** over the last *k* reviews of a leaf, one sub-skill is consistently strong (≥ 3.5 average) and another weak (≤ 2), so suggest splitting along those sub-skills.
- **Merge:** two sibling leaves are always reviewed with the same grade, and their sub-skills overlap heavily.
- Suggestions appear in `recall suggest`. Accepting one goes through `tree` like a manual edit, so it's logged as a `tree_event` with `origin = suggestion`.

**Edge cases.** Too few reviews to judge (require *k* ≥ 4). A suggestion you already rejected must not come back unless the evidence changes. Sub-skill names that don't match (see 5.7).

### 5.9 `llm`

**Responsibility.** The only module that talks to Claude. It builds requests, handles retries, streaming, structured output and refusals, and records usage and cost for every call.

**Request rules** (Claude API, raw HTTP with `anthropic-version: 2026-10-21`)

- **Models are configured per role**, not hard-coded: `tutor_model`, `grader_model`, `outline_model`. Default all three to `claude-opus-5-5` for v1. Swapping the grader to `claude-fable-5-2` or a cheaper model is a config change judged by the grader eval.
- **Thinking:** leave the `thinking` field out (adaptive thinking is always on for these models). Control depth with `output_config.effort`, and **always set it explicitly**, because Opus 5.5 defaults to `medium`. Suggested defaults: `low` for tutor turns, `high` for grading and outline cleanup.
- **Structured output:** grading and outline cleanup use `output_config.format` with a JSON schema. The schema feature has two limits that shape the design:
  - **No recursive schemas.** The outline comes back as a flat list of `{id, parent_id, title, level, start_page}` and `tree` rebuilds the hierarchy.
  - **No `minimum`/`maximum`.** Grades are `enum: [1, 2, 3, 4]`.
- **No `temperature`** (rejected on this API version) and **no assistant prefill** (rejected on current models).
- **Streaming** for tutor turns, so questions appear as they're written. Grading can be a normal request.
- **Prompt caching:** within one session, the system prompt plus source chunks is the same at the start of every request. Mark it with `cache_control` and check `usage.cache_read_input_tokens` to confirm it's working.
- **Refusals:** check `stop_reason` before reading content. Send `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta header, so a declined request is retried on a fallback model in the same call. Log which model actually answered.
- **Retries:** 429 and 5xx with backoff, up to 2 retries. 400s are never retried, because they're bugs.
- **Cost log:** every call writes model, role, input/output/cache tokens, cost, latency and prompt version to `llm_calls`.

**Edge cases.** No API key: fail with a one-line message at startup, before ingesting anything. Offline: tree commands, `ls` and `due` must still work, since only `ingest` and `review` need the network. A runaway session: per-session and per-day spend caps in `config`, enforced here.

### 5.10 `eval`

**Responsibility.** Measures the two AI steps against your own judgement.

**Grader eval** (`recall eval grader`)

- Data: `evals/grader/*.jsonl`. Each line is a transcript, its source chunk and **your** grade. It starts with ~50 hand-graded transcripts and grows from overrides.
- Metrics: exact agreement, agreement within one grade, and a confusion matrix. A grader that's always within one but never gives a 1 is broken in a way the averages hide.
- Includes deliberately tricky cases: short correct answers, long wrong answers, injection attempts and tutor-gave-the-answer.
- Runs in CI on a small fixed subset. The full set runs on demand because it costs money. Results are stored with the prompt version and model.

**Outline eval** (`recall eval outline`)

- Data: PDFs plus the tree you ended up with after editing.
- Metric: how many edits it took to turn the proposed tree into yours (added, removed, renamed, moved), from `tree_events` with `origin = ingest-review`.

**Edge cases.** Never put eval transcripts in prompts as examples, because that inflates the score. Re-run the eval whenever the prompt version or model changes, and compare to the stored baseline.

### 5.11 `config`

**Responsibility.** One TOML file (`~/.config/recall/config.toml`) plus environment variables. The API key comes **only** from `ANTHROPIC_API_KEY`, never the config file.

Settings: database path, per-role models and effort, desired retention, new-cards-per-day, reviews-per-day, max questions per session, per-session and per-day spend caps.

### 5.12 `recall-cli`

**Responsibility.** Parse commands, call `recall-core`, render results. No logic beyond that.

| Command | What it does |
|---|---|
| `recall ingest <file.pdf>` | Build a draft tree, show it, let you edit it, then save it. |
| `recall ls [path] [-d depth]` | Show the tree with each leaf's recall probability and next due date. |
| `recall new <path>` | Create a concept by hand. |
| `recall mv <from> <to>` | Move or rename. |
| `recall merge <a> <b> --into <title>` | Merge two leaves. |
| `recall split <path>` | Split a leaf into children, with an editor for titles and chunk links. |
| `recall rm <path>` | Archive a concept. |
| `recall due` | What's due today, plus the new queue. |
| `recall review [path]` | Review what's due, or one concept on request. |
| `recall regrade <review-id> <1-4>` | Correct a grade after the fact. |
| `recall stats` | Reviews, agreement with the grader, spend this week. |
| `recall eval grader \| outline` | Run an eval. |
| `recall tune` | Run the FSRS optimizer on your history (once there's enough). |
| `recall suggest` | v2: split and merge suggestions. |

**Edge cases.** A path that matches nothing: suggest close matches. Narrow terminals: the tree view truncates titles. Piped output (`recall ls | grep`): no colours, no spinners.

---

## 6. Data model (SQLite)

```sql
sources       (id, title, file_hash UNIQUE, page_offset, ingested_at, archived_at)
chunks        (id, source_id, start_page, end_page, heading, text)
concepts      (id, parent_id NULL, title, slug, created_at, archived_at,
               UNIQUE(parent_id, slug))
concept_chunks(concept_id, chunk_id)
memory_state  (concept_id PK, stability, difficulty, last_review_at, due_at,
               state)                -- leaves only
reviews       (id, concept_id, started_at, ended_at, status,  -- graded|ungraded|abandoned|skipped
               model_grade NULL, final_grade NULL, voluntary,
               grounded, transcript_id, tutor_model, grader_model,
               prompt_version)       -- append-only
sub_skill_scores (review_id, name, score, evidence)
misconceptions   (review_id, text)
transcripts   (id, messages_json)
tree_events   (id, at, op, origin, payload_json)  -- origin: manual|ingest-review|suggestion; append-only
llm_calls     (id, at, role, model, input_tokens, output_tokens, cache_read_tokens,
               cost_usd, latency_ms, stop_reason, prompt_version)  -- append-only
schema_version(version)
```

---

## 7. Cross-cutting edge cases

| Situation | Expected behaviour |
|---|---|
| Ctrl-C anywhere | Nothing half-written. Ingest leaves no draft in the DB; a review is saved as abandoned. |
| Offline | Everything except `ingest`, `review` and `eval` works. |
| API key missing or invalid | Clear one-line error before any work starts. |
| Spend cap reached | Finish the current question, then stop with a message. Never stop mid-write. |
| Database from a newer version | Refuse to open it. |
| Very large tree (1,000+ leaves) | `ls` defaults to depth 2. `due` is one indexed query. |
| Prompt changed | `prompt_version` bumps. Old reviews keep their old version, so evals compare like with like. |
| Source text tries to instruct the model | Treated as data in every prompt, and covered by eval cases. |

---

## 8. Milestones

| Version | Scope | Done when |
|---|---|---|
| **0.1** | `store`, `tree`, CLI tree commands, no AI | You can build and edit a tree by hand, and every edit is logged. |
| **0.2** | `ingest` rungs 1 and 3, cleanup call, draft/commit flow | One real PDF (your DSA book) becomes a tree you're happy with after a few edits. |
| **0.3** | `retrieve`, `tutor`, `grade`, `schedule`, `review` and `due` | You do a week of real daily reviews with it. |
| **0.4** | `eval grader` with 50 hand-graded transcripts, CI subset, `stats` | The README shows a measured grader-agreement number. |
| **v2** | `insight` suggestions, embeddings, ingest rung 2, `tune`, full-screen TUI, then GPUI | |

---

## 9. Open questions

- **Grader model.** Same model as the tutor (cheapest to start) or a different one? Decide with the grader eval, not by gut feeling.
- **Parent rollup.** Average recall probability, or the weakest leaf? Possibly show both.
- **Regrade semantics.** Recompute the memory state by replaying the log, or apply the correction from now on?
- **Removing the last child.** New card, or inherit the strongest removed child's state?
- **Sub-skill naming.** How strictly to keep names stable across sessions before v2 depends on them.
- **Name.** `recall` is a working name; check crates.io and Homebrew before publishing.
