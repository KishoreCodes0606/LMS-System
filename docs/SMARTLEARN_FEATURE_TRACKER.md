# SmartLearn feature tracker

Living document for the phased build. Status values:

- **Working** — UI, API, database and permissions verified.
- **Needs improvement** — works, but does not meet the full requirement.
- **Partial** — some layers are missing.
- **UI only** — screen exists without a real backend.
- **API only** — backend exists without a screen.
- **Missing** — not built.
- **Blocked** — needs a configuration or a service.

Last audit: 13 December 2026, against the local checkout of
`KishoreCodes0606/LMS-System` (branch `main`, commit `550b8ee`).

---

## 1. Architecture as found (Phase 0)

| Layer | Technology | Location |
| --- | --- | --- |
| Web client | React 18, TypeScript, Vite 6, Tailwind CSS 4 | `client/` |
| Core API | Node.js, Express 4, TypeScript, JWT, bcrypt, zod | `server/` |
| Database | PostgreSQL 18 + pgvector, plain SQL schema, no migration tool | `server/src/db/schema.sql` |
| AI service | Python 3.12, FastAPI, pgvector retrieval, offline fallback | `ai-service/` |
| Files | Local disk `server/uploads/`, random stored names, authorized download | `server/src/services/files.ts` |

Facts that shape the plan:

1. The schema has no migration system. `applySchema()` runs `CREATE TABLE IF NOT EXISTS`
   and the seed drops the schema. Any new table must be additive and idempotent.
2. There is no `course_offerings` table. A class is `(course, section, semester)`;
   `faculty_courses` and `enrollments` carry the allocation.
3. There are no quizzes as a student-facing assessment type. `ai_quizzes` is a draft
   question bank only; students cannot attempt anything.
4. There is no exam marks table. `exams` is a schedule only. Student results are
   assignment marks and attendance.
5. There was no notification system at all (fixed in Phase 1 below).
6. Permissions are enforced per route with `authenticate`, `requireRole` and the scope
   helpers in `services/access.ts`. There is no central permission table.
7. `docs/TESTING.md` reports 20 API tests and 5 AI tests passing on a teammate's
   machine; this checkout reproduces 20/20 before Phase 1 work.

---

## 2. Shared foundation

| Feature | Status | Detail | Remaining work |
| --- | --- | --- | --- |
| Login, logout, JWT session | Working | bcrypt cost 10, 12-hour token, `/auth/me`, friendly error text | Refresh tokens, lockout after repeated failures |
| Role-based access control | Working | `requireRole` plus record-level scope checks on every route | Central permission table instead of scattered role checks |
| Active/inactive accounts | Working | `users.status`; inactive users are refused at login and on every request | Admin UI toggle exists in Users page |
| Password change | Working | `POST /auth/change-password` with current password check | Reset-by-email needs a mail service (missing) |
| Academic master data | Working | Departments, programmes, batches, semesters, sections, courses; admin CRUD; active semester | No course offering entity; no bulk CSV import |
| Faculty allocation / enrolment | Working | `faculty_courses`, `enrollments`, roster API, duplicate rows blocked by unique keys | No self-service enrolment |
| Audit log | Working | `audit_logs`, written on login, marks, attendance, publish, delete, export | No filters by actor or date; no retention policy |
| In-app notifications | Working (added 13 Dec 2026) | See section 3 | Email channel, deadline reminders, per-type preferences |
| Input validation | Working | zod schemas, `parse()`, 400 with field details | Some query parameters are parsed loosely with `Number()` |
| Error handling | Working | `HttpError`, global handler, non-JSON proxy failures | No request id in logs |
| File upload safety | Working | Type allow-list, 10 MB limit, random stored name, authorized download | No virus scan; no `.docx`/`.pptx` extraction |
| Database transactions | Partial | Used for attendance save only | Wrap grade + notification, enrolment + notification |
| Institutional branding | Working | Official BCET crest in `client/public/assets/bcet-logo.png`, rendered by `components/BCETLogo.tsx`; used in the sidebar, sign-in page, result sheet and printable report header. Favicons generated from the same artwork | A future logo change must replace the PNG and the three icon files together |

---

## 3. Notifications (Phase 1, delivered)

Table `notifications` (one row per recipient, `dedupe_key` unique per user).

| Kind | Trigger | Recipients |
| --- | --- | --- |
| `assignment_new` | Teacher publishes an assignment | Enrolled students of that course + section |
| `assignment_graded` | Teacher saves marks | The student who submitted |
| `announcement` | Notice published | Audience: all / students / faculty / department / course |
| `exam_scheduled` | Exam published | Enrolled students and teachers of the course |
| `resource_new` | Material uploaded for students | Enrolled students of the course (or section) |

API: `GET /api/notifications`, `GET /api/notifications/summary`,
`POST /api/notifications/:id/read`, `POST /api/notifications/read-all`.
A user reads only their own rows. Repeated events do not duplicate.

UI: header bell with unread count (polls every 60 s), `/notifications` page with an
unread filter and mark-read actions, sidebar entry for all four roles.

Still missing: deadline-approaching reminders (needs a scheduler), email delivery,
notification preferences in the profile, and a "low attendance" notice.

---

## 4. Student dashboard

| Requirement | Status | Detail / gap |
| --- | --- | --- |
| Overview statistics | Working | Courses, attendance %, pending assignments, material count, exams |
| Today's classes on the dashboard | Completed | Real timetable rows for today, teacher, room, section, class state (cancelled / completed / ongoing / upcoming), next-class highlight, attendance status, Sunday empty state |
| Course list and detail | Working | Teacher names, sections, attendance per course |
| Course resources | Working | List, download, text extraction, AI index status |
| Resource search / filter / completion tracking | Missing | No search box, no per-student completion state |
| Weekly timetable | Working | Scoped slots, clash check on create |
| Daily timetable and calendar view | Missing | Only the weekly grid |
| Attendance summary and history | Working | Course-wise counts, last 50 marks, percentages |
| QR self check-in | Missing | Attendance is teacher-marked only |
| Monthly attendance report and low-attendance warning | Missing | Percentage is shown; no warning workflow |
| Attendance correction request | Missing | No request model |
| Assignment list, detail, submit, resubmit | Working | File or note, late detection, reviewed work locked |
| Submission history and status | Working | Status and marks shown in the list |
| Deadline reminders | Missing | No scheduler; a notification exists on publish only |
| Quiz attempt workflow | Missing | Students have no quiz list, no timer, no attempt record, no result |
| Result sheet | Completed | Semester selector, student header, assignment marks, published exam marks, totals, percentage, print/PDF. Letter grades stay blocked: no grading scheme is configured |
| Academic history | Working | Course, credits and reviewed assignment average by semester |
| AI tutor (RAG) | Working | Course scope, retrieved passages, citations, "material does not cover this" fallback |
| Tutor conversation history | Working | Last 20 questions per user |
| AI study notes / practice questions for students | Missing | Summaries and quiz drafts are staff-only |
| Personal learning insights | Completed | Attendance (overall, course, six-month trend), assignment completion, assessment performance, upcoming work, recent activity, rule-based advice |
| Staff learning insights | Working | AI service text for a course, advisory |
| Profile view and edit | Completed | Phone and address are editable with validation and persistence; name, email, ID and academic mapping stay read-only. Profile photo is not in the data model |
| Notification preferences | Missing | — |

---

## 5. Teacher dashboard

| Requirement | Status | Detail / gap |
| --- | --- | --- |
| Overview | Working | Courses, classes, marking queue, today's classes, draft quizzes |
| Course and section list | Working | Assigned only, enforced on the server |
| Roster with attendance % | Working | Per-course roster |
| Resource upload and indexing | Working | PDF/TXT/MD/CSV, text extraction, AI indexing, reindex, delete |
| External links as resources | Missing | File or note text only |
| Organise by unit | Missing | No unit/chapter field |
| Attendance session and register | Working | Create session, mark, correct, duplicate blocked, audited |
| QR code session and live check-in | Missing | The major attendance gap |
| Attendance report and export | Working | CSV per course |
| Assignment create and publish | Working | Course, section, deadline, max marks |
| Submission review and grading | Working | Marks limit enforced, feedback, late indicator |
| Save draft vs publish evaluation | Missing | One save action only |
| Question bank and quiz builder | Missing | Only AI drafts exist |
| AI quiz generation with review | Working | Draft → approve/reject, never auto-published |
| AI announcement draft generator | Missing | Notices are written by hand |
| Student performance monitoring | Partial | Roster percentages and AI insight text; no decline detection |
| Class history and reports | Working | Session list with counts, CSV export |

---

## 6. HOD dashboard

| Requirement | Status | Detail / gap |
| --- | --- | --- |
| Department overview | Working | Students, faculty, courses, programmes, attendance rate |
| Course overview table | Working | Enrolment count and faculty names |
| Faculty monitoring | Missing | No per-faculty workload or evaluation-progress view |
| Student monitoring with filters | Missing | No department student list; `GET /users` supports filters but HOD UI does not use them |
| Department analytics | Partial | Attendance by course, department CSV |
| Performance comparison and trends | Missing | No charts or semester comparison |
| Intervention workflow | Missing | No advisory record or follow-up tracking |

---

## 7. Administrator dashboard

| Requirement | Status | Detail / gap |
| --- | --- | --- |
| Overview with totals | Working | Users, students, faculty, courses, resources, AI questions |
| User CRUD, role, department, status | Working | Create, edit, reset password; student/faculty mapping |
| Bulk CSV import | Missing | — |
| Academic master data CRUD | Working | Departments, programmes, batches, semesters, sections, courses |
| Course offerings | Missing | Modelled as course + section |
| Timetable admin | Partial | Create/delete slots; no exam timetable editor beyond the exam schedule |
| Announcement management | Working | Create, target, delete, pinned |
| Reports and exports | Partial | Attendance, course progress, department CSV; no PDF |
| Audit log UI | Working | Recent events with actor |
| System settings | Missing | No configuration screen (upload limit, AI status, retention) |

---

## 8. AI service and responsible AI

| Requirement | Status | Detail / gap |
| --- | --- | --- |
| Ingestion, chunking, embeddings, retrieval | Working | 900/150 chunks, 384-dim vectors, HNSW index, scope by permitted document ids |
| Grounded answer with citations | Working | Source list with score; refuses when context is thin |
| Summarisation | Working | Short and detailed; staff-facing route only |
| Practice question generation | Working | Draft MCQs, teacher approval required |
| Learning analytics generation | Working | Descriptive text from real counts |
| Predictive model and metrics | Missing, and should stay out | No labelled data; a model would not be validated |
| AI labels, feedback, limits, timeouts | Partial | Advisory footer, timeouts in the client; no user feedback control, no per-user rate limit |
| Conversation history | Working | Stored per user, last 20 shown |

---

## 9. Roadmap (next phases)

Ordered by value and dependency. Each entry is one reviewable change.

1. ~~**Phase 2 — Student completeness.**~~ Done on 13 December 2026 (today's classes,
   result sheet with exam marks, personal insights, profile editing). Not included:
   quiz attempts, monthly attendance calendar, attendance correction requests.
2. **Phase 3 — QR attendance.** `attendance_tokens` table (session id, hashed token,
   expiry, single use), teacher QR panel, student check-in endpoint with enrolment and
   duplicate checks, live present list, audit row per manual correction.
3. **Phase 4 — Quizzes.** `quizzes` + `quiz_questions` + `quiz_attempts` tables, teacher
   builder that imports an approved AI draft, student timed attempt with server-side
   deadline, objective auto-marking, result visibility flag.
4. **Phase 5 — Exam marks.** `exam_results` table with teacher entry, max-mark
   validation, student result sheet, department result summary.
5. **Phase 6 — HOD supervision.** Department student list with filters, faculty workload
   table, intervention notes with status.
6. **Phase 7 — Admin completion.** CSV user import, system settings, report filters.
7. **Phase 8 — QA.** End-to-end run of every workflow across the four roles.

Items deliberately out of scope: predictive ML model, email/SSO/ERP integration,
biometric attendance, fees, LTI/Edu-API connectors (design note only).

---

## 9a. Phase 2 completion report (13 December 2026)

1. **Already present:** weekly timetable, attendance summary and history, assignment
   list and marks, courses and materials, exams schedule, AI tutor, profile view and
   password change.
2. **Newly implemented:** today's classes card, result sheet, personal insights page,
   editable contact details, exam marks entry for teachers, exam maximum and
   publication flag, student-scoped result and insight APIs.
3. **Improved:** the Exams page shows published state and a marks dialog; the profile
   page separates institution-managed fields from editable contact fields; the
   dashboard now uses the local date instead of UTC for "today".
4. **Frontend files:** `pages/Dashboard.tsx`, `pages/ResultSheet.tsx` (new),
   `pages/Insights.tsx` (new), `pages/Profile.tsx`, `pages/Exams.tsx`, `App.tsx`,
   `components/Layout.tsx`, `lib/auth.tsx`, `index.css` (print styles).
5. **Backend files:** `db/schema.sql`, `app.ts`, `routes/results.routes.ts` (new),
   `routes/insights.routes.ts` (new), `routes/dashboard.routes.ts`,
   `routes/notices.routes.ts`, `routes/users.routes.ts`, `routes/auth.routes.ts`,
   `seed.ts`, `__tests__/api.test.ts`.
6. **Database:** additive only. New table `exam_results`; new columns
   `users.address`, `exams.max_marks`, `exams.results_published`. No existing column
   changed or dropped, so earlier records survive.
7. **APIs:** `GET /results/me`, `GET /insights/me`, `GET|PUT /exams/:id/results`,
   `PATCH /users/me`; `/dashboard` and `POST /exams` gained fields.
8. **Tests:** `npm test` — 34 pass, 1 skipped (the today's-classes case skips itself on
   a Sunday, which the run date was), 0 fail. `npm run build` passes.
9. **Results:** recorded in the Phase 2 message.
10. **Known limitations:** no grading scheme, so no letter grade or pass/fail; the
    result sheet prints through the browser print dialog, not a server PDF library;
    quiz marks have no source table; unpublished marks are hidden but there is no
    per-student publish override; `today_classes` matches a session only when its
    start time equals the timetable start time.
11. **Remaining:** quiz attempts, QR attendance, monthly attendance calendar, HOD
    supervision tools, admin CSV import and settings.

## 10. Phase 1 completion report (13 December 2026)

1. **Already present:** auth, RBAC, academic master data, audit log, assignments,
   attendance register, resources with RAG indexing, exams schedule, CSV reports, AI
   tutor, AI quiz drafts with review, user management.
2. **Improved:** assignment grading now returns the student a notification; resource
   upload notifies the class; announcements and exam schedules notify their audience.
3. **New:** `notifications` table, `services/notify.ts`, `routes/notifications.routes.ts`,
   `client/src/pages/Notifications.tsx`, header bell.
4. **Frontend files:** `App.tsx`, `components/Layout.tsx`, `pages/Notifications.tsx`.
5. **Backend files:** `db/schema.sql`, `app.ts`, `services/notify.ts`,
   `routes/notifications.routes.ts`, `routes/assignments.routes.ts`,
   `routes/notices.routes.ts`, `routes/resources.routes.ts`.
6. **Database change:** additive table `notifications` plus two indexes. No existing
   table was altered, so seeded records are preserved.
7. **APIs:** four notification endpoints (list, summary, read one, read all).
8. **Tests:** four new API cases in `server/src/__tests__/api.test.ts`. Full suite run
   from the project root.
9. **Results:** recorded in the final phase message; `npm run build` and `npm test`
   are the gate for this phase.
10. **Known limitations:** no email channel, no scheduled reminders, notifications are
    written after the academic write (not in the same transaction), and an
    announcement to "all" writes one row per active user.
11. **Remaining:** sections 3 to 9 above.

## 11. Phase 3: centralized admin control (13 December 2026)

This phase extends the existing admin dashboard. It does not add a second app, and it
reuses the current tables, roles and API style.

1. **Modules already available:** user management (create, edit, activate, reset
   password), academic master data (create only), audit log (unfiltered), exam
   schedule with marks entry and publishing, announcements, CSV reports, AI quiz
   drafts.
2. **New modules:** institution settings page, admin/HOD result viewer, academic
   structure edit and guarded delete, examination edit with draft/published state and
   clash checks, timetable add/edit/delete with clash checks, announcement editing,
   filtered audit log.
3. **Features improved:**
   - Examination create and edit reject a room or section double-booking (409).
   - A routine entry can be saved as a draft. Students never receive a draft; the
     teacher or administrator publishes it later and enrolled students plus course
     teachers get a notification.
   - Examination instructions are stored and shown to students.
   - Timetable create and edit check section, teacher and room conflicts, and reject
     an end time before the start time.
   - Academic records that are in use cannot be deleted; the API returns 409 with the
     reason.
   - The result sheet builder is shared by `GET /results/me` and
     `GET /results/student/:id`, so both show the same published marks.
   - The sidebar institution name is read from the settings table.
4. **Database migrations (additive, applied by `schema.sql` on boot):**
   `ALTER TABLE exams ADD COLUMN is_published BOOLEAN NOT NULL DEFAULT TRUE`,
   `ALTER TABLE exams ADD COLUMN instructions TEXT`, and table
   `settings (key TEXT PRIMARY KEY, value TEXT, updated_by, updated_at)`.
   Existing rows stay visible because `is_published` defaults to TRUE.
5. **New or changed APIs:**
   - `GET /api/settings` (any signed-in user), `PUT /api/settings` (admin).
   - `PUT /api/exams/:id` (course teacher, HOD, admin), with clash validation and an
     audit row that records the previous date, time, room and publication state.
   - `POST /api/exams` accepts `instructions` and `is_published`.
   - `PUT /api/announcements/:id` (author or admin).
   - `PUT|DELETE /api/programmes/:id`, `/batches/:id`, `/semesters/:id`,
     `/sections/:id`; `DELETE /api/courses/:id` with an in-use guard.
   - `PUT /api/timetable/:id`; timetable create and edit share one clash checker.
   - `GET /api/results/student/:id` (admin; HOD limited to their own department).
   - `GET /api/reports/audit-log` accepts `action`, `target_type` and `q`.
6. **Files changed:**
   - Server: `db/schema.sql`, `app.ts`, `services/settings.ts` (new),
     `routes/settings.routes.ts` (new), `routes/notices.routes.ts`,
     `routes/catalog.routes.ts`, `routes/results.routes.ts`, `routes/reports.routes.ts`,
     `__tests__/api.test.ts`.
   - Client: `App.tsx`, `components/Layout.tsx`, `pages/Settings.tsx` (new),
     `pages/admin/Results.tsx` (new), `pages/admin/Academic.tsx`,
     `pages/admin/Audit.tsx`, `pages/Exams.tsx`, `pages/Timetable.tsx`,
     `pages/Announcements.tsx`.
7. **Permission rules (enforced in the API, not only hidden in the UI):**
   - Academic structure write: admin only.
   - Examination edit: the course teacher, the HOD, or an admin, checked with the
     existing `canManageCourse` rule.
   - Announcement edit: the author or an admin.
   - Timetable edit: a teacher may change only a slot they teach; admin and HOD can
     change any slot.
   - Result sheet by student id: admin anywhere, HOD only inside their department.
   - Settings write: admin only.
   - Audit filters: admin only.
8. **Cross-dashboard results:** student exam list hides unpublished rows; publishing a
   draft notifies the class; edited timetable slots appear on the student and teacher
   timetable pages on the next fetch; result sheets read the same published
   `exam_results` rows as the marks dialog; the settings short name shows in the
   sidebar for every role.
9. **Testing:** `npm test` — 42 tests, 41 pass, 1 skipped (today's-classes skips on a
   Sunday), 0 fail. New cases cover settings permissions, draft exam visibility and
   publication, exam clash 409, timetable clash 409, academic delete guard 409,
   admin/HOD result access, and announcement editing. `npm run build` passes.
   The live API on port 4100 returned settings and the new exam columns.
10. **Not checked:** the new and changed pages were not opened in a browser this round,
    so layout at 1280 px and 390 px is not verified.
11. **Remaining gaps:** no granular permission table (roles only), no CSV import,
    no attendance correction workflow or oversight page, no assignment/resource
    oversight pages, no result correction workflow after publication (marks can be
    edited by the course teacher but there is no reason field), no pagination on the
    audit log beyond the 200-row limit, no exam archive state, no scheduled
    announcements, no logo upload.

## 12. Phase 4: quiz and QR attendance (13 December 2026)

Full system audit: `docs/SMARTLEARN_SYSTEM_AUDIT.md` (new).

1. **Audit result:** authentication, student, teacher, HOD and admin modules were
   reviewed against the route and page source and the API tests. Nine bugs were
   found and fixed; they are listed in the audit file.
2. **Quiz module (new):**
   - Teacher creates a quiz for one of their course sections: title, description,
     instructions, window, duration, attempts, shuffle, result visibility and
     passing marks.
   - Question types: MCQ, multiple select, true/false, short answer, with marks
     and negative marks. Total marks recalculate from the questions.
   - Draft until published. Publishing notifies enrolled students.
   - Student sees only published quizzes for their active enrolment, starts an
     attempt with a server-set expiry, answers one question at a time, gets a
     palette, auto-save and a server-based countdown.
   - Objective questions are graded on the server; short answers wait for the
     teacher. Duplicate submit returns the stored result.
   - Results hide the score and the correct answers until the teacher releases
     them, or at once for an "immediate" quiz.
   - Teacher sees participants, average, highest, lowest, who did not attempt,
     and can evaluate short answers with feedback.
3. **QR attendance (new):**
   - The teacher opens a session on an existing class session for 1 to 120
     minutes.
   - The code is 24 random bytes, stored only as a SHA-256 hash, and lives for 90
     seconds. Each refresh revokes the previous code.
   - The student scans or types the code. The API checks the token, its expiry,
     the session window, enrolment, and the duplicate rule before writing one
     `attendance` row with `verification_method = 'qr'`.
   - Teacher view: live checked-in and pending lists, code image, refresh, close.
   - HOD and admin see a read-only session list.
   - The camera uses `BarcodeDetector` where available; the typed-code fallback
     uses the same server check.
4. **Migrations (additive, in `schema.sql`, applied on boot):** `quizzes`,
   `quiz_questions`, `quiz_attempts`, `quiz_answers`, `attendance_sessions`,
   `attendance_tokens`, the column `attendance.verification_method`, and five
   indexes. No existing table is dropped or rewritten.
5. **New APIs:**
   - `GET|POST /api/quizzes`, `GET|PUT|DELETE /api/quizzes/:id`,
     `POST /api/quizzes/:id/questions`, `PUT|DELETE /api/quiz-questions/:id`.
   - `POST /api/quizzes/:id/attempts`, `GET|PUT /api/quiz-attempts/:id`,
     `POST /api/quiz-attempts/:id/submit`, `GET /api/quiz-attempts/:id/detail`,
     `POST /api/quiz-attempts/:id/evaluate`.
   - `GET /api/quizzes/:id/attempts`, `GET /api/quizzes/:id/analytics`.
   - `POST /api/attendance-sessions`, `GET /api/attendance-sessions`,
     `GET /api/attendance-sessions/:id`, `POST /api/attendance-sessions/:id/token`,
     `POST /api/attendance-sessions/:id/close`, `POST /api/attendance/check-in`.
6. **Files changed:**
   - Server: `db/schema.sql`, `app.ts`, `routes/quizzes.routes.ts` (new),
     `routes/qrAttendance.routes.ts` (new), `__tests__/api.test.ts`.
   - Client: `pages/Quiz.tsx` (new), `pages/QrAttendance.tsx` (new), `App.tsx`,
     `components/Layout.tsx`, `package.json` (adds `qrcode` and its types).
7. **Permission rules:** quiz create, edit and release are teacher/admin, and a
   teacher must own the course. Attempts are student-only and owned by the
   student id in the token. QR open, rotate and close are teacher/admin for the
   assigned class. Monitoring is staff only. Check-in always uses the session
   user, never a posted student id.
8. **Testing:** `npm test` — 53 tests, 52 pass, 1 skipped (Sunday), 0 fail. New
   cases cover quiz publish guard, student list, hidden answers, attempt, grading,
   duplicate submit, attempt limit, cross-user block, result release, QR token
   rotation, invalid token, duplicate check-in, monitoring and close.
   `npm run build` passes. The live API on port 4100 answered the new list routes.
9. **Not checked:** no browser pass over `/quiz` or `/qr-attendance`; camera scan
   is not exercised. Short-answer evaluation and multiple-select grading have API
   tests for structure but no dedicated scoring test for multiple select.
10. **Pending:** CSV import, permission table, attendance correction requests,
    quiz analytics charts, assignment and resource moderation screens.

## 13. Phase 5: student workspace completion (13 December 2026)

Audit: `docs/STUDENT_DASHBOARD_AUDIT.md` (new).
Tracker: `docs/STUDENT_DASHBOARD_FEATURE_TRACKER.md` (new).

1. **Audited:** every student page and its API was read and checked against the
   tests. No broken student endpoint was found; five gaps were closed.
2. **New:** academic calendar (`/calendar`) built from timetable, published
   examinations, published quizzes, assignment deadlines and notices, with month
   and week views and a 92-day cap. Student documents page (`/documents`) for
   own materials, reviewed feedback, an attendance CSV and the result sheet.
3. **Improved:** the student dashboard now shows today's classes, upcoming
   quizzes, upcoming examinations and notices as cards, plus quiz, result and
   announcement panels. Attendance history has course, status and date filters.
   The examination list has date and type filters.
4. **Database:** none. Every new view reads existing tables.
5. **APIs:** `GET /api/dashboard` (student) gained additive fields;
   `GET /api/student/calendar` is new and student-only.
6. **Files:** `routes/dashboard.routes.ts`, `routes/student.routes.ts` (new),
   `app.ts`, `__tests__/api.test.ts`; `pages/Calendar.tsx` (new),
   `pages/Documents.tsx` (new), `pages/Dashboard.tsx`, `pages/Attendance.tsx`,
   `pages/Exams.tsx`, `App.tsx`, `components/Layout.tsx`.
7. **Security:** calendar and documents use the session student id; staff get
   `403` on the calendar. No student write route was added.
8. **Testing:** `npm test` — 56 tests, 55 pass, 1 skipped, 0 fail.
   `npm run build` passes. The live API returned calendar events and the new
   dashboard fields for the demo student.
9. **Remaining:** profile photo, emergency contact, registration number, quiz
   review flag, full attendance history paging, server PDF, and a browser pass
   over the new pages.
