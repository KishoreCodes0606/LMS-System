# Testing

Last full run: 24 December 2026 on Windows 11, Node.js 24, Python 3.13, PostgreSQL 18 with pgvector.

## Automatic tests

```bash
npm run test:all
```

Each run makes its own temporary database and drops it. The demo data is never touched, and no test needs a language model.

| File | Tests | What it covers |
| --- | --- | --- |
| `server/src/__tests__/api.test.ts` | 95 | Sign-in, rights of each role, attendance, assignments, quizzes, QR check-in, practice, class questions, results, notices, reports |
| `server/src/__tests__/college.test.ts` | 37 | One college from an empty database to its second semester: setup, enrolment, timetable, teaching, end of semester, undo, locks, corrections, subject map, question drafts, suggested comments, past papers, search, summaries |
| `server/src/__tests__/lan.test.ts`, `ai-fallback.test.ts` | 7 | HTTPS for phones, and the app without its AI service |
| `server/src/__tests__/security.test.ts` | 13 | Attacks that worked once: parallel guessing, lock-outs, left-over uploads, heavy PDFs, quiz hints, strange input |
| `server/src/__tests__/docs.test.ts` | 1 | `docs/API.md` names every route of the code, and no other |
| `ai-service/tests/test_rag.py` | 29 | Only allowed notes are used, invented quotes are dropped, student work never goes to a hosted model, question, comment and summary checks, settings for a computer without a graphics card |

A test fails when a new table with a `section_id` has no lock for finished semesters, unless it is listed as an exception with a reason.

## Test cases of the synopsis

| ID | Case | Where it is tested |
| --- | --- | --- |
| T1, T2 | Valid and invalid sign-in | `api.test.ts`, authentication |
| T3 | A role cannot do what belongs to another | `api.test.ts`, role-based access; `college.test.ts`, refusals in every flow |
| T4 | Students see material of their own subjects only | `api.test.ts`, resource visibility; `college.test.ts`, search |
| T5 | Attendance is saved once per student and class | `api.test.ts`, attendance |
| T6 | Hand-ins check enrolment, deadline and file type | `api.test.ts`, assignment submission |
| T7 | Text is read from files, unreadable files are refused | `api.test.ts`, uploads |
| T8, T9 | The tutor uses allowed notes only and shows its sources, or says that the notes do not cover it | `test_rag.py` |
| T10 | Everything else works without the AI service | `ai-fallback.test.ts` |

## Quality of the AI

Measured with the real local model on small sets, and read by hand: `ai-service/eval/RESULTS.md`. Repeat it with `npm run ai:eval` and
the other scripts in `ai-service/eval/`.

## Pages in the browser

The menu pages of every role were opened at 390 px, most of them in both themes, looking for script errors, sideways scrolling, buttons
without a name and text with too little contrast. The built app was also used with its security headers on.

## A whole college

Measured on 24 December 2026 with an invented college (`scripts/load/college.sql`): **5 branches, 4 years, 200 students in each year of a
branch, 4,000 students in all**, 60 running sections, 1,440 classes with the finished semesters, 3.8 million attendance records, 1.9 million
quiz answers, 1 GB. The built server, the database and the simulated students shared one i7-13700HX laptop, over plain HTTP.

`scripts/load/day.mjs` presses a day into four minutes. All 4,000 keep their first page open the whole time.

| What happens | 95% answered within | Longest |
| --- | --- | --- |
| 4,000 students sign in within 90 seconds | 0.13 s | 0.25 s |
| Their first pages load | 0.02 s | 0.18 s |
| All 60 sections check in by QR within 40 seconds | 0.01 s | 0.08 s |
| 1,000 students, one year of every branch, start a quiz within 15 seconds | 0.02 s | 0.04 s |
| They save 10,000 answers | 0.02 s | 0.05 s |
| All 1,000 hand in within the same second | 1.8 s | 1.8 s |

No request failed. All 4,000 check-ins and all 1,000 quizzes with their 10 answers were in the database.

`scripts/load/pages.mjs` times the lists and pages of every role on that college. The slowest is a report for administrators and took 0.2 to 0.4 seconds. Pages of
students and teachers need less than 0.05 seconds.

The first run showed what was missing for this size, and all of it is fixed:

- Every step took 2 to 8 seconds. The server asked the database who somebody is on every request, and 670 times a second whether a class
  question is open.
- Practice, a part of every first page, searched through the questions of the whole college. The timetable of the college took 3.6 seconds.
- Lists for administrators and HODs held everything: 452 screens of people, 172 of assignments. They follow a choice of branch, year and
  section now, and long lists come in portions.

**The tutor is the narrow place.** It runs on one graphics card. Of 20 students who asked at the same moment, 11 got an explanation after 4 to
26 seconds. The other 9 got fitting sentences from the notes after 22 seconds. A whole college needs a stronger card or a hosted model.

To repeat it: make an empty database with pgvector, run `server/src/db/schema.sql` and `scripts/load/college.sql` on it, start the built server
on port 4199 with that database, then `node scripts/load/pages.mjs` and `node scripts/load/day.mjs`. Never use a real database.

## Docker

On 24 December 2026 the containers were built from a clean copy of the repository and started without any settings on Docker Desktop for
Windows. Sign-in, demo data, PDF upload, search, a restart, backup and restore, HTTPS for phones and every AI feature on the graphics card
worked. It was not tried on Linux, on a Mac or on an AMD card.

## The model with and without a graphics card

Measured on 24 December 2026 on an i7-13700HX laptop with an RTX 4050 (6 GB), in Docker, one request at a time, with the settings of the README.

| | Graphics card | Processor only |
| --- | --- | --- |
| Tutor answers | 7 s | 28 s |
| Tutor refuses | 3 s | 12 s |
| Summary of a note with 8 sections, first reader | 16 s | 170 s |
| Comments on a piece of work | 19 s | 132 s |
| Two drafted questions | 16 s | 122 s |

The model writes 49 tokens a second on the card and 8 to 9 on the processor, with 4, 8 or 16 threads. Before the summary worked on one section at a time
there, it ran out of time and showed quotes. The processor was measured with the engine for graphics cards and the card switched off. The smaller
engine that `compose.cpu.yaml` uses has not been run.

## Backup

A backup of the demo data was restored into an empty database. People, enrolments, attendance, passwords, passages and files were the
same, and the locks of the finished semester still worked.

## Not tested

- More than 4,000 students, and load that lasts for days.
- Many people over real Wi-Fi and HTTPS. A crowded Wi-Fi will slow phones down more than the server does.
- Real students and teachers. Nobody outside the team has used it yet.
- A screen reader from start to end. Names, order of focus and keyboard use were checked, not a full session.
- A security review by somebody else.
- A hosted language model.
- The engine for processors in `compose.cpu.yaml`, and Linux or Mac in general.
- The camera check-in on many kinds of phones.
