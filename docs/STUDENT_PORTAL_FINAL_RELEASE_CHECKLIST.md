# Student portal – final release checklist

Date: 14 December 2026 (second sign-off pass)
Status words: **COMPLETE**, **PARTIAL**, **BLOCKED**, **PENDING**.
"COMPLETE" means implemented and verified, with the evidence named here.

## 1. Feature classification

| Feature | Status | Evidence |
| --- | --- | --- |
| Student login, logout, session restore | COMPLETE | API tests; browser session |
| Role guard and cross-student isolation | COMPLETE | 67 API tests; dashboard, PDFs, photos, submissions |
| Dashboard overview | COMPLETE | Live API: 5 recent results, 0 rows from other students |
| Profile, emergency contact, registration number | COMPLETE | Tests; live upload/fetch/delete |
| Profile photo upload, replace, remove | COMPLETE | Upload 200, fetch `image/png`, delete 200, fetch 404 |
| Mobile navigation | COMPLETE | Opened and used at 390×844 |
| My courses, course detail, resources | COMPLETE | `/resources` 200 for the student; 9-width sweep |
| Assignments list and detail | COMPLETE | Audit below; 9 widths; submission rules tested |
| Quiz list, attempt, timer, submit | COMPLETE | Live attempt on a temporary database |
| Quiz mark-for-review and palette filters | COMPLETE | Marked, filter shows 1, answered stays 0, survives reload |
| Quiz attempt layout, 9 widths | COMPLETE | 6 questions, palette and controls inside every width |
| Attendance summary, filters, pagination | COMPLETE | 24 records, 5 pages, no overlap, 19 attended in both views |
| Attendance PDF and result PDF | COMPLETE | 200, `%PDF-`, `no-store`, teacher gets 403 |
| QR check-in backend | COMPLETE | 5 test cases plus history and summary |
| QR camera path (simulated device) | COMPLETE | Camera, mount, scan, one request, cleanup verified with a stubbed detector |
| QR camera on a physical phone | PENDING | See the phone checklist in section 8 |
| Academic calendar | COMPLETE | Draft rows excluded (test) |
| My documents, notifications, insights | COMPLETE | 9-width sweep; existing tests |
| AI tutor, offline extractive | COMPLETE | Grounded answer in the browser, `provider: offline-extractive` |
| AI tutor, generated LLM answers | BLOCKED | No `OPENAI_API_KEY` |
| Dialogs in extreme states | PARTIAL | Submit confirmation checked; other dialogs seen at 390/1360 only |

## 2. Task 1 – QR camera

Automated browser test with a stubbed camera (`canvas.captureStream`) and a
stubbed `BarcodeDetector`. This is a simulated device, not a phone.

| Check | Result |
| --- | --- |
| Video element receives the stream after mount | `video.srcObject` set, `playing: true`, `muted: true` |
| Scan loop runs | 12 `detect()` calls in 1.5 s |
| Valid-looking code is posted | 1 request to `/api/attendance/check-in` |
| No repeat request from one scan | 1 request, 1 `detect()` that returned a value |
| Invalid code feedback | "This code is not valid. Ask your teacher for the current code." |
| Camera stops after a scan | track `readyState: ended` |
| Three fast "Open camera" clicks | 1 stream, 1 live track |
| Leaving the page | track ended, `detect()` counter did not increase |
| Unsupported browser | "This browser cannot scan QR codes…" shown in a real browser |

**Defect fixed:** a fast double click could open two camera streams and leak the
first. `startCamera` now ignores a second call while a stream is opening or live.

**Defect fixed earlier:** the stream was attached before the video element
existed, so scanning never started.

Expired, revoked, closed, duplicate and unenrolled cases are enforced on the
server and covered by tests; the browser can only show the server message.

### 8. Physical phone checklist (still to run)

Run on a phone with Chrome for Android, over HTTPS or `localhost`:

1. Open **QR attendance** and tap **Open camera**. Allow the camera.
   Expect a live rear-camera preview and a **Stop camera** button.
2. The teacher opens a session. Scan the code.
   Expect "Attendance recorded for <date>", the camera stops, and the class
   appears in **Recent attendance**.
3. Scan the same code again.
   Expect "Your attendance is already recorded for this class".
4. Ask the teacher for a new code, then scan the previous one.
   Expect "This code has been replaced. Scan the current code."
5. Wait 90 seconds, then scan the old code.
   Expect "This code has expired. Scan the current code."
6. Deny camera permission and tap **Open camera**.
   Expect "Camera permission was refused or no camera is available. Type the code instead."
7. Leave the page while the preview is live, then return.
   Expect the camera light to go off and a fresh preview on return.
8. Type a code in the fallback field and check in.

Record the phone model, browser version and the result of each step.

## 3. Task 2 – Quiz layout and function

Temporary database `smartlearn_qa_quiz` (seeded copy, dropped afterwards) with
one open quiz: 6 questions, long question text, long option text, 10 marks,
60-minute timer, results not released.

Layout at 375, 390, 430, 768, 820, 1024, 1280, 1360, 1440 px:

- No horizontal overflow at any width.
- Palette inside the viewport, 6 buttons, no internal horizontal scroll.
- Previous, Next, Submit, Mark for review all visible and inside the viewport.
- Timer inside the viewport, no overlap with Previous.

Function:

- Mark for review with no answer: badge shows, button becomes Unmark, answered
  count stays 0, palette shows the question as marked while current is separate.
- Filter "marked for review": 1 button.
- Reload: "Continue attempt", mark restored, timer continued (58:25, no reset).
- Submit: confirmation text "Submit this attempt? You cannot change answers after this."
  Cancel keeps the attempt.
- After submit: "Submitted", score hidden with "Your teacher will release the result later."

Using a separate database kept the demo student's records untouched. One
published quiz in the demo database (from the earlier pass) is still unpublished
and unchanged.

## 4. Task 3 – Assignment detail

Backend rules read and tested (`server/src/routes/assignments.routes.ts`):

| Case | Result |
| --- | --- |
| Valid submission | 201, one row |
| Repeat submission | 200, same row updated, note replaced |
| Invalid file type (`.exe`) | 400 |
| File over 10 MB | 400 "File is larger than 10 MB" |
| After the deadline | status `late`, message "Submitted after the deadline and marked late." |
| Reviewed submission | 409, cannot change |
| Assignment of another course | GET 403, submit 403 |
| Another student's submission file | 403 |
| Missing submission file | 404 |
| Page at nine widths | no overflow, file field and submit inside, title and instructions render |

Detail page shows title, course, section, teacher, maximum marks, deadline and
instructions; the student sees only their own submission; feedback and marks
appear only after review. No rule was changed.

## 5. Task 4 – Orphaned avatar files

The count was **10**, not 5. All ten were checked before deletion.

- All 70 bytes, identical SHA-256 (`c414cd0e204de974…`), the same 1x1 PNG used by
  the API test.
- Timestamps match earlier `npm test` runs (13 Dec 15:26–15:34 UTC,
  14 Dec 07:55–08:07 UTC).
- `users.photo_stored_name`, `resources.stored_name` and `submissions.stored_name`
  hold no reference to any of them.
- No code path writes these names outside a real upload.

All ten were deleted. The upload directory now holds only the five seeded
resource notes. Tests now write to a temporary upload folder, so this cannot
recur.

Photo function after cleanup: upload 200, fetch `image/png`, `has_photo: true`,
delete 200, fetch 404, directory back to its previous content.

## 6. Tests and builds

- `npm test`: **67 tests, 21 suites, 67 pass, 0 fail, 0 skipped.**
- `npm --prefix client run build`: passes.
- `npm --prefix server run build`: passes.
- `python -m unittest discover -s ai-service/tests`: **5 tests, 5 pass.**
  The harness now enables the `vector` extension in its temporary database.

New tests this pass: oversized assignment file, repeat submission on the same
row, review lock, other-course assignment (GET and submit), another student's
submission file.

Live regression on the demo database: dashboard 0 foreign rows, 0 quizzes and 0
attempts visible, attendance pages 1 and 2 with no overlap, summary 19 attended =
records 19, both PDFs 200 with `no-store`, teacher 403, resources 200, assignment
detail 200, AI status `offline-extractive`.

## 7. AI tutor status

**COMPLETE**: offline extractive provider, course-grounded answers, source
passages, browser verification, honest "passages only" badge and notice, clear
error state when the service is down.

**BLOCKED – EXTERNAL CONFIGURATION**: generated LLM answers need
`OPENAI_API_KEY` in the AI service (optionally `OPENAI_MODEL`,
`OPENAI_BASE_URL`, `LLM_TIMEOUT_SECONDS`). The server uses `AI_SERVICE_URL` and
`AI_SERVICE_KEY`. The names `LLM_API_KEY` and `LLM_MODEL` are not read by the
code and must not be documented as if they were.

## 9. Remaining items

1. **PENDING** – physical-phone QR scan (section 8).
2. **BLOCKED** – live LLM key for generated tutor text.
3. **PARTIAL** – dialogs other than the quiz submit confirmation were not checked
   at all nine widths.
4. Nothing is committed or pushed.
