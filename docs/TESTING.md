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
| `server/src/__tests__/college.test.ts` | 35 | One college from an empty database to its second semester: setup, enrolment, timetable, teaching, end of semester, undo, locks, corrections, course map, question drafts, suggested comments, past papers, search, summaries |
| `server/src/__tests__/lan.test.ts`, `ai-fallback.test.ts` | 7 | HTTPS for phones, and the app without its AI service |
| `server/src/__tests__/security.test.ts` | 11 | Attacks that worked once: parallel guessing, lock-outs, left-over uploads, heavy PDFs, quiz hints, strange input |
| `server/src/__tests__/docs.test.ts` | 1 | `docs/API.md` names every route of the code, and no other |
| `ai-service/tests/test_rag.py` | 27 | Only allowed notes are used, invented quotes are dropped, student work never goes to a hosted model, question, comment and summary checks |

A test fails when a new table with a `section_id` has no lock for finished semesters, unless it is listed as an exception with a reason.

## Test cases of the project presentation

| ID | Case | Where it is tested |
| --- | --- | --- |
| T1, T2 | Valid and invalid sign-in | `api.test.ts`, authentication |
| T3 | A role cannot do what belongs to another | `api.test.ts`, role-based access; `college.test.ts`, refusals in every flow |
| T4 | Students see material of their own courses only | `api.test.ts`, resource visibility; `college.test.ts`, search |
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

## Backup

A backup of the demo data was restored into an empty database. People, enrolments, attendance, passwords, passages and files were the
same, and the locks of the finished semester still worked.

## Not tested

- Many people at the same time. There are no figures about speed under load.
- Real students and teachers. Nobody outside the team has used it yet.
- A screen reader from start to end. Names, order of focus and keyboard use were checked, not a full session.
- A security review by somebody else.
- A hosted language model.
- The camera check-in on many kinds of phones.
