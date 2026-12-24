# SmartLearn architecture

Design, DFD level 0/1 and the presentation module map: `docs/DESIGN.md`.

## Layers

```
Browser (React 18 + TypeScript, responsive)
        │  HTTPS / JSON  (Bearer JWT)
        ▼
Express API  ──  auth, RBAC, validation, business rules, audit log
        │  SQL                          │  HTTP (shared service key)
        ▼                               ▼
PostgreSQL 18                      FastAPI AI service
(academic records, files meta,     chunking + embeddings + LLM client
 ai_chunks with pgvector)
        │                               │
        ▼                               ▼
uploads/ (approved documents)      provider API (optional)
```

Core academic transactions never depend on the AI service. If the AI service is
down, attendance, marks, materials, notices and reports still work; AI features show
a clear error.

## Request flow

- Browser → React → Express API → database.
- AI: Browser → Express (authorization and course scope) → FastAPI → retrieval
  restricted to permitted document ids → answer with sources → Express logs the
  interaction and returns it.

The AI service never receives a role from the client. Express sends only the
document ids that the requesting user may read.

## Role scope

| Role | Data scope |
| --- | --- |
| Student | own enrolments, own submissions, own attendance, approved materials for enrolled courses |
| Teacher | courses/sections assigned in `faculty_courses`; submissions for those assignments |
| HOD | courses, staff, attendance and reports for their department |
| Administrator | institution-wide configuration, users, reports, audit log |

Checks run on the server for every request. Client-side hiding is only cosmetic.

## RAG pipeline

1. Teacher uploads a PDF/TXT/MD/CSV file (max 10 MB).
2. Express extracts text (`pdfjs-dist` for PDF, UTF-8 read for text formats) and stores
   the text plus file metadata in the database.
3. Express calls `POST /ingest` with `document_id`, `course_id`, `title`, `text`.
4. The AI service cleans the text, starts a new passage at each heading (900 characters at most), gives each passage a
   vector and stores it with its course, its document and the name of the model that made the vector.
5. A question arrives at `POST /api/ai/tutor`. Express checks course access and builds
   the list of indexed resource ids the user may read.
6. FastAPI ranks the passages of that allowed set by meaning (bge-small-en-v1.5) and by shared words, joins both
   rankings and keeps the best four. If nothing is near enough, the tutor says that the notes do not cover the question.
7. The local model (Qwen3.5-4B in llama.cpp) says whether the passages answer the question, and if so gives each
   sentence with an exact quote. Code drops a sentence whose quote is not in the notes. A second call then checks that
   each sentence says no more than its quote; one that does is dropped, or replaced by the quote when it is the answer.
8. The answer returns with the passages used and their quotes. Without a model the tutor quotes the closest sentences.

Vectors of two models are never compared. When the model changes, `refresh_index` prepares the stored passages again
at start-up. Without the local search model a hashed word vector of the same size (384) is used.

Summaries read a note section by section. Each part is compared with its section, and the first summary is kept in
`resources.summary_json`. Past papers are never prepared for the tutor.

AI output is advisory. Quizzes are stored as drafts and need a teacher decision.
AI never writes official marks, attendance or notices.

## Uploads

Files are stored outside the web root in `server/uploads/` with a random name. The
database keeps the original name, MIME type, size, uploader, course, audience,
version and processing status. Downloads go through an authorized API route.
Only PDF, TXT, MD and CSV files are accepted. `.docx` is not supported;
export to PDF first.

## Database

The synopsis specifies PostgreSQL with pgvector, so the API runs on PostgreSQL 18.
The schema is `server/src/db/schema.sql`; the data access layer is one module,
`server/src/db.ts`. It uses a `pg` connection pool and rewrites the readable `?`
placeholders into PostgreSQL `$1…$n` form, so route code stays short.

The role and database come from `scripts/setup-postgres.ps1` (run once): role
`smartlearn`, database `smartlearn`. `DATABASE_URL` sets the target. `npm run db:seed`
drops and rebuilds the `public` schema, then loads the demo data.

Type notes: timestamps use `TIMESTAMPTZ`; `session_date` and `start_time` stay `TEXT`
so a date-only value does not shift with the server time zone; flags (`is_active`,
`pinned`, `grounded`) are `BOOLEAN`; `bigint` and `numeric` results are parsed to
JavaScript numbers so the client keeps receiving numbers.

The `vector` extension (pgvector 1.0.0) is enabled in this server. The AI service owns
one extra table, `ai_chunks`, in the same database:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `bigint` identity | primary key |
| `document_id` | `text` | `resource-<id>`; unique with `chunk_index` |
| `resource_id` | `integer` | the resource the chunk came from |
| `course_id` | `integer` | course scope for retrieval |
| `title` | `text` | resource title shown in citations |
| `chunk_index` | `integer` | position in the document |
| `text` | `text` | chunk body, at most about 900 characters |
| `embedding` | `vector(384)` | embedding of the chunk |
| `created_at` | `timestamptz` | index time |

Indexes: `hnsw (embedding vector_cosine_ops)` for nearest-neighbour search, plus
`document_id` and `course_id` for scope filters. The AI service creates the table if it
is missing and never joins it to academic records. Retrieval uses the `<=>` cosine
distance operator inside the allowed document set, so the ranking runs in PostgreSQL.

Embeddings are 384 dimensions in both providers: the OpenAI-compatible request asks for
`dimensions: 384`, and the offline hashed embedding already uses that size. A change of
dimension needs a new column type and a reindex.

`scripts/setup-postgres.ps1` enables the extension once in `template1` and in the
`smartlearn` database. New databases, including the temporary test databases, then
already have `vector` and need no superuser call.

## Security

What was attacked, fixed and accepted is in [SECURITY.md](SECURITY.md).

- Passwords are hashed with bcrypt. A password that another person chose works once, to choose an own one. Eight wrong passwords in
  15 minutes make that device wait for that account. A new password signs out every other device.
- Every route checks role and ownership on the server. One rule for reading a class and one for changing it live in
  `server/src/services/access.ts`.
- Each installation makes its own secret for signing logins (`server/.secret`), unless `JWT_SECRET` is set.
- The API answers its own web app only, there is no access for other sites. Security headers limit scripts, frames and forms to the
  app itself.
- Input is checked with zod and SQL always uses parameters. Uploads have limits for type and size, get random names and are served
  only after a rights check.
- Finished semesters are locked by triggers in the database, so a mistake in a route cannot change them.
- The AI service listens on this computer only and needs a key. Student work goes to the local model only.
- The audit log keeps sign-ins, changed marks, attendance, corrections, people, publishing, deletions and exports.

`npm run backup` and `npm run restore` save and restore the database with all uploaded files.
