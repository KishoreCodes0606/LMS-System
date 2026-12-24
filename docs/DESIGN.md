# System design (from the project presentation)

This document follows the SmartLearn final-year presentation: objectives, methodology,
DFD level 0 and level 1, role flows and module map. The **ER diagram is not included**
here. It is a separate deliverable and still needs improvement.

## 1. Problem and objectives

The presentation lists four problems: fragmented academic information, repetitive
administrative work, no central permission-aware reporting, and ungrounded AI answers.

| # | Objective (slide 5) | Where it is implemented |
| --- | --- | --- |
| 1 | Unified, responsive role-based LMS | `client/src/components/Layout.tsx`, pages under `client/src/pages` |
| 2 | Secure authentication and server-side RBAC | `server/src/auth.ts`, `server/src/middleware/auth.ts`, `services/access.ts` |
| 3 | Central academic data and workflows | `server/src/db/schema.sql` |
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

The external provider is optional. A model on this computer does the work without a key, and without any model the tutor
quotes the notes, so the same flows work offline.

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

## 6. AI flow

See [ARCHITECTURE.md](ARCHITECTURE.md), RAG pipeline. In short: the server decides which notes a person may read, the AI service finds
the closest passages among them, a model on this computer answers with an exact quote for each sentence, and code drops every
sentence whose quote is not in the notes.

## 7. Technology stack

| Layer | Presentation | In this build |
| --- | --- | --- |
| Front end | React, TypeScript, Tailwind CSS | React 18, TypeScript, Vite, Tailwind CSS 4 |
| Back end | Node.js, Express | Node 24, Express 4, JWT, bcrypt, zod |
| Database | PostgreSQL + pgvector | PostgreSQL 18 with pgvector, through `pg` |
| AI service | Python, FastAPI, LLM client, embeddings | FastAPI, local models in llama.cpp (Qwen3.5-4B, bge-small-en-v1.5), optional OpenAI-compatible provider |
| Tests | Jest/Vitest, Supertest, Pytest | `node:test` with Supertest, `unittest` with TestClient; see `docs/TESTING.md` |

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

## 9. Limits

See the section Limits in the [README](../README.md) and "Not tested" in [TESTING.md](TESTING.md).
