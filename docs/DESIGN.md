# System design

Objectives, roles, data flow diagrams and modules of SmartLearn. How the parts work together is in [ARCHITECTURE.md](ARCHITECTURE.md), and the
entity diagram is in [DATABASE.md](DATABASE.md).

## 1. Problem and objectives

Four problems started the project: academic information in many places, administrative work done again and again, no central reports that respect
who may see what, and AI answers that rest on nothing.

| # | Objective | Where it is |
| --- | --- | --- |
| 1 | One website for four roles, on computer and phone | `client/src/components/Layout.tsx`, pages under `client/src/pages` |
| 2 | Safe sign-in, and rights checked on the server | `server/src/auth.ts`, `server/src/middleware/auth.ts`, `services/access.ts` |
| 3 | One place for academic data, from an empty college to the next semester | `server/src/db/schema.sql`, `routes/setup.routes.ts`, `routes/semester.routes.ts` |
| 4 | Daily work of students and teachers | Subjects, timetable, attendance, assignments, quizzes, examinations, notices, notes |
| 5 | A tutor that answers from the notes only | `ai-service/app/tutor.py`, `POST /api/ai/tutor` |
| 6 | Summaries of notes | `ai-service/app/summary.py`, `POST /api/ai/summarize` |
| 7 | Drafted questions that a teacher decides about | `ai-service/app/questions.py`, `pages/CourseMapQuestions.tsx` |
| 8 | Numbers about learning, explained by fixed rules | `routes/insights.routes.ts`, `POST /api/ai/insights` |
| 9 | Checked and traceable changes | Unique keys, enrolment checks, locks, corrections, audit log, exports |

## 2. Roles and scope

| Role | Own workspace | Data scope |
| --- | --- | --- |
| Student | Subjects, notes, practice, attendance, assignments, quizzes, results, tutor | Own subjects and own records |
| Teacher | Attendance, notes, marking, class questions, subject map, question drafts | Classes they teach |
| HOD | Class setup, attendance and results of the department, reports | Subjects and sections of the department, and own classes |
| Administrator | People, academic frame, end of a semester, audit log, reports | The whole college |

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
  P -->|question + allowed passages| L[Language model<br/>on this computer]
  L -->|answer with quotes| P
```

The model is optional. Without it the tutor quotes the notes. A hosted model can take its place, but never sees student work.

## 4. DFD level 1

```mermaid
flowchart TB
  U[Student / Teacher / HOD / Admin] -->|login| P1[1.0 Authentication<br/>and role authorisation]
  P1 --> D1[(D1 Users and roles)]
  U -->|requests| P2[2.0 User and academic<br/>management]
  P2 --> D2[(D2 Academic master data)]
  P2 --> P3[3.0 Subject, note and<br/>timetable management]
  P3 --> D3[(D3 Subjects and enrolments)]
  P3 --> P4[4.0 Attendance and<br/>assignment management]
  P4 --> D4[(D4 Attendance and assignments)]
  P3 --> P5[5.0 AI processing<br/>and RAG service]
  P5 --> D5[(D5 Resources and<br/>vector embeddings)]
  P5 <-->|question + passages / answer| L[Language model]
  P2 --> P6[6.0 Reports and<br/>academic insights]
  P3 --> P6
  P4 --> P6
  P6 --> D6[(D6 Reports and audit records)]
  P6 -->|reports, CSVs, audit view| U
  D1 -->|role and scope| P2
```

## 5. From the sign-in to a page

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
  Ai -- yes --> Rag[AI service:<br/>search in allowed notes]
  Rag --> Llm[Language model,<br/>answer checked against the notes]
  Llm --> Sources[Answer with quotes and sources]
  Sources --> Display
  Display --> End([End])
```

## 6. AI flow

The steps are in [ARCHITECTURE.md](ARCHITECTURE.md#the-way-of-an-answer). In short: the server decides which notes a person may read, the AI service finds
the closest passages among them, a model on this computer answers with an exact quote for each sentence, and code drops every
sentence whose quote is not in the notes.

## 7. Technology

| Layer | Used | Why |
| --- | --- | --- |
| Web app | React 18, TypeScript, Vite, Tailwind CSS 4 | Types find mistakes early, and one code base serves computer and phone |
| API | Node.js 24, Express 4, zod, JWT, bcrypt | The same language as the web app |
| Database | PostgreSQL 18 with pgvector | Records, word search and vectors in one place, with rules and locks close to the data |
| AI service | Python, FastAPI, llama.cpp with Qwen3.5 4B and bge-small-en-v1.5 | Runs on an ordinary graphics card or processor, without a key |
| Containers | Docker Compose | The same setup everywhere |
| Tests | `node:test` with Supertest, `unittest` | See [TESTING.md](TESTING.md) |

## 8. Modules

| Module | Server (`server/src`) | Web app (`client/src/pages`) |
| --- | --- | --- |
| Sign-in and rights | `auth.ts`, `routes/auth.routes.ts`, `middleware/auth.ts`, `services/access.ts` | `Login.tsx`, `FirstPassword.tsx` |
| People and academic frame | `routes/users.routes.ts`, `routes/catalog.routes.ts` | `admin/Users.tsx`, `admin/Academic.tsx` |
| Class setup and enrolment | `routes/setup.routes.ts`, `services/enrolment.ts` | `setup/ClassSetup.tsx`, `setup/SectionSetup.tsx` |
| End of a semester | `routes/semester.routes.ts` | `setup/SemesterEnd.tsx`, `PastClasses.tsx` |
| Subjects, notes, past papers | `routes/courses.routes.ts`, `routes/resources.routes.ts`, `services/files.ts`, `services/pdfText.ts` | `Courses.tsx`, `CourseDetail.tsx` |
| Subject map | `routes/courseMap.routes.ts`, `services/courseMap.ts` | `CourseMap.tsx`, `CourseMapEditor.tsx`, `CourseMapQuestions.tsx` |
| Attendance | `routes/attendance.routes.ts`, `routes/qrAttendance.routes.ts` | `Attendance.tsx`, `AttendanceRegister.tsx`, `QrAttendance.tsx` |
| Assignments | `routes/assignments.routes.ts`, `services/comments.ts` | `Assignments.tsx`, `AssignmentDetail.tsx`, `MarkWork.tsx` |
| Quizzes | `routes/quizzes.routes.ts`, `services/grading.ts` | `Quizzes.tsx`, `Quiz.tsx` |
| Examinations and results | `routes/results.routes.ts`, `routes/notices.routes.ts` | `Exams.tsx`, `ResultSheet.tsx`, `admin/Results.tsx` |
| Corrections | `routes/corrections.routes.ts` | `Corrections.tsx` |
| Practice, focus, class questions | `routes/practice.routes.ts`, `routes/focus.routes.ts`, `routes/polls.routes.ts` | `Practice.tsx`, `Focus.tsx`, `Pulse.tsx`, `PulseScreen.tsx` |
| Search | `routes/search.routes.ts` | `components/CommandPalette.tsx` |
| Tutor and AI help | `routes/ai.routes.ts`, `services/aiClient.ts`, `services/aiLimit.ts`, and `ai-service/app` | `Tutor.tsx` |
| Reports, settings, audit log | `routes/reports.routes.ts`, `routes/settings.routes.ts`, `services/audit.ts` | `Reports.tsx`, `Settings.tsx`, `admin/Audit.tsx` |
| Backups | `backup.ts` | none, from the command line |

## 9. Limits

See [Limits](../README.md#15-limits) in the README and [Not tested](TESTING.md#not-tested).
