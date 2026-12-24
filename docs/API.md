# REST API reference

Base URL: `http://127.0.0.1:4000/api`. All routes except `/auth/login` and `/health`
need `Authorization: Bearer <token>`. Errors return `{ "error": "message" }` with a
4xx/5xx status.

## Authentication

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/login` | public | email + password → JWT and user |
| GET | `/auth/me` | any | current user with academic labels |
| POST | `/auth/change-password` | any | current + new password |

## Academic master data

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/catalog` | any | departments, programmes, batches, semesters, sections, courses |
| POST | `/departments`, `/programmes`, `/batches`, `/semesters`, `/sections`, `/courses` | admin | create configuration |
| PUT | `/departments/:id`, `/courses/:id` | admin | update |
| DELETE | `/departments/:id` | admin | delete when unused |
| POST | `/semesters/:id/activate` | admin | set the active semester |
| GET | `/timetable` | any | scoped weekly slots |
| POST | `/timetable` | teacher, hod, admin | add a slot (clash check) |
| DELETE | `/timetable/:id` | hod, admin | remove a slot |

## Users and enrolment

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/users` | admin, hod, teacher | filtered directory (HOD limited to department) |
| POST | `/users` | admin | create an account |
| PATCH | `/users/:id` | admin | name, status, role, mapping |
| POST | `/users/:id/reset-password` | admin | set a new password |
| GET | `/users/directory/students`, `/users/directory/teachers` | staff | lookup lists |
| GET | `/enrollments?course_id=&section_id=` | staff owning the course | class list |
| POST | `/enrollments` | teacher (own section), admin | add a student |
| DELETE | `/enrollments/:id` | teacher, admin | remove |

## Courses and teaching

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/courses` | any | scoped course cards (students get attendance %) |
| GET | `/courses/:id` | any with access | course detail and teachers |
| GET | `/courses/:id/roster` | teacher of course, admin | students with attendance % |
| GET | `/courses/:id/summary` | any with access | sessions, assignments, resources |
| GET | `/sessions?course_id=` | any with access | class sessions |
| POST | `/sessions` | teacher, admin | create a session |
| GET | `/sessions/:id/roster` | session teacher, admin | roster with current marks |
| PUT | `/sessions/:id` | session teacher, admin | save attendance / topic / status |
| GET | `/attendance/me` | student | own summary and history |
| GET | `/attendance/class-history?course_id=` | teacher, hod, admin | per-session counts |

## Materials, assignments, notices

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/resources?course_id=` | any with access | visible materials |
| POST | `/resources` | teacher, hod, admin | multipart upload, text extraction, indexing |
| GET | `/resources/:id` | any with access | metadata plus extracted text |
| GET | `/resources/:id/download` | any with access | authorized download |
| POST | `/resources/:id/reindex` | staff owning course | rebuild the AI index |
| DELETE | `/resources/:id` | staff owning course | delete file and index |
| GET | `/assignments` | any | scoped assignment list |
| POST | `/assignments` | teacher, admin | publish a task |
| GET | `/assignments/:id` | any with access | task; teacher also gets submissions |
| POST | `/assignments/:id/submit` | student | multipart submission, late detection |
| GET | `/assignments/submissions/:id/file` | owner or course teacher | submission download |
| POST | `/assignments/submissions/:id/grade` | course teacher, admin | marks and feedback (max enforced) |
| GET | `/announcements` | any | role-scoped notice feed |
| POST | `/announcements` | teacher, hod, admin | publish a notice |
| DELETE | `/announcements/:id` | author, admin | remove |
| GET | `/exams` | any | scoped exam schedule |
| POST | `/exams` | teacher, hod, admin | publish a schedule |
| DELETE | `/exams/:id` | staff with course access | remove |

## AI (Express gateway)

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/ai/status` | any | AI service availability |
| POST | `/ai/tutor` | any with course access | grounded answer with sources |
| GET | `/ai/tutor/history` | any | own last 20 questions |
| POST | `/ai/summarize` | any with resource access | summary of one material |
| POST | `/ai/quiz` | teacher, hod, admin | generate a draft quiz |
| GET | `/ai/quizzes?course_id=` | staff | drafts in scope |
| POST | `/ai/quizzes/:id/review` | course teacher, admin | approve or reject |
| POST | `/ai/insights` | course teacher, hod, admin | descriptive course insights |

## Student results, insights and profile

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/results/me?semester_id=` | student | own published result sheet, one semester at a time |
| GET | `/insights/me` | student | attendance, assignment, assessment summary and rule-based advice |
| GET | `/exams/:id/results` | teacher, hod, admin | roster with current marks for one examination |
| PUT | `/exams/:id/results` | teacher, admin | save marks (`records`, optional `publish`) |
| PATCH | `/users/me` | any | own `phone` and `address` only |
| GET | `/dashboard` | student | includes `today_classes` for the current date and `day_of_week` |

Exam marks are never returned to a student until `results_published` is true on that
 examination. No grading scheme exists in the database, so the result sheet returns
`grading_configured: false` and shows recorded marks with a percentage only.

## Notifications

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/notifications?limit=` | any | own notifications and unread count |
| GET | `/notifications/summary` | any | unread count for the header badge |
| POST | `/notifications/:id/read` | any | mark one own notification read |
| POST | `/notifications/read-all` | any | mark all own notifications read |

## Dashboards and reports

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| GET | `/dashboard` | any | role-specific summary |
| GET | `/reports/attendancereport?course_id=` | course teacher, admin | attendance CSV |
| GET | `/reports/course-report?course_id=` | course teacher, admin | assignment progress CSV |
| GET | `/reports/department-report?department_id=` | hod, admin | department CSV |
| GET | `/reports/my-history` | student, admin | student course history |
| GET | `/reports/overview` | hod, admin | attendance by course |
| GET | `/reports/audit-log?limit=` | admin | audit events |

## AI service (internal)

Not exposed to the browser. Requires the `x-ai-key` header.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | status, providers, chunk count |
| POST | `/ingest` | chunk, embed and store a document |
| POST | `/documents/delete` | remove a document's chunks |
| POST | `/tutor/ask` | retrieve allowed chunks and answer |
| POST | `/summarize` | summary of text or an indexed document |
| POST | `/questions/draft` | draft and check multiple-choice questions about one topic or material |
| POST | `/feedback/suggest` | comments on student work, local model only |
| POST | `/insights` | learning-insight text from statistics |
