# recall

## Goal

A command-line revision tool for a software engineering student. It turns textbook PDFs they've already studied into concepts, schedules each concept for review with FSRS, and quizzes them on it Socratically, so they're tested on understanding, not just recall.

## Features

1. **User can ingest a PDF.** Done when: each chapter/section of a real textbook PDF becomes a concept, with the right text.
2. **User is questioned on a concept.** Done when: the user is asked Socratic questions about one concept, drawn from its text, and the tutor never gives the answer away.
3. **User gets a grade.** Done when: the session ends with a 1–4 grade and short feedback, from a grader independent of the tutor.
4. **User gets a due date.** Done when: the concept's next review date is shown, and it isn't offered for review again before then.

## Must

- TypeScript, Claude (`high` effort for tutor and grader), FSRS.
- All data in one SQLite file.
- Tutor prompt based on Jane Street's MIT-licensed `socratic-tutor` skill, credited in the README.
- A daily spend cap.

## Out of scope

Don't build these yet.

- Editing the concept tree by hand: create, move, rename, split, merge, archive, with every edit logged.
- Editing the proposed concepts before saving an ingested PDF.
- Accepting or overriding a grade, and regrading later.
- Sub-skill scores in each grade, then suggestions to split or merge a concept based on them.
- Tuning FSRS parameters to the user's review history.
- Evals that measure the grader and the PDF ingestion against the user's own judgement, plus a `stats` command for spend and progress.
- A desktop GUI built with web UI, reusing the same core as the CLI.
- Answering by voice: streaming speech-to-text with a vocabulary list, later a local speech model.
- Coding challenges tied to a concept, run in a sandbox and graded.
- Semantic search across sources, and links between concepts in different branches.
- PDFs without bookmarks (detecting structure from the printed contents page or headings), scanned PDFs (OCR), non-PDF sources, and new editions of a book.
- Import and export.

Never: a web app.

## Open questions

- **PDF library.** Which one extracts chapters, page text and the printed-vs-PDF page offset reliably, with an acceptable licence? Try pdf.js and one alternative on three real PDFs.
- **FSRS library.** Does `ts-fsrs` cover scheduling and keep a review log the FSRS optimizer can read later?
- **Cost.** What does one review cost? Measure a few sessions, then set the daily cap.
- **Is the review any good?** Run the tutor and grader prompts on a few real concepts before building the loop around them.
