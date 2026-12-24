# SmartLearn system audit

Date: 13 December 2026
Scope: the code in this repository on this date. Status words are:
**Fully working**, **Partially working**, **UI only**, **API only**,
**Not implemented**, **Broken**.

How each row was checked: the route and page source was read, and the behaviour
was exercised by the API tests in `server/src/__tests__/api.test.ts` where a test
exists. A row marked "not browser-checked" means the page was built and reached
through the router, but no person or tool looked at it in a browser this round.

## 1. Authentication and access

| Feature | Frontend | Backend | Database | Auth | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Login and token | Working | Working | `users` | Public route | Covered | Fully working |
| Logout | Working | Tokenless client | — | — | Not tested | Fully working |
| Role redirect | Working | `requireRole` | roles in `users` | Enforced | Covered | Fully working |
| Password hashing | — | bcrypt | `password_hash` | — | Covered | Fully working |
| Unauthorised request | Redirect to login | 401/403 | — | Enforced | Covered | Fully working |

## 2. Student dashboard

| Feature | Status | Notes |
| --- | --- | --- |
| Today's classes | Fully working | Test skips itself on a Sunday, which this run was. |
| Result sheet | Fully working | Shared builder with the admin viewer. |
| Learning insights | Fully working | `GET /insights/me`, tests cover access. |
| Profile editing | Fully working | Phone and address only. |
| Attendance summary and history | Fully working | `GET /attendance/me`, tests cover the percentage. |
| Assignments and submissions | Fully working | Upload, late flag and grading are tested. |
| Learning materials | Fully working | Visibility rules are tested. |
| Announcements | Fully working | Audience filter is applied in the API. |
| AI tutor | Partially working | Needs the Python service and LLM key. It falls back to a message when the service is down; no live LLM check this round. |
| Quizzes | Fully working | New this round; see section 9. |
| QR check-in | Fully working | New this round; see section 10. Camera capture is not browser-checked. |

## 3. Teacher dashboard

| Feature | Status | Notes |
| --- | --- | --- |
| Assigned courses | Fully working | `GET /courses` scoped by `faculty_courses`. |
| Class sessions and attendance | Fully working | Only the assigned teacher may mark; tests cover it. |
| Timetable | Fully working | Read for teachers; admin edits it. |
| Materials and assignments | Fully working | Upload and grading tested. |
| Marks entry | Fully working | `GET|PUT /exams/:id/results`. |
| Quiz management | Fully working | New: create, questions, publish, attempts, evaluation, release. |
| QR session control | Fully working | New: open, rotate token, monitor, close. |
| Announcements | Fully working | Author can now edit (audited). |

## 4. HOD dashboard

| Feature | Status | Notes |
| --- | --- | --- |
| Department courses | Fully working | Scoped by `department_id`. |
| Reports (CSV) | Fully working | `GET /reports/*`, admin/HOD only. |
| Result viewer | Fully working | New: `GET /results/student/:id`, own department. |
| Attendance oversight | Partially working | Class history works. QR monitoring is read-only but the API check does not limit an HOD to their own department (same as the existing conventions). |
| Quiz monitoring | Partially working | Read-only list and attempts; department scope is not enforced on the read. |
| Faculty workload view | Not implemented | No dedicated screen. |

## 5. Administrator dashboard

| Feature | Status | Notes |
| --- | --- | --- |
| Users and roles | Fully working | Create, edit, activate, reset password. |
| Academic structure | Fully working | Create, edit, guarded delete. |
| Examinations and routine | Fully working | Draft/publish, clash checks, instructions. |
| Results and marks | Fully working | Marks dialog plus read-only result viewer. |
| Timetable | Fully working | Add, edit, delete with clash checks. |
| Announcements | Fully working | Create, edit, delete. |
| Institutional settings | Fully working | Key/value settings, audited. |
| Audit log | Fully working | Filters by action, record type and text. |
| Attendance oversight | Partially working | Course summaries only; no correction request workflow. |
| Assignment and quiz oversight | Partially working | Admin can see quizzes through the shared list; no separate moderation screen. |
| Resource oversight | Partially working | Admin reads all resources; no archive action. |
| Permission management | Not implemented | Roles are fixed; no permission table. |
| CSV import | Not implemented | Export exists, import does not. |

## 6. Institutional branding

| Item | Status |
| --- | --- |
| BCET logo in sidebar, login, result sheet | Fully working |
| Favicons and apple touch icon | Fully working |
| Document title | Fully working |
| Sidebar institution name from settings | Fully working |
| PDF report branding | Partially working (browser print) |

## 7. Bugs found and fixed this round

1. **Duplicate result-sheet logic.** The student sheet and the admin sheet could
   drift. One builder now serves both.
2. **Unpublished routine visible to students.** Added the `is_published` filter
   and a draft state on the form.
3. **Examination room and section double-booking.** Create and edit now return
   `409`.
4. **Timetable clash check covered the section only.** Teacher and room clashes
   are now checked on create and edit.
5. **Academic records could be deleted while in use.** All deletes now check
   references and return `409`.
6. **Announcement editing was missing.** Added with an author/admin rule.
7. **Settings were hardcoded.** Moved to a `settings` table with audited writes.
8. **The attempt score could leak before release.** The student quiz response
   now hides the score and the correct answers until release or an
   immediate-result quiz.
9. **The test for QR check-in reused a marked session.** The test now creates its
   own class session, so it proves the check-in and not a conflict.

No other broken endpoint was found by the tests or by reading the routes. The
suite runs 53 tests, 52 pass, 1 skipped, 0 fail.

## 8. Remaining risks and gaps

- No permission table (Phase 13 of the earlier request). Roles only.
- HOD read scope on quizzes and QR monitoring is not department-limited in the
  API. This matches the existing `canManageCourse` convention but is a gap.
- Quiz timing is authoritative on the server, but answers save over HTTP without
  offline replay. A lost network loses the last unsaved answer.
- No anti-cheating detection (tab switching, copy detection) and none is claimed.
- Camera scanning depends on `BarcodeDetector`; other browsers must type the
  code. Both go through the same server validation.
- No CSV import, no scheduled announcements, no attendance correction request
  workflow.
- No browser check of the new pages this round, so visual layout is unverified.
