# Testing and results

Test date: 10–11 December 2026. Environment: Windows, Node.js 24.11, Python 3.13
FastAPI, PostgreSQL 18.6, AI service in offline mode (no external model key).
Each server test run creates a temporary PostgreSQL database and drops it afterwards.
The API tests point the AI client at an unused port, so they never change the demo
search index.

## Automated API tests

Command: `npm test` (server). Result: **34 passed, 1 skipped** (13 December 2026; the
skip is the today's-classes case, which skips itself on a Sunday). Earlier run before
Phase 2: 20 of 20 passed.
Command: `npm run test:ai` (AI service). Result: **5 of 5 passed**.

| Suite | Case | Expected | Result |
| --- | --- | --- | --- |
| Authentication | Wrong password | 401 | Pass |
| Authentication | Protected route with no token | 401 | Pass |
| Authentication | `/auth/me` with a valid token | 200 and role | Pass |
| RBAC | Student requests `/users` | 403 | Pass |
| RBAC | Student requests a class roster | 403 | Pass |
| RBAC | Assigned teacher requests the roster | 200, one student | Pass |
| Attendance | Teacher saves a mark for an enrolled student | 200, row saved, session completed | Pass |
| Attendance | Teacher marks a student not enrolled | 400 | Pass |
| Attendance | Student tries to save attendance | 403 | Pass |
| Attendance | Student reads own percentage | 200, 100% | Pass |
| Grading | Marks above the assignment maximum | 400 | Pass |
| Grading | Valid grade and feedback | 200, submission reviewed | Pass |

The tests run against a temporary database that is deleted afterwards, so they do
not touch demo data.

### Presentation test cases (T1–T10)

| ID | Test case (slide 15) | Coverage | Result |
| --- | --- | --- | --- |
| T1 | Valid login routes to the role dashboard | `authentication` suite; browser login | Pass |
| T2 | Invalid login shows an error and denies access | `rejects a wrong password` | Pass |
| T3 | Unauthorised role access is rejected server-side | `role-based access control` suite, plus student writes | Pass |
| T4 | Student sees only enrolled-course resources | `resource visibility` suite (faculty-only material hidden, other course blocked) | Pass |
| T5 | Teacher attendance saved; duplicates blocked | `attendance rules` and `attendance duplicates` suites | Pass |
| T6 | Submission checks enrolment, deadline and file type | `assignment submission rules`, `assignment review` | Pass |
| T7 | Upload extraction; failed extraction is not indexed | `does not store a file with no readable text`; failed status path | Pass |
| T8 | RAG uses only permitted chunks | `test_rag.py::test_only_permitted_documents_are_used`, `...another_course_is_not_used`, `...empty_permission_list...` | Pass |
| T9 | Answer has sources, or says context is missing | `test_grounded_answer_carries_source_references`, `test_unrelated_question...` | Pass |
| T10 | AI provider timeout keeps the core LMS working | `ai-fallback.test.ts` (unreachable AI URL: tutor 503, courses and dashboard 200) | Pass |

## AI service tests

Command: `npm run test:ai` (or `python -m unittest discover -s ai-service/tests -v`).
Result: **5 of 5 passed**. The suite creates a temporary PostgreSQL database (with the
inherited `ai_chunks` table from template1), ingests two documents in different courses,
and checks:

- only the permitted document ids are searched, even when another id belongs to
  another course;
- an empty permission list returns no sources and `grounded: false`;
- an unrelated question is not answered from the material;
- a grounded answer cites `[1]` and returns source metadata with a score.

## Manual checks in the browser

| Check | Result |
| --- | --- |
| Login page loads; demo role buttons fill the fields | Works |
| Student login with `student@smartlearn.edu` | Works; dashboard shows 4 courses, 79.2% attendance, 3 pending tasks, 5 materials |
| Student assignment list shows reviewed work with marks (18/20) | Works |
| AI tutor answer for "Explain self-attention in simple terms." | Grounded answer with 2 cited passages, provider `offline-extractive` |
| Teacher login and attendance register for CS701 | Sessions listed with section, marked count and status |
| Teacher opens a session, marks all present, saves | Saved; session shows 4 marked and `completed` |
| Console errors during these flows | None (only React Router v7 migration warnings) |

Verified by API calls as well as the UI: quiz draft generation (4 draft questions
saved), learning insights text, department CSV export, admin user list, audit
entries for login and export.

## Checks that were not run

- No load or performance test was executed, so no latency or throughput figures are
  claimed. The synopsis metrics (median/p95 response time) still need measurement.
- No usability study with real students or teachers was run.
- No security scanner or penetration test was run. Authorization cases are covered
  by the API tests only.
- No hosted LLM provider was tested; only the offline fallback path was exercised.
  The provider abstraction was not verified against a live API key.
- PDF extraction was implemented with `pdfjs-dist` but seeded materials are text
  files; a PDF upload was not tested end to end.
- T10 checks an unreachable AI service. A slow provider timeout (45 s) was not timed
  with a real hosted endpoint.
- Email, SSO and ERP integration are out of scope.

## Known limitations

- Test files run one at a time (`--test-concurrency=1`) because PostgreSQL refuses
  two simultaneous `CREATE DATABASE` calls from the same template.
- Vector search runs in the AI service, not in pgvector tables inside PostgreSQL.
- The offline AI mode is extractive and heuristic. It cites real passages but its
  wording is less natural than a hosted model. Quiz drafts from the offline mode are
  fill-in-the-blank items and need teacher review.
- The seeded demonstration data is synthetic.
- Attendance rules for excused absence, cancelled classes and late enrolment follow
  simple checks; institutional policy would need to be configured.
