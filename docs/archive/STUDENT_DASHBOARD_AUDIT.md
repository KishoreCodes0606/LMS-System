# Student dashboard audit

Date: 14 December 2026 (updated after the final audit pass)
Status words: **Fully working**, **Partially working**, **UI only**, **API only**,
**Not implemented**, **Broken**.

Scope: the signed-in student experience only. Admin, teacher and HOD pages were
touched only where a shared API needed a field.

## 1. Authentication and access

| Feature | Frontend | Backend | Database | Auth | Status |
| --- | --- | --- | --- | --- | --- |
| Student login | Login page | `/auth/login` | `users` | Public route | Fully working |
| Role guard | Router `Protected` | `requireRole` on every student route | roles in `users` | Enforced | Fully working |
| Own-data only | Routes carry no user id | Id comes from the token | joins on student id | Enforced | Fully working |
| Cross-student access | — | Quiz attempts, results, photos and PDFs checked by owner id | — | Tested | Fully working |

## 2. Student dashboard pages

| Page | Route | Status | Notes |
| --- | --- | --- | --- |
| Overview | `/` | Fully working | Cards and widgets read from `/dashboard`. Recent results now show only the signed-in student's marks. |
| Courses | `/courses` | Fully working | Enrolled courses only. |
| Course detail | `/courses/:id` | Fully working | Materials, assignments and AI tutor tabs. |
| Weekly timetable | `/timetable` | Fully working | Comes from `timetable`. |
| Attendance | `/attendance` | Fully working | Full-history pagination with course, status and date filters. |
| QR check-in | `/qr-attendance` | Partially working | Typed code and all token rules are tested; the camera path is verified with a simulated device, but no phone scan has been done. |
| Assignments | `/assignments` | Fully working | Rules audited on 14 December: one row per student, late flag, 10 MB and type limits, review lock, course and peer access blocked. |
| Quizzes | `/quiz` | Fully working | Attempt, timer, auto-save, grading, release, mark for review and palette filters. Draft quizzes and their attempts are hidden. |
| Examinations | `/exams` | Fully working | Date and type filters. |
| Result sheet | `/results` | Fully working | Published marks only; server-side PDF plus browser print. |
| Academic history | `/history` | Fully working | Reviewed marks and credits. |
| Insights | `/insights` | Fully working | Rule-based, from real records. No LLM text. |
| AI tutor | `/tutor` | Partially working | Grounded answers work with the offline extractive provider; a live LLM needs a key. |
| Announcements | `/announcements` | Fully working | Audience filtered in the API. |
| Notifications | `/notifications` | Fully working | Read state and dedupe are tested. |
| Profile | `/profile` | Fully working | Photo, emergency contact, registration number (admin-set) and password. |
| Calendar | `/calendar` | Fully working | Read-only, from real records. |
| Documents | `/documents` | Fully working | Own materials, feedback, CSV and result link. |

## 3. Feature detail

### Dashboard overview
- Every card reads from `/dashboard`; nothing is hardcoded.
- Upcoming quizzes, recent published results, recent announcements and today's
  classes come from real rows.
- Loading, empty and error states exist.
- **Fixed 14 December:** recent results joined `exam_results` without the student
  filter and showed other students' marks for the same examination. The filter is
  now `er.student_id = ?`; a regression test covers it.

### Profile
- Shows name, institutional id, email, department, programme, batch, section and
  semester.
- Editable: phone, address and emergency contact. The API rejects any other field,
  including `registration_number` and `role`.
- Academic fields are not editable by the student.
- Password change works.
- Photo upload, preview, replace and remove use authenticated `/users/me/photo`,
  owner only, 2 MB, signature-checked. A 2.5 MB upload now says 2 MB, not 10 MB.
- Registration number is read-only for students and set only by an admin, with a
  unique index and 409 on a clash.

### Timetable and today's classes
- Uses the admin-edited `timetable` table.
- Shows upcoming, ongoing and completed states, plus the next class.

### Assignments
- Listing, detail, upload, text answer, deadline check, late flag, review marks
  and feedback.
- One submission per assignment per student.

### Quizzes
- Server-authoritative start, expiry and attempt limit.
- Auto-save, palette, previous/next, countdown and auto-submit at zero.
- Correct answers and scores hidden until release.
- "Mark for review" is stored on `quiz_answers.marked_for_review` and restored
  after refresh. Marked questions are not counted as answered.
- Palette filters: all, answered, unanswered, marked.
- **Fixed 14 December:** attempts on unpublished quizzes were included in the
  student list; only published quizzes and their attempts are returned now.

### QR attendance
- Student scans or types a code. The token is validated, single-use per session
  and tied to the signed-in student. Only the hash is stored.
- Expired, revoked, invalid, closed-session, duplicate and unenrolled cases are
  tested on the server.
- **Fixed 14 December:** the camera stream was attached before the video element
  existed, so scanning never started. The attachment moved to an effect.
- **Fixed 14 December:** a fast double click could open two camera streams. A
  start guard now accepts one stream at a time.
- **Verified 14 December with a simulated device** (canvas stream and stub
  `BarcodeDetector`): stream attached, scan loop ran, one code sent exactly one
  check-in request, camera stopped after the scan and on navigation, and three
  clicks opened one stream.
- A real phone scan is still **not verified**. The checklist is in
  `STUDENT_PORTAL_FINAL_RELEASE_CHECKLIST.md`.

### Exams and results
- Only published routines appear; unpublished rows are filtered in the API.
- Result sheet is own-data only and shows published `exam_results`.
- No invented grades; only marks and percentage.

### Insights
- Attendance trend, course percentages, assignment completion, assessment
  totals, activity and next deadlines.
- Recommendations are deterministic rules, labelled as suggestions.

### AI tutor
- Course-grounded retrieval through the Python service.
- With no LLM key the service returns extractive answers from approved passages
  and the page says so ("passages only"). It does not pass them off as generated.
- No API key is exposed to the browser. Service errors show a clear message and
  the rest of the dashboard keeps working.

### Calendar and documents
- Calendar builds classes, published exams, published quizzes, assignment
  deadlines and notices for a date range, capped at 92 days.
- Documents collects own materials, reviewed feedback, an attendance CSV and a
  link to the printable result sheet.

## 4. Bugs found and fixed

13 December pass:

1. Dashboard had no quiz, result or announcement widget; the API now returns them.
2. Student attendance history had no filters; course, status and date filters were added.
3. The exam list had no date or type filter; both were added.
4. There was no single academic calendar; added as a read-only view.
5. There was no student documents area; added without new tables.

14 December pass:

6. Dashboard recent results leaked other students' marks (privacy defect).
7. Attempts on draft quizzes were listed to the student.
8. QR camera never attached the stream, so scanning could not start.
9. A large photo reported the wrong size limit (10 MB instead of 2 MB).
10. Test uploads wrote into the real upload folder; tests now use a temp folder.
11. Three fast camera clicks could open two streams; a start guard was added.
12. The AI service test database lacked the `vector` extension; the harness now
    enables it.

## 5. Security and privacy

- Result sheet, insights, attendance, quiz attempts, photos and submissions take
  the student id from the session, never from the request.
- The calendar route is student-only (`403` for staff) and its range is capped.
- Resource download checks course access and audience.
- Students cannot write marks, attendance or academic records; the write routes
  are teacher/admin only.
- PDFs publish only released results and set `Cache-Control: no-store`.
- AI keys stay in the server and service environment; course access is checked
  before retrieval.

## 6. Remaining gaps

- **Blocked:** LLM-generated tutor text needs `OPENAI_API_KEY` in the Python
  service. The extractive path works without it.
- **Pending:** a real camera scan on a phone. The simulated device test passes.
- **Partial:** dialogs other than the quiz submit confirmation were not swept at
  all widths.
- Ten unreferenced `avatar-*.png` files from earlier test runs were removed on
  14 December after a hash and reference check. The five seeded notes were kept.

See `STUDENT_PORTAL_FINAL_RELEASE_CHECKLIST.md` for the evidence and the
classification of every feature.
