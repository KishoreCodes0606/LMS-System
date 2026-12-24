# Student dashboard – final QA report

Date: 14 December 2026 (first version 13 December 2026)

This report records the final audit of the student portal. It was written after
reading the code again, calling the live API, reading the generated PDFs and the
database, and opening the pages in a real browser. Status words: **Completed**,
**Partially completed**, **Pending**, **Blocked**.

## 1. Verification of the earlier report

The earlier claims were re-checked, not trusted:

- Profile photo, emergency contact, registration number, mark-for-review,
  paged attendance, both PDFs, calendar and documents exist and run.
- Two claims were wrong and are corrected here:
  1. The AI tutor was reported as fully blocked. The service runs with an
     **offline extractive** provider and returns grounded answers from indexed
     passages. Only LLM-generated text is blocked.
  2. The documented AI variables `LLM_API_KEY` / `LLM_MODEL` are not read by the
     code. The service reads `OPENAI_API_KEY`, `OPENAI_MODEL` and
     `OPENAI_BASE_URL`; the server reads `AI_SERVICE_URL` and `AI_SERVICE_KEY`.
- The earlier "no browser pass" limits were closed for 9 widths (section 5).

## 2. Defects found and fixed in this pass

### 2.1 Dashboard showed other students' marks — fixed

`/api/dashboard` joined `exam_results` to the student's enrolments but never
restricted `er.student_id`. The "Latest results" list showed one row per student
for the same examination: CS701 appeared four times with 42.5, 27.5, 37.5 and
32.5, and React logged a duplicate-key warning. Only 32.5 belongs to the signed-in
student.

Fix: added `er.student_id = ?`. The dashboard now shows CS701 32.5, CS702 37.5,
CS703 42.5, CS704 27.5, which matches the result sheet and the database.
A regression test inserts a second student's mark for the same examination and
asserts one row with the correct mark.

### 2.2 Attempts on draft quizzes were listed — fixed

`/api/quizzes` filtered drafts from the quiz list but returned their attempts. The
attempt list now requires `q.is_published = TRUE`. A regression test unpublishes a
quiz after an attempt and asserts neither the quiz nor the attempt is listed.

### 2.3 QR camera never attached the video stream — fixed

`startCamera` called `setCameraOn(true)` and then read `videoRef.current` in the
same tick. The element did not exist yet, so the stream was never attached, the
`play()` call was skipped and the scan loop returned at once. The stream is now
attached in an effect that runs after the element exists, a scan timer is tracked
and cleared, and a failed `play()` shows a message instead of failing silently.

This is a code-level fix. No camera or `BarcodeDetector` exists in the test
browser, so a physical scan is still **Pending**.

### 2.4 Wrong size message on a large photo — fixed

A photo over 2 MB returned "File is larger than 10 MB". The error handler now
uses the 2 MB limit for `/users/me/photo` and 10 MB for study material.

### 2.5 Test uploads left files in the real folder — fixed

The test suite now points `UPLOAD_DIR` at a temporary folder. Five
`avatar-*.png` files from earlier runs remain in `server/uploads`; no user row
references them. They were left in place.

## 3. QR attendance – what was verified

Backend rules (tests, 5 cases):

- A new token revokes the previous one; the old token returns 409.
- An unknown token returns 400.
- A duplicate check-in returns 409.
- An expired token returns 409 (the expiry is checked against the stored time).
- A closed session refuses tokens and check-ins.
- A student who is not enrolled in the class gets 403, even with a valid code.
- A successful check-in appears in `/attendance/me/records` with
  `verification_method = 'qr'`, and in `/attendance/me` after the session closes.
- Token is a random 24-byte value; only its SHA-256 hash is stored.

Browser: at 390 px, "Open camera" in a browser without `BarcodeDetector` shows
"This browser cannot scan QR codes. Type the code the teacher shows instead."
The typed-code button stays available.

Simulated camera test (see section 11): the stream attaches to the mounted video,
the loop scans, one code produces exactly one check-in request, and the camera
stops after the scan and when the page changes. Three fast clicks open one stream.

**Pending:** a real scan with a phone camera, and the permission-denied path on a
device that has a camera API (the test browser reports `denied` but has no
detector, so the code returns the unsupported-browser message first). The phone
checklist is in `STUDENT_PORTAL_FINAL_RELEASE_CHECKLIST.md`.

## 4. AI tutor – what was verified

- `GET /ai/status` returns `available: true`, `llm_provider: offline-extractive`,
  5 documents and 12 chunks.
- A student question about CS701 returned a grounded answer built from three
  passages, with sources and `provider: offline-extractive` (API and browser).
- The server sends only the student's permitted, indexed resources for a course
  he is enrolled in; access is checked with `canAccessCourse` first.
- The key lives only in the service environment. No secret is in the client
  bundle or in a response.
- The page now says "No language model key is configured, so answers are built
  from the approved course passages only" and shows the badge
  "AI online · passages only". It never presents extractive text as generated.

**Blocked:** LLM-generated answers need `OPENAI_API_KEY` (and optionally
`OPENAI_MODEL`, `OPENAI_BASE_URL`) in the Python service. No key is available.

## 5. Responsive sweep – performed

Nine widths: 375, 390, 430, 768, 820, 1024, 1280, 1360, 1440 px.
Eighteen student routes, including dashboard, profile, courses, course detail,
timetable, assignments, quiz list, attendance, examinations, results, calendar,
documents, tutor, notifications, insights, QR check-in, history, announcements.

All 162 page loads had `scrollWidth` less than or equal to the viewport width.
Wide tables scroll inside their own container and do not push the page. Mobile
navigation was opened and used at 390×844 in the browser.

The quiz attempt with its palette was measured later on a temporary database at
all nine widths (section 11), and so was the assignment detail page. Dialogs other
than the quiz submit confirmation were not swept.

## 6. PDFs – inspected, not just downloaded

Text was extracted from both files with `pdfjs-dist`.

Result PDF: `result-sheet-12500123015.pdf`, 3 167 bytes.
Name, roll number, department, programme, section, semester 7 (2026-27), four
courses with assignment and examination marks, total 229 / 370 (61.9 %), and the
line "4 examination(s) are not published and are not included". No grade is
claimed. `Cache-Control: no-store`.

Attendance PDF: `attendance-12500123015.pdf`, 3 974 bytes.
24 sessions, present 17, late 2, absent 2, excused 3, attendance 79.2 %. These
numbers match the database and the on-screen summary.

Both are owner-only; a teacher token gets 403 and another student's data cannot be
requested because no route takes a student id.

## 7. The unpublished test quiz (Phase 8)

Database: quiz 1 "Browser check quiz", `is_published = false`,
`results_released = false`, 3 marks. Its single attempt (id 1, student 6) is
`evaluated`, 0 / 3.

Verified: it is absent from `/api/quizzes` (quiz list and attempt list), from the
dashboard, and from the result sheet. It does not affect attendance, insights or
published results. The attempt was kept, as required.

## 8. Security checks run against the live API

| Check | Result |
| --- | --- |
| 2.5 MB photo | 400 "File is larger than 2 MB" |
| Text file declared as `image/png` | 400 "The file is not a valid PNG, JPEG or WebP image" |
| Photo without a token | 401 |
| Student PATCH with `role`, `registration_number`, `semester_id`, `full_name` | 400 "No editable field was provided" |
| Photo request with `?user_id=` | own photo handler only; 404 when none exists |
| Result and attendance PDF with a teacher token | 403 |

## 9. Tests and builds

- `npm test`: **67 tests, 21 suites, 67 pass, 0 fail, 0 skipped.**
- Client build: passes. Server build: passes.
- `python -m unittest discover -s ai-service/tests`: 5 tests, 5 pass.
- Three tests added in the first pass: QR expiry/closed/outsider with history and
  summary, the dashboard mark isolation, and the draft-quiz attempt filter.
- Three tests added in the second pass: oversized assignment file, repeat
  submission on one row with a review lock, and other-course / other-student
  submission access.

## 10. Verdict

The student portal is functional and its student-facing data is now isolated
correctly. Five product defects were found and fixed (sections 2.1 to 2.4 and
11.1), plus two test-hygiene fixes; all automated checks, the AI service tests and
both builds pass; layout was measured at nine widths with no overflow on every
student page, including the quiz attempt and the assignment detail page. The
remaining publication blockers are a live LLM key and a real camera scan, both
documented and neither claimed as done.

## 11. Second sign-off pass (14 December, later)

### 11.1 QR camera could open two streams — fixed

Three fast clicks on "Open camera" started three `getUserMedia` calls and left
one stream unattached. A guard now ignores a new start while one is opening or
live. Simulated test: three clicks, one stream, one live track.

### 11.2 Camera path verified with a stubbed device

With `navigator.mediaDevices.getUserMedia` returning a canvas stream and a stub
`BarcodeDetector`, the real page attached the stream (`srcObject`, `playing`),
scanned 12 times in 1.5 s, posted exactly one check-in for one code, showed "This
code is not valid…" for a bad code, ended the track after the scan, and stopped
scanning with the track ended on navigation. This is a simulated device, not a
phone.

### 11.3 Quiz attempt layout measured

A seeded temporary database with one open quiz (6 questions, long text, 60-minute
timer) was used, so the demo records were not changed. At nine widths: no
horizontal overflow, palette inside the viewport, all controls visible, timer
inside and clear of the navigation. Marking a question kept the answered count at
0, the filter showed the marked question, a reload restored the mark and kept the
timer, the submit confirmation appeared, and the score stayed hidden until release.

### 11.4 Assignment detail audited

Rules read and tested: one row per student and assignment, repeat submission
updates it, reviewed submissions lock (409), an `.exe` file and an 11 MB file are
rejected, a late submission is marked `late`, another course returns 403,
another student's file returns 403. The page was measured at nine widths with no
overflow and all controls inside.

### 11.5 Orphaned avatars removed

The count was ten, not five. All ten were byte-identical to the 1x1 PNG used by
the API test, had timestamps from test runs, and were referenced by no user,
resource or submission row. All ten were deleted; the five seeded notes remain.
Photo upload, fetch and delete were re-checked afterwards with no leftover file.

### 11.6 AI service test harness fixed

The AI tests create a temporary database, which did not inherit the `vector`
extension. The harness now runs `CREATE EXTENSION IF NOT EXISTS vector`, and all
five RAG tests pass.
