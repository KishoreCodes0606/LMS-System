# SmartLearn

**AI-Powered Learning Management and Academic Automation System** — the
final-year project of Bengal College of Engineering & Technology, CSE, session 2026–27.

One responsive website with four role-based workspaces (Student, Teacher, HOD,
Administrator), one academic database, and a separate AI service that answers only
from approved subject material and cites its sources.

## What is in the box

| Part | Stack | Folder |
| --- | --- | --- |
| Web client | React 18, TypeScript, Vite, Tailwind CSS 4 | `client/` |
| Core API | Node.js, Express, TypeScript, JWT, bcrypt | `server/` |
| Database | PostgreSQL 18 + pgvector (relations, constraints, indexes) | `server/src/db/schema.sql` |
| AI service | Python FastAPI, retrieval-augmented generation, offline fallback | `ai-service/` |
| Documents | Architecture, database, API and test notes | `docs/` |

## With Docker

```bash
docker compose up -d --build
```

This starts the web app, the database and the AI service at http://localhost:8080, with nothing else to install. Demo data, the tutor's
language model, phones on the Wi-Fi and backups are in [docs/DOCKER.md](docs/DOCKER.md). The rest of this page is for running it without
Docker.

## Requirements

- Node.js 20 or newer (developed on Node 24)
- Python 3.10 or newer
- PostgreSQL 18 on port 5432 with the pgvector extension (`npm run db:setup` enables it)
- Optional: a graphics card with 4 GB for the local language model. No paid key is needed

## Quick start

```bash
npm run db:setup            # one time: create the smartlearn role and database (needs admin)
npm install                 # root helper (concurrently)
npm --prefix server install
npm --prefix client install
pip install -r ai-service/requirements.txt

npm run ai:models           # optional, one time: the local language model, about 3.1 GB
npm run dev                 # API :4000, web :5173, AI :8000
npm run db:seed             # in a second terminal: load the demo data (replaces everything in the database)
```

If the AI service was not running while you loaded the demo data, load it again, or choose **Prepare for the tutor again** on a
material. For a real college leave out the demo data and see [From an empty college](#from-an-empty-college-to-a-running-class).

Open http://127.0.0.1:5173 and sign in.

### Demo accounts

Password for every demo account: `Passw0rd!`

| Role | Email |
| --- | --- |
| Student | `student@smartlearn.edu` (also `suman.kumari@`, `anand.raj@`, …) |
| Teacher | `teacher@smartlearn.edu` (CS701 AI, CS702 ML) |
| Teacher | `swarup.hazra@smartlearn.edu` (CS703 Cloud) |
| Teacher | `rita.sen@smartlearn.edu` (CS704 Cyber Security) |
| HOD | `hod.cse@smartlearn.edu` (also teaches CS501 DBMS) |
| Administrator | `admin@smartlearn.edu` |

## Main features

**Student**: today's work with reasons, subjects with notes and past papers, search inside notes, subject map with the own state of each
concept, spaced practice, focus sessions, assignments, quizzes that survive a lost connection, QR check-in, attendance and marks
planner, result sheet, correction requests, calendar, and a tutor that answers from the notes and shows where.

**Teacher**: today's jobs, attendance register for keyboard and phone, QR check-in, class questions on the projector, assignments and
quizzes with suggested comments, examination marks, subject map editor, question drafts, and answers to correction requests.

**HOD**: class setup for the sections of the department, attendance and results in reach, reports, and teaching like any teacher.

**Administrator**: people, academic frame, end of a semester with undo and reopening, reports, settings and audit log.

Ctrl+K opens the search, `?` shows the shortcuts. Every page works in a light and a dark theme, and on a phone.

## Words

| In the app | Meaning | Name in the database and the API |
|---|---|---|
| Department | Who employs teachers and has a HOD, for example CSE | `departments` |
| Branch | What a student is admitted to, for example B.Tech CSE | `programmes` |
| Batch | The students of a branch who started in the same year | `batches` |
| Section | A class group of a batch in one semester, for example B | `sections` |
| Subject | What is taught, for example CS701 Artificial Intelligence | `courses` |

Administrators and HODs choose branch, year and section once, and every list follows that choice.

## From an empty college to a running class

1. `npm run create-admin -- "Full Name" name@college.edu ADM-001` makes the first administrator. It refuses once there is one.
   Every account that somebody else creates starts with a password that works once, to choose an own one.
2. The administrator adds departments, branches, batches, semesters, sections and accounts (Academic setup, Users and roles).
3. The HOD, or the administrator, does the rest under **Class setup**: subjects, the branch plan, and for each section its
   subjects, teachers, students and timetable. The page says what is still missing.

| Who | May change |
|---|---|
| Administrator | Everything, and only they finish a semester or reopen a finished section |
| HOD of the students' branch | Subjects, teachers, timetable, placement and electives of its sections |
| HOD of the subject | The subject itself, its notes for all sections and its subject map |
| Teacher of the class, HODs included | Attendance, assignments, quizzes, class questions and marks |

- Students get the compulsory subjects of their section by themselves. Electives, repeated and dropped subjects are a person's
  decision, and the automatic enrolment never undoes one.
- **Finish this semester** moves a batch to new sections. The old records are locked by the database itself, stay readable under
  Finished classes, and can be undone until the new semester has records. The administrator can open one finished section for up to
  14 days, with a written reason, to correct marks and attendance.
- **Corrections**: a student can say that an attendance record or a published mark is wrong. The class teacher changes the record or
  keeps it and says why. A semester cannot be finished while a request waits.
- **Subject map**: a teacher lists units and concepts, says what builds on what, and publishes it. Students see their own state of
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

Everything works without configuration. To change something, copy `server/.env.example` to `server/.env`. The example explains each
line. Without `JWT_SECRET` the server makes its own secret and keeps it in `server/.secret`, which is never committed.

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

The same model drafts multiple-choice questions about one concept of the subject map or one material. Each has the sentence of the notes
that holds its answer. The model then answers it without knowing the key, and only questions with exactly one right option are kept.
A teacher keeps, corrects or leaves out every single one before students see it.

While marking, a teacher can ask for suggested comments on written work: what does not match the notes, what the task asks for and the
work leaves out, and what was done well. This uses the local model only, never a hosted one, and sends no name. A correction needs two
opinions of the model. The teacher picks and edits the comments, always gives the mark, and the student sees that AI helped.

Summaries go section by section, so none is skipped. Each part is compared with its section and shows the sentences behind it. The first
summary of a note is kept, so only its first reader waits. The sentences about the numbers of a subject are written by fixed rules.

Past papers are for people only: the tutor does not read them, because a question is not a fact. For a hosted model, set `OPENAI_API_KEY`,
`OPENAI_BASE_URL`, `OPENAI_MODEL` and `EMBEDDING_MODEL` in the environment of the AI service. The local model still comes first, and student work
never goes to a hosted one.

## Scripts

```bash
npm run dev          # run all three services
npm run build        # type-check and build the client, compile the server
npm test             # API tests
npm run test:ai      # tests of the AI service, without a model
npm run test:all     # both test suites
npm start            # serve the built app and API from one address (run build first)
npm run start:wifi   # the same over HTTPS, open to phones on your Wi-Fi (see below)
npm run db:seed      # reset and reseed the demo data
npm run ai           # run only the AI service
npm run backup       # save the database and all uploaded files in backups/<date>
npm run restore -- backups/<date> --yes   # put a backup back (stop the app first)
```

### Backups

`npm run backup` needs the PostgreSQL tools (`pg_dump`), which come with PostgreSQL. It looks for them in the usual folder and in `PG_BIN`.
A backup counts only when it is complete. Restoring first saves what is there now. Keep copies on another disk, and run it daily
with the Windows Task Scheduler. A backup holds personal data, so protect it like the database.

### Phones on your Wi-Fi

`npm run build`, then `npm run start:wifi`. It prints one `https://` address to open on a phone. HTTPS
is needed because phones allow the camera only on a secure address, and the check-in scanner uses it.

- It uses port 4443, so it can run beside `npm run dev`. Set `LAN_PORT` to change it.
- This computer makes its own certificate and keeps it in `server/certs` (never committed). A phone
  warns once: on Android choose Advanced, then Proceed; on iPhone choose Show Details, then visit
  this website. Nothing is installed on the phone.
- For a real certificate, set `TLS_CERT_FILE` and `TLS_KEY_FILE`.
- Anyone on the same network can reach the sign-in page. Use it for demos, not for real records.

## Limits

- **Size**: one college on one server. It was measured with 5 branches, 4 years and 4,000 students signing in, checking in and taking
  quizzes in the same minutes (`docs/TESTING.md`). Real students have not used it yet. Several colleges in one installation are not
  possible. The tutor answers about two people at a time on a small graphics card.
- Before real records go in, the college has to approve the use of the data. Run it with a real certificate, a daily backup, and
  without the demo accounts.
- AI is advice. It never gives a mark, never changes a record, and every question or comment it writes waits for a teacher. It can be
  wrong. How often, on small test sets, is in `ai-service/eval/RESULTS.md`.
- There is no email, so a forgotten password is reset by the administrator. Single sign-on, ERP, biometrics and fees are not part of it.

## Screenshots

![The first page of a student: what to do first, attendance and work](docs/screenshots/student-today.jpg)

![Subject map with the student's own state of each concept](docs/screenshots/subject-map.jpg)

![Tutor answer with the note it rests on](docs/screenshots/tutor.jpg)

![Marking with suggested comments and the sentence they are about](docs/screenshots/marking.jpg)

## Documentation

- `docs/ARCHITECTURE.md` — layers, request flow, RAG pipeline, PostgreSQL mapping
- `docs/DESIGN.md` — presentation-aligned design: objectives, DFD level 0/1,
  flowchart, module map (the ER diagram is a separate deliverable)
- `docs/DATABASE.md` — entities, keys and relationships
- `docs/API.md` — REST endpoint reference with roles
- `docs/DOCKER.md` — everything in containers
- `docs/TESTING.md` — what is tested, how, and what is not
- `docs/SECURITY.md` — what was attacked, what was fixed and what is accepted
- `ai-service/eval/RESULTS.md` — how good the AI answers, questions, comments and summaries are
- `docs/archive/` — reports of earlier stages
