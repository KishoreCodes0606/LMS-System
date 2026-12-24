# Architecture

How the parts of SmartLearn work together. Objectives and data flow diagrams are in [DESIGN.md](DESIGN.md), tables in [DATABASE.md](DATABASE.md).

## The parts

```mermaid
flowchart TB
  B[Browser: React app] -->|HTTPS, JSON, login token| A
  subgraph Server computer
    A[API: Express] -->|SQL| D[(PostgreSQL + pgvector)]
    A -->|service key| I[AI service: FastAPI]
    A -->|own process| P[PDF reader]
    A -->|threads| W[Password checks]
    A --> F[Uploaded files]
    I --> D
    I -->|model key| M[Language model]
    I -->|model key| S[Search model]
  end
  I -.->|optional, never student work| H[Hosted model]
```

| Part | Job | Folder |
| --- | --- | --- |
| Web app | Pages, offline answers of a quiz, QR scanner | `client/src` |
| API | Sign-in, rights, rules, files, audit log. Serves the built web app too | `server/src` |
| Database | All records, the search, the passages of the notes, the lock of finished semesters | `server/src/db/schema.sql` |
| AI service | Finds passages, asks the model, checks what it writes | `ai-service/app` |
| Models | Two `llama-server` programs. The AI service starts them, or finds them in containers | `ai-service/app/runner.py` |

Nothing academic depends on the AI service. When it is down, attendance, marks, notes and reports work, and the AI features say that they do not.

## A request

1. The browser sends its token. The API looks up who it is, so a blocked person or a changed role counts at once.
2. zod checks the input. A wrong value is refused with a message for people.
3. `services/access.ts` decides whether this person may read or change this class. There is one rule for reading and one for changing, and every
   route uses them. Hiding a button in the browser is comfort, not protection.
4. SQL runs with parameters only, through `db.ts`, the only place that knows the database driver.
5. Changes that matter are written into the audit log.

| Role | Reaches |
| --- | --- |
| Student | Own subjects, own records, notes for students |
| Teacher | Classes in `faculty_courses` |
| HOD | Subjects and sections of the department, and the classes they teach |
| Administrator | Everything |

Administrators and HODs choose branch, year and section once (`client/src/lib/scope.tsx`), and the lists follow. That choice is a filter, not a right.

## Built for a whole college

| Problem | Answer |
| --- | --- |
| The same small question thousands of times: who is this, is a class question open | `services/memory.ts` keeps the answer for seconds. A write through `db.ts` to one of its tables forgets it at once |
| 4,000 people sign in | Passwords are checked in threads of their own (`services/passwordWork.ts`), so other requests go on |
| Large lists | Filtered by branch, year and section in the database, and sent in portions |
| Heavy PDFs | Read in a process of their own with limits for time, memory and pages (`services/pdfText.ts`). A bad file ends that process, not the server |
| The same SQL again and again | Prepared once for each connection |

It is made for **one** server process. The memory and the counters for wrong passwords live in it. Measurements are in
[TESTING.md](TESTING.md#a-whole-college).

## The way of an answer

**Before: a note is prepared.** The API reads the text of the file and stores it. The AI service cuts it into passages of up to 900 letters, starting a
new one at each heading, gives each passage a vector and stores it with the subject and the name of the model that made the vector.

**A question:**

```mermaid
flowchart TD
  Q[Question] --> R[API: which notes may this person read?]
  R --> S[Search these notes by meaning and by words, keep the best four passages]
  S --> N{Near enough?}
  N -- no --> X[The notes do not cover it]
  N -- yes --> M[Model: do the passages answer it? One exact quote for each sentence]
  M -- no --> X
  M -- yes --> C[Code: is the quote really in the notes? Otherwise drop the sentence]
  C --> V[Model, second look: does the sentence say more than its quote?]
  V --> A[Answer with quotes and sources]
```

Without a model the tutor shows the closest sentences word for word. The same happens when all seats are taken for too long, or an answer
takes too long. The seats, waiting times and other settings are in the [README](../README.md#8-tuning-the-ai).

| Feature | File | Check |
| --- | --- | --- |
| Tutor | `tutor.py` | Quote is in the notes, and the sentence says no more than the quote |
| Summary | `summary.py` | Each part against its section. The first summary is kept in `resources.summary_json` |
| Question drafts | `questions.py` | The model answers its own question without the key. Exactly one option may be right |
| Comments on work | `feedback.py` | A correction needs two opinions. Nothing about marks. Own model only |

- The AI service is told which notes are allowed. It never decides about rights.
- Vectors of two models are never compared. When the model changes, the stored passages are prepared again at the start.
- Past papers are not prepared: a question is not a fact.
- A person may have two requests running and 40 in ten minutes (`services/aiLimit.ts`).
- AI writes no mark, no attendance and no notice. Everything it drafts waits for a teacher.

## Files

Uploads get a random name outside the web folder. The database keeps the original name, type, size and owner. A download goes through a route that
checks the rights. Notes may be PDF, TXT, MD or CSV up to 10 MB.

## Search

`GET /search` looks through the notes and past papers the person may open, by their words, with an index of PostgreSQL (`material_words`). The title
weighs more. Subjects and assignments in the same window come from their own lists.

## End of a semester

A semester ends for one batch. In one transaction the sections are closed, the students move to new ones, get their compulsory subjects, and the move is
recorded so that it can be undone. From then on **triggers in the database** refuse changes to the finished classes, so a mistake in a route cannot
change them. An administrator can open one section for corrections of marks and attendance for up to 14 days.

## Security

- Passwords are stored with bcrypt. One that another person chose works once. A new password signs out every other device.
- Eight wrong passwords in 15 minutes make that device wait for that account.
- Each installation makes its own secret for logins, unless `JWT_SECRET` is set.
- Security headers limit scripts, frames and forms to the app itself, and no other site may call the API.
- The AI service and the models listen on this computer only, or inside Docker, and need keys.

What was attacked, fixed and accepted: [SECURITY.md](SECURITY.md).

## Ways to run it

| | Web app | API | AI service | Models |
| --- | --- | --- | --- | --- |
| `npm run dev` | Vite, 5173 | 4000 | 8000 | 8091 and 8092, started by the AI service |
| `npm start` | From the API | 4000 | `npm run ai` | the same |
| `npm run start:wifi` | From the API | 4443, HTTPS | `npm run ai` | the same |
| Docker | From the API | 8080 | inside only | containers of their own, see [DOCKER.md](DOCKER.md) |
