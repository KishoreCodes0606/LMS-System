# System design (from the project presentation)

This document follows the SmartLearn final-year presentation: objectives, methodology,
DFD level 0 and level 1, role flows and module map. The **ER diagram is not included**
here. It is a separate deliverable and still needs improvement.

## 1. Problem and objectives

The presentation lists four problems: fragmented academic information, repetitive
administrative work, no central permission-aware reporting, and ungrounded AI answers.

| # | Objective (slide 5) | Where it is implemented |
| --- | --- | --- |
| 1 | Unified, responsive role-based LMS | `client/src/components/Layout.tsx`, 19 pages under `client/src/pages` |
| 2 | Secure authentication and server-side RBAC | `server/src/auth.ts`, `server/src/middleware/auth.ts`, `services/access.ts` |
| 3 | Central academic data and workflows | 19-table schema in `server/src/db/schema.sql` |
| 4 | Student and teacher academic modules | Courses, timetable, attendance, assignments, exams, notices, resources |
| 5 | Course-grounded AI tutor | `ai-service/app/service.py` + `POST /api/ai/tutor` |
| 6 | AI document summarisation | `POST /api/ai/summarize` → `/summarize` |
| 7 | Draft quizzes with teacher review | `POST /api/ai/quiz` (status `draft`), review route |
| 8 | Descriptive learning-progress insights | `POST /api/ai/insights` |
| 9 | Validated, accountable operations | Unique keys, enrolment checks, audit log, CSV exports |

## 2. Roles and scope

| Role | Own workspace | Data scope |
| --- | --- | --- |
| Student | courses, materials, attendance, assignments, exams, AI tutor | own enrolments, own records, approved materials |
| Teacher | assigned classes, attendance register, materials, marking, AI drafts | courses and sections in `faculty_courses` |
| HOD | department totals, course oversight, reports | courses in the department |
| Admin | users, roles, master data, audit, reports | institution-wide |

All checks run in the Express layer. Hiding a menu item in the browser is cosmetic only.

## 3. DFD level 0 (context)

```mermaid
flowchart LR
  S[Student] -->|login, material and AI requests, submissions| P((0<br/>SmartLearn<br/>System))
  T[Teacher] -->|resource uploads, attendance, assignments, quiz requests| P
  H[HOD] -->|report requests| P
  A[Administrator] -->|user, role and master-data changes| P
  P -->|dashboards, materials, results| S
  P -->|confirmations, AI drafts| T
  P -->|oversight information, reports| H
  P -->|confirmations, exports| A
  P -->|authorised prompt + retrieved context| L[External LLM provider]
  L -->|generated answer| P
```

The LLM provider is optional. Without an API key the AI service uses a local
extractive fallback, so the same flows work offline.

## 4. DFD level 1

```mermaid
flowchart TB
  U[Student / Teacher / HOD / Admin] -->|login| P1[1.0 Authentication<br/>and role authorisation]
  P1 --> D1[(D1 Users and roles)]
  U -->|requests| P2[2.0 User and academic<br/>management]
  P2 --> D2[(D2 Academic master data)]
  P2 --> P3[3.0 Course, resource and<br/>timetable management]
  P3 --> D3[(D3 Courses and enrolments)]
  P3 --> P4[4.0 Attendance and<br/>assignment management]
  P4 --> D4[(D4 Attendance and assignments)]
  P3 --> P5[5.0 AI processing<br/>and RAG service]
  P5 --> D5[(D5 Resources and<br/>vector embeddings)]
  P5 <-->|prompt + context / response| L[External LLM provider]
  P2 --> P6[6.0 Reports and<br/>academic insights]
  P3 --> P6
  P4 --> P6
  P6 --> D6[(D6 Reports and audit records)]
  P6 -->|reports, CSVs, audit view| U
  D1 -->|role and scope| P2
```

## 5. Methodology and flowchart (slide 8)

```mermaid
flowchart TD
  Start([Open SmartLearn]) --> Login[Enter credentials]
  Login --> Check{Authentication<br/>and role check}
  Check -- invalid --> Error[Show error] --> Login
  Check -- valid --> Route[Route to dashboard:<br/>Student / Teacher / HOD / Admin]
  Route --> Api[Express backend<br/>validates role and scope]
  Api --> Db[(Database read or write)]
  Db --> Result[Return academic data or result]
  Result --> Ai{AI feature<br/>requested?}
  Ai -- no --> Display[Display page]
  Ai -- yes --> Rag[FastAPI service:<br/>retrieval over permitted chunks]
  Rag --> Llm[Optional external LLM]
  Llm --> Sources[Answer with source references]
  Sources --> Display
  Display --> End([End])
```

## 6. AI (RAG) flow in this prototype

1. Teacher uploads PDF/TXT/MD/CSV. Express extracts text and stores it with metadata.
2. Express sends the text to `POST /ingest`. The AI service chunks it (900 characters,
   150 overlap), embeds each chunk with a 384-dimension vector, and stores it in the
   `ai_chunks` table (`vector(384)`) with the course and document id.
3. Student asks a question. Express checks course access and builds the list of indexed
   resource ids the user may read. Only that list goes to `/tutor/ask`.
4. PostgreSQL ranks the chunks of those documents by cosine distance, the service
   drops weak matches, and it
   answers with citations. If nothing is relevant, it says the material does not cover
   the question.
5. The exchange is logged in `ai_interactions`. Quizzes are stored as `draft` until a
   teacher approves or rejects them.

The server never sends a role to the AI service. It sends only allowed document ids.

## 7. Technology stack

| Layer | Presentation | In this build |
| --- | --- | --- |
| Front end | React, TypeScript, Tailwind CSS | React 18, TypeScript, Vite, Tailwind CSS 4 |
| Back end | Node.js, Express | Node 24, Express 4, JWT, bcrypt, zod |
| Database | PostgreSQL + pgvector | PostgreSQL 18.6 through `pg`, same relational schema; pgvector path in `docs/ARCHITECTURE.md` |
| AI service | Python, FastAPI, LLM client, embeddings | FastAPI, deterministic local embeddings, optional OpenAI-compatible provider |
| Tests | Jest/Vitest, Supertest, Pytest | `node:test` + Supertest (20), `unittest` + TestClient (5) |

Why PostgreSQL: it is the database named in the synopsis, and this computer runs
PostgreSQL 18.6. The only database code is `server/src/db.ts`, so the UI and the
business rules do not depend on the SQL dialect.

## 8. Modules and where to find them

| Module | Files |
| --- | --- |
| Authentication and roles | `server/src/auth.ts`, `routes/auth.routes.ts`, `middleware/auth.ts` |
| Users and master data | `routes/users.routes.ts`, `routes/catalog.routes.ts`, `pages/admin/*` |
| Courses, rosters, timetable | `routes/courses.routes.ts`, `routes/catalog.routes.ts`, `pages/Courses.tsx`, `pages/Timetable.tsx` |
| Attendance | `routes/attendance.routes.ts`, `pages/Attendance.tsx` |
| Assignments and review | `routes/assignments.routes.ts`, `pages/Assignments.tsx`, `pages/AssignmentDetail.tsx` |
| Resources and extraction | `routes/resources.routes.ts`, `services/files.ts` |
| AI tutor, summary, quiz, insights | `routes/ai.routes.ts`, `ai-service/app/*` |
| Reports and audit | `routes/reports.routes.ts`, `services/audit.ts`, `pages/Reports.tsx` |

## 9. Results (slide 14 screens)

| Planned interface | Status |
| --- | --- |
| Login and role selection | Done — `docs/screenshots` and live page |
| Student dashboard | Done — `docs/screenshots/dashboard-student.png` |
| Teacher dashboard | Done — tested in the browser |
| HOD and admin dashboard | Done — totals, reports, audit |
| AI tutor with sources | Done — `docs/screenshots/tutor-grounded-answer.png` |
| Document summarisation | Done — resource detail |
| AI draft quiz review | Done — AI studio |
| Attendance and reports | Done — `docs/screenshots/attendance-register.png` |

## 10. Limitations (as the presentation notes)

- Hosted AI needs internet and a paid key. The offline fallback is extractive and less
  natural.
- Retrieval quality depends on text extraction and metadata.
- AI output can be wrong. Every draft needs teacher review.
- The prototype uses synthetic demo data. Embeddings are still stored in the AI
  service, not in a pgvector table.
- SSO, ERP, mobile app, multilingual tutoring and calendar or email integration are out
  of the initial scope.
