# Database design

Schema source: `server/src/db/schema.sql`, applied to PostgreSQL 18 at every start. It only adds, so an existing
database keeps its data. This page explains the main tables. One more table, `ai_chunks`, belongs to the AI service.

The app says **subject** for a row of `courses` and **branch** for a row of `programmes`. The tables kept their first names.

## Academic master data

| Table | Key fields | Relationships |
| --- | --- | --- |
| `departments` | `code` (unique), `name` | parent of programmes and courses |
| `programmes` | `code` (unique), `department_id`, `duration_years` | belongs to a department |
| `batches` | `name` (unique), `programme_id`, `start_year`, `end_year` | cohort of a programme |
| `semesters` | `number`, `academic_year`, `is_active`; unique(number, year) | academic period |
| `sections` | `name`, `programme_id`, `batch_id`, `semester_id`; unique(name, programme, batch, semester) | class group |
| `courses` | `code` (unique), `title`, `credits`, `department_id`, `semester_number` | belongs to a department |

## People and enrolment

| Table | Key fields | Notes |
| --- | --- | --- |
| `users` | `email` (unique), `institutional_id` (unique), `password_hash`, `role`, `status`, `phone`, `address`, academic mapping | roles: student, teacher, hod, admin; a user may edit only `phone` and `address` |
| `faculty_courses` | `teacher_id`, `course_id`, `section_id`, `semester_id`; unique together | a teacher's assigned class |
| `enrollments` | `student_id`, `course_id`, `section_id`, `semester_id`; unique together | active/dropped/completed |

## Teaching and assessment

| Table | Key fields | Notes |
| --- | --- | --- |
| `timetable` | `section_id`, `course_id`, `teacher_id`, `day_of_week`, times, `room` | weekly slots |
| `class_sessions` | `course_id`, `section_id`, `teacher_id`, `session_date`, `start_time`, `status`; unique(course, section, date, time) | scheduled/completed/cancelled |
| `attendance` | `session_id`, `student_id`, `status`, `marked_by`; unique(session, student) | present/absent/late/excused; duplicates blocked |
| `resources` | `course_id`, `uploader_id`, file metadata, `text_content`, `audience`, `kind`, `exam_year`, `status`, `summary_json` | notes or past paper; the search index is on `material_words(title, text_content)` |
| `assignments` | `course_id`, `section_id`, `teacher_id`, `due_at`, `max_marks` | one per task |
| `submissions` | `assignment_id`, `student_id`, file, `status`, `marks`, `feedback`; unique(assignment, student) | submitted/late/reviewed |
| `announcements` | `author_id`, `title`, `body`, `audience`, `course_id`, `department_id`, `pinned` | role-scoped feed |
| `exams` | `course_id`, `section_id`, `exam_type`, `exam_date`, `start_time`, `duration_minutes`, `max_marks`, `room`, `results_published` | published schedule; marks hidden until results are published |
| `exam_results` | `exam_id`, `student_id`, `marks`, `graded_by`, `graded_at`; unique(exam, student) | teacher-entered examination marks |

## AI and audit

| Table | Key fields | Notes |
| --- | --- | --- |
| `ai_chunks` | `document_id`, `resource_id`, `course_id`, `title`, `chunk_index`, `text`, `embedding vector(384)` | owned by the AI service; never joined to academic records |
| `ai_interactions` | `user_id`, `course_id`, `mode`, `question`, `answer`, `sources_json`, `latency_ms`, `grounded` | limited telemetry, not used as model knowledge |
| `ai_quizzes` | `course_id`, `resource_id`, `created_by`, `questions_json`, `status`, `reviewed_by` | draft/approved/rejected |
| `audit_logs` | `actor_id`, `action`, `target_type`, `target_id`, `summary`, `created_at` | no passwords or unnecessary personal data |
| `notifications` | `user_id`, `type`, `title`, `body`, `link`, `course_id`, `dedupe_key`, `read_at` | one row per recipient; unique(user_id, dedupe_key) blocks duplicates |

## Rules enforced in code

- Attendance is accepted only for an enrolled student in the session's course and
  section, and only from the assigned teacher or an administrator.
- Re-saving attendance updates the existing row instead of inserting a duplicate.
- Marks cannot exceed the assignment maximum; a reviewed submission cannot be replaced
  by the student.
- Students read only their own attendance, submissions and course materials; faculty
  materials are hidden from them.
- Department and exam notices are visible only inside the matching scope.

## Indexes

Users by role, enrolments by student and course, faculty assignment by teacher,
sessions by course and date, attendance by student, resources by course, assignments by
course, submissions by assignment, announcements by date, exams by section and date,
AI interactions by user. `ai_chunks` has an HNSW index on `embedding` (cosine distance)
and btree indexes on `document_id` and `course_id`.

## Classes, semesters and the course map

- A class is one course in one section. `classes` lists what a section runs, `faculty_courses` who teaches it, `programme_courses`
  what a programme takes in each semester.
- A section belongs to one semester. `sections.closed_at` marks it finished; the triggers `closed_class` and `closed_section`
  then refuse every change with error `SL001`, which the API returns as 409. `reopened_until` allows corrections of marks and
  attendance only. A new table with a `section_id` needs the trigger, or a test fails.
- `enrollments.decided_by` is `rule` or `person`. Only `rule` rows are managed by `services/enrolment.ts`.
- `semester_moves` and `semester_move_students` record each change, which is what makes undo possible.
- `concepts`, `course_maps` (draft, approved, replaced) and `question_concepts` hold the course map. It belongs to the subject.

## Corrections, practice and class questions

- `correction_requests` holds what a student asked, the value at that time, the answer and the new value. Only one request per record
  can be open. `record_id` points at `attendance`, `exam_results`, `submissions` or `quiz_attempts`, depending on `kind`.
- `practice_questions` belong to a subject, `practice_cards` hold what one student has to repeat and when. Staff never see a student's cards.
- `live_polls` and `live_poll_answers` are the class questions. Staff see counts, not names.
- `users.must_change_password` is set for every password that somebody else chose.
