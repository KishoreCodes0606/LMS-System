# Student dashboard feature tracker

Date: 14 December 2026. Status words: **Completed**, **Partially completed**,
**Pending**, **Blocked**.

See `STUDENT_PORTAL_FINAL_RELEASE_CHECKLIST.md` for the evidence behind each row.

| Feature | Status | Notes |
| --- | --- | --- |
| Login and role guard | Completed | Tested |
| Dashboard overview | Completed | Real data, quiz/result/notice widgets; own marks only |
| Today's classes | Completed | Server timetable |
| Weekly timetable | Completed | Read-only for students |
| My courses | Completed | Enrolled only |
| Course materials | Completed | Permission-checked downloads |
| Assignments | Completed | Upload, deadline, review; rules audited and tested |
| Assignment detail page | Completed | 9 widths, no overflow; peer and course access blocked |
| Quiz list and instructions | Completed | Published and enrolled only |
| Quiz attempt and timer | Completed | Server-authoritative |
| Quiz results | Completed | Release-gated |
| Quiz mark-for-review | Completed | Saved with the attempt; survives refresh |
| Quiz palette filters | Completed | All / answered / unanswered / marked |
| Quiz attempt layout | Completed | Measured at nine widths on a temporary seeded database; palette and controls inside |
| QR check-in | Completed | Token validated on the server; 5 test cases |
| QR camera scan | Partially completed | Simulated device test passes; a physical phone scan is still pending |
| Attendance summary | Completed | Present + late over completed sessions |
| Attendance filters | Completed | Course, status, date |
| Attendance pagination | Completed | Full history, paged and filtered in SQL |
| Exam routine | Completed | Published only, filters |
| Result sheet | Completed | Own published marks, print to PDF |
| Result PDF | Completed | Server-side, owner only, text verified |
| Attendance PDF | Completed | Server-side, owner only, text verified |
| Academic history | Completed | Credits and reviewed marks |
| Personal insights | Completed | Deterministic on real records |
| AI tutor (grounded answers) | Completed | Offline extractive provider, verified in the browser |
| AI tutor (generated text) | Blocked | Needs `OPENAI_API_KEY` in the Python service |
| Announcements | Completed | Audience filtered |
| Notifications | Completed | Read state, dedupe |
| Profile editing | Completed | Phone, address, emergency contact |
| Profile photo | Completed | Upload, preview, replace, remove, default avatar |
| Registration number | Completed | Admin-managed, unique, student cannot set it |
| Password change | Completed | Tested |
| Academic calendar | Completed | Read-only, drafts excluded |
| Student documents | Completed | Materials, feedback, CSV and PDF downloads |
| Cross-account isolation | Completed | Tested for quizzes, results, PDFs, photos and the dashboard |
| Mobile layout | Completed | 9 widths, 162 page loads, no horizontal overflow |
| Tablet/laptop breakpoints | Completed | 768, 820, 1024, 1280, 1360, 1440 px measured |
| Mobile navigation | Completed | Opened and used at 390×844 |

## Database changes (previous round, unchanged)

Additive only, in `server/src/db/schema.sql`:

- `users.registration_number` with a unique partial index.
- `users.emergency_contact_name`, `emergency_contact_relation`,
  `emergency_contact_phone`.
- `users.photo_stored_name`, `users.photo_mime`.
- `quiz_answers.marked_for_review`.

No migration was added in the 14 December pass.

## API changes

New (previous round):

- `POST | DELETE | GET /api/users/me/photo`
- `GET /api/attendance/me/records?page=&limit=&course_id=&status=&from=&to=`
- `GET /api/attendance/me/pdf`
- `GET /api/results/me/pdf`

Changed:

- `/api/auth/me` returns registration number, emergency contact and `has_photo`.
- `PATCH /api/users/me` accepts emergency contact; strips registration number.
- Admin `PATCH /api/users/:id` accepts registration number, `409` on clash.
- Quiz detail/attempt include `marked_questions`; attempt PUT accepts
  `marked_question_ids`.
- Attendance summary keeps all enrolled courses.
- **14 December:** `/api/dashboard` recent results filter by student id.
- **14 December:** `/api/quizzes` lists attempts for published quizzes only.
- **14 December:** a photo over 2 MB reports "File is larger than 2 MB".

## Files

- Server: `db/schema.sql`, `services/files.ts`, `services/pdf.ts` (new),
  `routes/users.routes.ts`, `routes/auth.routes.ts`, `routes/quizzes.routes.ts`,
  `routes/attendance.routes.ts`, `routes/results.routes.ts`,
  `routes/dashboard.routes.ts`, `app.ts`, `__tests__/api.test.ts`.
- Client: `pages/Profile.tsx`, `pages/Quiz.tsx`, `pages/Attendance.tsx`,
  `pages/Documents.tsx`, `pages/QrAttendance.tsx`, `pages/Tutor.tsx`,
  `lib/usePhoto.ts` (new), `lib/auth.tsx`, `components/ui.tsx`.
- Docs: audit, tracker, QA report and the new release checklist.

## Tests

`npm test`: **67 tests, 21 suites, 67 pass, 0 fail, 0 skipped.**
Client build and server build pass. AI service tests: 5 pass.

New tests in the 14 December pass:

- QR: expired code, closed session, unenrolled student, record in history and
  summary.
- Dashboard: another student's mark for the same examination is not returned.
- Quiz: an attempt on an unpublished quiz is not listed.
- Assignments: oversized file, repeat submission on one row, review lock,
  other-course assignment and another student's submission file.

## Remaining work

- A live LLM key for generated tutor text (blocked).
- A real camera scan on a phone (pending); the simulated device test passes.
- Dialogs other than the quiz submit confirmation at all widths (partial).
- Ten orphaned avatar files were removed; the upload folder now holds only the
  five seeded notes.
