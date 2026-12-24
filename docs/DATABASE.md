# Database

PostgreSQL 18 with pgvector. `server/src/db/schema.sql` is the whole schema. The server applies it at every start. It only adds, so an existing database
keeps its data. One more table, `ai_chunks`, is made by the AI service.

The app says **subject** for a row of `courses` and **branch** for a row of `programmes`. The tables kept their first names.

## Overview

```mermaid
erDiagram
  departments ||--o{ programmes : has
  departments ||--o{ courses : offers
  programmes ||--o{ batches : admits
  programmes ||--o{ programme_courses : plans
  batches ||--o{ sections : "is divided into"
  semesters ||--o{ sections : "runs in"
  sections ||--o{ classes : runs
  courses ||--o{ classes : "is taught as"
  classes ||--o{ faculty_courses : "taught by"
  classes ||--o{ enrollments : "taken by"
  users ||--o{ enrollments : student
  users ||--o{ faculty_courses : teacher
  classes ||--o{ class_sessions : holds
  class_sessions ||--o{ attendance : records
  classes ||--o{ assignments : gives
  classes ||--o{ quizzes : gives
  classes ||--o{ exams : holds
  courses ||--o{ resources : "has notes"
  courses ||--o{ concepts : "is mapped by"
```

A **class** is one subject in one section. Most tables carry its two keys, `course_id` and `section_id`.

## Academic frame

| Table | Holds | Rules |
| --- | --- | --- |
| `departments` | Code and name | Code is unique |
| `programmes` | Branches with department and years | Code is unique |
| `batches` | Students of a branch who started together | |
| `semesters` | Number and academic year | Unique together |
| `sections` | Class group of a batch in one semester, `closed_at`, `reopened_until`, `reopen_reason` | Name is unique in its branch, batch and semester |
| `courses` | Subjects with code, credits, department and semester | Code is unique |
| `programme_courses` | Branch plan: what a branch takes in each semester, compulsory or elective | |
| `classes` | What a section runs, compulsory or elective | |
| `settings` | Name of the institution and defaults | |

## People

| Table | Holds | Rules |
| --- | --- | --- |
| `users` | Everybody, with role, status, place in the frame, contact, photo, `token_version`, `must_change_password` | Email and college number are unique. People change only their phone, address, emergency contact and photo |
| `faculty_courses` | Who teaches a class | |
| `enrollments` | Who takes a class: active, dropped or completed | `decided_by` is `rule` or `person`. The automatic enrolment manages only `rule` rows |

`token_version` goes up with a new password, which ends every login made before. `must_change_password` is set when somebody else chose the password.

## Teaching

| Table | Holds | Rules |
| --- | --- | --- |
| `timetable` | Weekly slots of a class | No teacher, room or section twice at the same time |
| `class_sessions` | One held class with its date | Unique for class, date and time |
| `attendance` | Present, absent, late or excused | One for each student and session |
| `attendance_sessions`, `attendance_tokens` | An open QR check-in and its changing codes | Only fingerprints of the codes are stored |
| `resources` | Notes and past papers with their text, state for the tutor and kept summary | Search index on title and text |
| `announcements` | Notices for everybody, a department, a subject or a section | |
| `live_polls`, `live_poll_answers` | Class questions | One open for each class. Staff see counts, not names |

## Work and marks

| Table | Holds | Rules |
| --- | --- | --- |
| `assignments`, `submissions` | Tasks and hand-ins | One hand-in for each student. Marks not above the maximum. A marked one cannot be replaced |
| `quizzes`, `quiz_questions` | Quizzes with their times, attempts and rules | |
| `quiz_attempts`, `quiz_answers` | What a student answered, saved while they write | |
| `exams`, `exam_results` | Examinations and marks | Hidden until the results are published |
| `correction_requests` | What a student says is wrong, the answer, the value before and after | One open for each record. `kind` says which table `record_id` belongs to |

`ai_helped` on hand-ins and answers says that the teacher used a suggested comment. The student is told.

## Learning

| Table | Holds | Rules |
| --- | --- | --- |
| `concepts` | Concepts of a subject. A concept keeps its number for good | |
| `course_maps` | Versions of the subject map: draft, approved, replaced | One draft and one published for each subject |
| `question_concepts` | Which question is about which concept | |
| `practice_questions`, `practice_cards`, `practice_reviews` | Practice, and what one student repeats when | Staff never see the cards of a student |
| `focus_sessions` | Focus time of a student | One running for each student |

## AI and records

| Table | Holds |
| --- | --- |
| `ai_chunks` | Passages of the notes: `document_id`, `resource_id`, `course_id`, `title`, `chunk_index`, `text`, `embedding vector(384)`, `model` |
| `ai_interactions` | Questions and answers with their sources and time. Never used to teach a model |
| `ai_quizzes` | Drafted questions until a teacher has decided |
| `audit_logs` | Who did what. No passwords |
| `notifications` | One row for each person, never twice for the same thing |

Every vector has 384 numbers. `model` says who made it, and only vectors of the present model are compared. The index is HNSW with cosine distance.

## Finished semesters

`semester_moves` and `semester_move_students` record every move, which makes undo possible. `sections.closed_at` marks a finished section. The triggers
`closed_class` and `closed_section` then refuse every change with the error `SL001`, which the API returns as 409. While `reopened_until` lies in the
future, attendance and marks can be corrected, nothing else.

**A new table with a `section_id` needs the trigger `closed_class`.** A test fails when it is missing.

## Indexes

Besides the unique keys there are indexes for the questions the app asks all the time: people by role, section and batch; enrolments by student and by
class; sessions by class and by timetable slot; attendance by student; answers by question; hand-ins by task; newest audit records and
notices; and the word index of the notes. The last group in `schema.sql`, "For a whole college", came from the load test.

## Conventions

- Times are `TIMESTAMPTZ`. Plain dates and clock times are `TEXT`, so that no time zone moves them.
- Code writes `?` for a parameter. `db.ts` turns it into `$1`.
- `npm run db:seed` **deletes everything** and loads the demo data.
- Change the schema only by adding to `schema.sql`, with `IF NOT EXISTS`, so that it can run at every start.
