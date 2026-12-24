# REST API

All paths start with `/api`. Every route except `/auth/login` and `/health` needs `Authorization: Bearer <token>`. An error is
`{ "error": "message" }` with status 400 (input), 401 (sign in again), 403 (not allowed), 404, 409 (not possible now) or 429 (wait).

The second column says who may call a route. "In reach" means the classes a person teaches, and for a HOD also those of the own
department. The server checks this for every request (`server/src/services/access.ts`). While somebody still has a password that
another person chose, only `/auth/me`, `/auth/change-password` and `/settings` answer.

`GET /health` says that the API runs and whether the demo data is loaded.

## Sign in

| Route | Who | What |
| --- | --- | --- |
| `POST /auth/login` | public | Email and password. Returns the token and the user. Eight wrong passwords in 15 minutes make that device wait for that account |
| `GET /auth/me` | any | Who is signed in, with academic labels |
| `POST /auth/change-password` | any | Choose an own password. Other devices are signed out |
| `GET /settings` | any | Name of the institution and academic defaults |
| `PUT /settings` | admin | Change them |

## Academic frame

| Route | Who | What |
| --- | --- | --- |
| `GET /catalog` | any | Departments, programmes, batches, semesters, sections and courses |
| `POST /departments` | admin | Add |
| `PUT /departments/:id` | admin | Change |
| `DELETE /departments/:id` | admin | Delete, only while nothing uses it |
| `POST /programmes` | admin | Add |
| `PUT /programmes/:id` | admin | Change |
| `DELETE /programmes/:id` | admin | Delete, only while nothing uses it |
| `POST /batches` | admin | Add |
| `PUT /batches/:id` | admin | Change |
| `DELETE /batches/:id` | admin | Delete, only while nothing uses it |
| `POST /semesters` | admin | Add |
| `PUT /semesters/:id` | admin | Change |
| `DELETE /semesters/:id` | admin | Delete, only while nothing uses it |
| `POST /sections` | admin | Add |
| `PUT /sections/:id` | admin | Change |
| `DELETE /sections/:id` | admin | Delete, only while nothing uses it |
| `POST /courses` | HOD of the department, admin | Add a subject |
| `PUT /courses/:id` | HOD of the department, admin | Change it |
| `DELETE /courses/:id` | HOD of the department, admin | Delete it, only while nothing uses it |

## Class setup

| Route | Who | What |
| --- | --- | --- |
| `GET /setup` | hod, admin | Every section in reach, and what is still missing |
| `GET /programmes/:id/plan` | hod, admin | Subjects of a programme for each semester |
| `PUT /programmes/:id/plan` | HOD of the programme, admin | Change the plan |
| `GET /sections/:id/setup` | hod, admin | One section: subjects, teachers, students and timetable |
| `POST /sections/:id/copy-subjects` | HOD of the programme, admin | Take the subjects from the plan |
| `PUT /sections/:id/classes/:courseId` | HOD of the programme, admin | Run a subject in the section, or make it an elective |
| `DELETE /sections/:id/classes/:courseId` | HOD of the programme, admin | Take a subject out, only while it has no records |
| `PUT /sections/:id/classes/:courseId/teachers` | HOD of the programme, admin | Who teaches the class |
| `POST /sections/:id/students` | HOD of the programme, admin | A pasted list of students, first as a preview |
| `PUT /students/:id/section` | HOD of the programme, admin | Move a student. Earlier marks and attendance stay |
| `GET /students/:id/subjects` | hod, admin | What a student takes, dropped, or could add |
| `GET /enrollments` | staff in reach | Students of a class |
| `POST /enrollments` | HOD of the programme, admin | Add an elective or a repeated subject |
| `DELETE /enrollments/:id` | HOD of the programme, admin | Drop a subject |
| `GET /timetable` | any | Own weekly slots |
| `POST /timetable` | HOD of the programme, admin | Add a slot. A clash is named |
| `PUT /timetable/:id` | HOD of the programme, admin | Change a slot |
| `DELETE /timetable/:id` | HOD of the programme, admin | Remove a slot |
| `POST /timetable/:id/class` | class teacher, admin | Start or cancel the class of a slot on a date |
| `GET /my-classes` | staff | Running classes a person may open, and what they may do in each |

## End of a semester

| Route | Who | What |
| --- | --- | --- |
| `GET /batches/:id/move` | admin | What a move would do, and what stands in the way |
| `POST /batches/:id/move` | admin | Finish the semester and move the batch |
| `POST /semester-moves/:id/undo` | admin | Take the move back, until the new semester has records |
| `POST /sections/:id/reopen` | admin | Allow corrections in a finished section for up to 14 days, with a reason |
| `DELETE /sections/:id/reopen` | admin | Close it again |
| `GET /history` | any | Finished classes: own ones, or those in reach |
| `GET /history/:sectionId/:courseId` | any with access | One finished class. A student sees the own row |

## People

| Route | Who | What |
| --- | --- | --- |
| `GET /users` | staff | People in reach |
| `POST /users` | admin | Add an account. Its password works once, to choose an own one |
| `PATCH /users/:id` | admin | Name, status, role and place |
| `POST /users/:id/reset-password` | admin | A new first password |
| `GET /users/directory/students` | staff | Search students |
| `GET /users/directory/teachers` | hod, admin | Search teachers |
| `PATCH /users/me` | any | Own contact details |
| `GET /users/me/photo` | any | Own photo |
| `POST /users/me/photo` | any | Add or replace it |
| `DELETE /users/me/photo` | any | Remove it |

## Courses and materials

| Route | Who | What |
| --- | --- | --- |
| `GET /courses` | any | Own courses |
| `GET /courses/:id` | any with access | One course and its teachers |
| `GET /courses/:id/roster` | staff in reach | Students with attendance |
| `GET /courses/:id/summary` | any with access | Classes, assignments and materials |
| `GET /resources` | any with access | Notes and past papers of `course_id` |
| `GET /resources/:id` | any with access | One material with its text |
| `POST /resources` | course teachers, HOD, admin | Add a file or text. `kind` is `notes` or `past_paper`, and a paper needs `exam_year` |
| `PATCH /resources/:id` | course teachers, HOD, admin | Title, description and readers |
| `POST /resources/:id/reindex` | course teachers, HOD, admin | Prepare a note for the tutor again |
| `GET /resources/:id/download` | any with access | The original file |
| `DELETE /resources/:id` | course teachers, HOD, admin | Delete it, also from the tutor |
| `GET /search` | any | Search inside the notes and past papers one may read, with `q` |

## Course map

| Route | Who | What |
| --- | --- | --- |
| `GET /courses/:id/map` | any with access | The published map. Students get their own state of each concept, staff also the draft |
| `PUT /courses/:id/map/draft` | course teachers, HOD, admin | Save the draft |
| `DELETE /courses/:id/map/draft` | course teachers, HOD, admin | Throw it away |
| `POST /courses/:id/map/from-notes` | course teachers, HOD, admin | Units and concepts from the headings of notes. Nothing is saved |
| `POST /courses/:id/map/approve` | course teachers, HOD, admin | Publish the draft |
| `GET /courses/:id/map/questions` | course teachers, HOD, admin | Questions and their concepts |
| `PUT /practice-questions/:id/concepts` | course teachers, HOD, admin | Say which concepts a question tests |

## Attendance

| Route | Who | What |
| --- | --- | --- |
| `GET /sessions` | any with access | Classes of a course |
| `POST /sessions` | class teacher, admin | Add a class |
| `GET /sessions/:id/roster` | class teacher, admin | Students with their marks |
| `PUT /sessions/:id` | class teacher, admin | Save attendance, topic and state |
| `GET /attendance/register` | class teacher, admin | The register of a class |
| `GET /attendance/class-history` | staff in reach | Attendance class by class |
| `GET /attendance/me` | student | Own attendance by course |
| `GET /attendance/me/records` | student | Own records, page by page |
| `GET /attendance/me/pdf` | student | Own attendance as a PDF |
| `POST /attendance-sessions` | class teacher, admin | Open a QR check-in |
| `GET /attendance-sessions` | class teacher, admin | Check-ins |
| `GET /attendance-sessions/:id` | class teacher, admin | One check-in and who is in |
| `POST /attendance-sessions/:id/token` | class teacher, admin | The next code |
| `POST /attendance-sessions/:id/close` | class teacher, admin | Close it and mark the others absent |
| `POST /attendance/check-in` | student | Check in with a code |

## Assignments

| Route | Who | What |
| --- | --- | --- |
| `GET /assignments` | any | Own assignments |
| `POST /assignments` | class teacher, admin | Set work |
| `GET /assignments/:id` | any with access | One assignment. Teachers also get the hand-ins |
| `PUT /assignments/:id` | class teacher, admin | Change it |
| `DELETE /assignments/:id` | class teacher, admin | Delete it, only while nothing is handed in |
| `POST /assignments/:id/submit` | student | Hand in a file or text |
| `GET /assignments/submissions/:id/file` | its student, class teacher, admin | The file |
| `GET /assignments/submissions/:id/work` | class teacher, admin | The text of the work, for marking |
| `POST /assignments/submissions/:id/suggestions` | class teacher, admin | Comments to choose from, by the local model. Nothing is saved |
| `POST /assignments/submissions/:id/grade` | class teacher, admin | Mark and feedback |

## Quizzes

| Route | Who | What |
| --- | --- | --- |
| `GET /quizzes` | any | Own quizzes |
| `POST /quizzes` | class teacher, admin | A new quiz |
| `GET /quizzes/:id` | any with access | One quiz. Questions come after the start, marks and comments after the release |
| `PUT /quizzes/:id` | class teacher, admin | Settings, publish and release |
| `DELETE /quizzes/:id` | class teacher, admin | Delete it |
| `POST /quizzes/:id/questions` | class teacher, admin | Add a question |
| `PUT /quiz-questions/:id` | class teacher, admin | Change it, until somebody answered |
| `DELETE /quiz-questions/:id` | class teacher, admin | Delete it |
| `POST /quizzes/:id/attempts` | student | Start |
| `GET /quiz-attempts/:id` | student | Own attempt |
| `PUT /quiz-attempts/:id` | student | Save answers |
| `POST /quiz-attempts/:id/submit` | student | Hand in |
| `GET /quizzes/:id/attempts` | class teacher, admin | Who took it |
| `GET /quiz-attempts/:id/detail` | staff in reach | One attempt with its answers |
| `POST /quiz-attempts/:id/suggestions` | class teacher, admin | Comments to choose from for one written answer. Nothing is saved |
| `POST /quiz-attempts/:id/evaluate` | class teacher, admin | Marks and comments |
| `GET /quizzes/:id/analytics` | staff in reach | How each question did |

## Examinations and results

| Route | Who | What |
| --- | --- | --- |
| `GET /exams` | any | Own schedule |
| `POST /exams` | class teacher, admin | Add an examination |
| `PUT /exams/:id` | class teacher, admin | Change or publish it |
| `DELETE /exams/:id` | class teacher, admin | Delete it, only without marks |
| `GET /exams/:id/results` | class teacher, admin | Marks |
| `PUT /exams/:id/results` | class teacher, admin | Save marks and publish them |
| `GET /results/me` | student | Own result sheet |
| `GET /results/me/pdf` | student | The same as a PDF |
| `GET /results/student/:id` | HOD of the student, admin | The sheet of a student |

## Corrections

| Route | Who | What |
| --- | --- | --- |
| `GET /corrections` | any | Own requests, or those of the classes one teaches |
| `POST /corrections` | student | Say that an attendance record or a published mark is wrong |
| `DELETE /corrections/:id` | student | Take a request back |
| `POST /corrections/:id/decide` | class teacher, admin | Change the record, or keep it and say why |

## Practice, focus and class questions

| Route | Who | What |
| --- | --- | --- |
| `GET /practice/today` | student | Questions due today, or of one concept |
| `POST /practice/questions/:id/answer` | student | Answer one. Only the student sees how it went |
| `POST /focus` | student | Start a focus session |
| `PATCH /focus/:id` | student | End it |
| `GET /focus/summary` | student | Own focus time |
| `DELETE /focus` | student | Delete own focus history |
| `GET /polls/questions` | course teachers, HOD, admin | Questions that can be asked |
| `POST /polls` | class teacher, admin | Ask one |
| `GET /polls` | staff in reach | Questions asked before |
| `GET /polls/live` | student | The question on now |
| `GET /polls/screen` | staff in reach | The view for the projector |
| `GET /polls/:id` | class teacher, admin | One question with counts, never names |
| `PUT /polls/:id/answer` | student | Answer it |
| `POST /polls/:id/close` | class teacher, admin | Stop answers |
| `POST /polls/:id/reveal` | class teacher, admin | Show the right answer |
| `POST /polls/:id/again` | class teacher, admin | Ask it again |

## Tutor and drafts

| Route | Who | What |
| --- | --- | --- |
| `GET /ai/status` | any | Whether the AI service and the local model run |
| `POST /ai/tutor` | any with access | An answer from the notes one may read, with quotes |
| `GET /ai/tutor/history` | any | Own questions |
| `POST /ai/summarize` | any with access | A summary by section. The first one is kept |
| `POST /ai/quiz` | course teachers, HOD, admin | Draft questions about a concept or a material |
| `GET /ai/quizzes` | staff | Drafts |
| `POST /ai/quizzes/:id/decide` | course teachers, HOD, admin | Keep, correct or leave out each question |
| `POST /ai/quizzes/:id/review` | course teachers, HOD, admin | Decide about a whole draft |
| `POST /ai/insights` | staff in reach | A few sentences about the numbers of a course |

## Notices, dashboards and reports

| Route | Who | What |
| --- | --- | --- |
| `GET /announcements` | any | Notices for oneself |
| `POST /announcements` | staff | Write one |
| `PUT /announcements/:id` | author, admin | Change it |
| `DELETE /announcements/:id` | author, admin | Delete it |
| `GET /notifications` | any | Own notifications |
| `GET /notifications/summary` | any | How many are new |
| `POST /notifications/read-all` | any | Mark all as read |
| `POST /notifications/:id/read` | any | Mark one as read |
| `GET /dashboard` | any | The first page of each role |
| `GET /student/calendar` | student | Everything with a date |
| `GET /insights/me` | student | Own numbers and rule-based advice |
| `GET /reports/overview` | hod, admin | Attendance by course |
| `GET /reports/attendancereport` | staff in reach | Attendance as CSV |
| `GET /reports/course-report` | staff in reach | Course as CSV |
| `GET /reports/department-report` | hod, admin | Department as CSV |
| `GET /reports/my-history` | student | Own earlier courses |
| `GET /reports/audit-log` | admin | Who changed what |

## AI service

Listens on this computer only and needs the `x-ai-key` header. The browser never calls it.

| Route | What |
| --- | --- |
| `GET /health` | State of the models and number of passages |
| `POST /ingest` | Cut a note into passages and store them |
| `POST /documents/delete` | Delete the passages of a note |
| `POST /tutor/ask` | Answer from the allowed notes |
| `POST /summarize` | Summary by section |
| `POST /questions/draft` | Draft and check multiple-choice questions |
| `POST /feedback/suggest` | Comments on student work, local model only |
| `POST /insights` | Sentences about course numbers |
