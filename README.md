# SmartLearn

**AI-Powered Learning Management and Academic Automation System** — a working
prototype of the final-year project synopsis (Bengal College of Engineering &
Technology, CSE, session 2026–27).

One responsive website with four role-based workspaces (Student, Teacher, HOD,
Administrator), one academic database, and a separate AI service that answers only
from approved course material and cites its sources.

## What is in the box

| Part | Stack | Folder |
| --- | --- | --- |
| Web client | React 18, TypeScript, Vite, Tailwind CSS 4 | `client/` |
| Core API | Node.js, Express, TypeScript, JWT, bcrypt | `server/` |
| Database | PostgreSQL 18 + pgvector (relations, constraints, indexes) | `server/src/db/schema.sql` |
| AI service | Python FastAPI, retrieval-augmented generation, offline fallback | `ai-service/` |
| Documents | Architecture, database, API and test notes | `docs/` |

## Requirements

- Node.js 20 or newer (developed on Node 24)
- Python 3.10 or newer
- PostgreSQL 18 on port 5432 (installed on this computer), with the pgvector extension
  (installed and enabled by `npm run db:setup`), and no paid AI key

## Quick start

```bash
npm run db:setup            # one time: create the smartlearn role and database (needs admin)
npm install                 # root helper (concurrently)
npm --prefix server install
npm --prefix client install
pip install -r ai-service/requirements.txt

npm run db:seed             # create and seed the database (runs the AI indexer if :8000 is up)
npm run dev                 # API :4000, web :5173, AI :8000
```

If the AI service was not running during seeding, start the app and open a course as
a teacher. Use **Reindex** on each material, or upload a new one.

Open http://127.0.0.1:5173 and sign in.

### Demo accounts

Password for every demo account: `Passw0rd!`

| Role | Email |
| --- | --- |
| Student | `student@smartlearn.edu` (also `suman.kumari@`, `anand.raj@`, …) |
| Teacher | `teacher@smartlearn.edu` (CS701 AI, CS702 ML) |
| Teacher | `swarup.hazra@smartlearn.edu` (CS703 Cloud, CS501 DBMS) |
| Teacher | `rita.sen@smartlearn.edu` (CS704 Cyber Security) |
| HOD | `hod.cse@smartlearn.edu` |
| Administrator | `admin@smartlearn.edu` |

## Main features

**Student** — dashboard, enrolled courses, study materials, weekly timetable,
own attendance and history, assignment submission,
marks and feedback, announcements, examination schedule, academic history,
course-grounded AI tutor.

**Teacher** — assigned courses and sections, class sessions and attendance register,
material upload (PDF/TXT/MD/CSV) with text extraction and AI indexing, assignments,
submission review with marks and feedback, notices, exam schedule, class history,
AI summaries, AI quiz drafts for approval, learning insights.

**HOD** — department totals, course overview, attendance oversight per course,
department CSV exports.

**Administrator** — user and role management, password reset, academic master data
(departments, programmes, batches, semesters, sections, courses), active semester,
audit log, reports.

**AI (RAG)** — documents are chunked, embedded and stored as `vector(384)` rows in the
`ai_chunks` table (pgvector). A question is answered from the nearest passages of the
requesting user's permitted resources only, ordered by cosine distance in PostgreSQL. Every answer carries source references and an advisory notice.
Generated quizzes stay in `draft` until a teacher approves or rejects them.

## From an empty college to a running class

1. `npm run create-admin -- "Full Name" name@college.edu ADM-001` makes the first administrator. It refuses once there is one.
2. The administrator adds departments, programmes, batches, semesters, sections and accounts (Academic setup, Users and roles).
3. The HOD, or the administrator, does the rest under **Class setup**: subjects, the programme plan, and for each section its
   subjects, teachers, students and timetable. The page says what is still missing.

| Who | May change |
|---|---|
| Administrator | Everything, and only they finish a semester or reopen a finished section |
| HOD of the students' programme | Subjects, teachers, timetable, placement and electives of its sections |
| HOD of the subject | The subject itself, its notes for all sections and its course map |
| Teacher of the class, HODs included | Attendance, assignments, quizzes, class questions and marks |

- Students get the compulsory subjects of their section by themselves. Electives, repeated and dropped subjects are a person's
  decision, and the automatic enrolment never undoes one.
- **Finish this semester** moves a batch to new sections. The old records are locked by the database itself, stay readable under
  Finished classes, and can be undone until the new semester has records. The administrator can open one finished section for up to
  14 days, with a written reason, to correct marks and attendance.
- **Course map**: a teacher lists units and concepts, says what builds on what, and publishes it. Students see their own state of
  each concept and practise it on its own.

## Institutional branding

The official BCET crest lives in one place, `client/public/assets/bcet-logo.png`, and
is rendered by `client/src/components/BCETLogo.tsx`. It appears in the sidebar of all
four roles, on the sign-in page, in the result sheet letterhead and in the printable
report header. The favicons (`favicon-32.png`, `favicon-192.png`,
`apple-touch-icon.png`) are generated from the same artwork with the original
proportions kept. SmartLearn stays the application name; the college name appears as
the institution.

## Configuration

Copy `.env.example` to `server/.env` (the defaults work without it):

```
PORT=4000
JWT_SECRET=change-this
AI_SERVICE_URL=http://127.0.0.1:8000
AI_SERVICE_KEY=smartlearn-dev-key
DATABASE_URL=postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn
```

The AI service reads the same `DATABASE_URL` to reach the `ai_chunks` table.

The web client sends `/api` calls to the port in `client/.env` (`API_PORT`, default 4000).
If port 4000 is used by another program, set `PORT` in `server/.env` and `API_PORT` in
`client/.env` to the same free port (for example 4100).

### The tutor's language model

`npm run ai:models` downloads a local model once (about 3.1 GB, into `models/`, checked against published checksums). It runs on
this computer only, best with a graphics card that has 4 GB or more, and starts and stops with `npm run dev`. No key, no cost, and
no question leaves the computer. Without it, or with `LOCAL_AI=off`, the tutor quotes sentences from the notes instead.

Every sentence the model writes must carry an exact quote. Code looks the quote up in the notes and drops the sentence when it is
not there. A second check drops a sentence that says more than its quote. `npm run ai:eval` measures the tutor on a fixed set of questions;
the last results are in `ai-service/eval/RESULTS.md`.

The same model drafts multiple-choice questions about one concept of the course map or one material. Each has the sentence of the notes
that holds its answer. The model then answers it without knowing the key, and only questions with exactly one right option are kept.
A teacher keeps, corrects or leaves out every single one before students see it.

While marking, a teacher can ask for suggested comments on written work: what does not match the notes, what the task asks for and the
work leaves out, and what was done well. This uses the local model only, never a hosted one, and sends no name. A correction needs two
opinions of the model. The teacher picks and edits the comments, always gives the mark, and the student sees that AI helped.

Summaries and course insights do not use the local model yet. For a hosted model, set `OPENAI_API_KEY`,
`OPENAI_BASE_URL`, `OPENAI_MODEL` and `EMBEDDING_MODEL` in the environment of the AI service. The local tutor still comes first.

## Scripts

```bash
npm run dev          # run all three services
npm run build        # type-check and build the client, compile the server
npm test             # API tests (auth, RBAC, attendance rules, grading limits)
npm run test:ai      # RAG scope and grounding tests for the AI service
npm run test:all     # both test suites
npm start            # serve the built app and API from one address (run build first)
npm run start:wifi   # the same over HTTPS, open to phones on your Wi-Fi (see below)
npm run db:seed      # reset and reseed the demo data
npm run ai           # run only the AI service
```

### Phones on your Wi-Fi

`npm run build`, then `npm run start:wifi`. It prints one `https://` address to open on a phone. HTTPS
is needed because phones allow the camera only on a secure address, and the check-in scanner uses it.

- It needs a private `JWT_SECRET` of at least 24 characters in `server/.env`.
- It uses port 4443, so it can run beside `npm run dev`. Set `LAN_PORT` to change it.
- This computer makes its own certificate and keeps it in `server/certs` (never committed). A phone
  warns once: on Android choose Advanced, then Proceed; on iPhone choose Show Details, then visit
  this website. Nothing is installed on the phone.
- For a real certificate, set `TLS_CERT_FILE` and `TLS_KEY_FILE`.
- Anyone on the same network can reach the sign-in page. Use it for demos, not for real records.

## Scope and honesty notes

- This is an **academic prototype**, not a production deployment. It uses synthetic
  demo data. Real student data needs institutional approval.
- AI output is advisory. It never changes marks, attendance or official records, and
  quiz drafts need teacher review.
- The synopsis specifies **PostgreSQL with pgvector**. The prototype runs on the
  PostgreSQL 18 server of this computer with pgvector 1.0.0. Embeddings live in an
  `ai_chunks` table (`vector(384)`, HNSW index) inside the same database, separate from
  the academic records. `docs/ARCHITECTURE.md` gives the table design.
- Email sending, SSO, ERP integration, biometric attendance and fee modules are
  outside the synopsis scope and are not implemented.

## Screenshots

![Student dashboard](docs/screenshots/dashboard-student.png)

![Grounded AI tutor answer with sources](docs/screenshots/tutor-grounded-answer.png)

![Teacher attendance register](docs/screenshots/attendance-register.png)

## Documentation

- `docs/ARCHITECTURE.md` — layers, request flow, RAG pipeline, PostgreSQL mapping
- `docs/DESIGN.md` — presentation-aligned design: objectives, DFD level 0/1,
  flowchart, module map (the ER diagram is a separate deliverable)
- `docs/DATABASE.md` — entities, keys and relationships
- `docs/API.md` — REST endpoint reference with roles
- `docs/TESTING.md` — automated and browser tests, T1–T10 mapping, limitations
