-- A whole invented college for measuring: 5 branches, 4 years, 200 students in each year of a branch, 4,000 in all, with the
-- records of every earlier semester. For an empty throwaway database that has the schema. Password: Passw0rd!
\set ON_ERROR_STOP on
SET session_replication_role = replica;
SET synchronous_commit = off;
SET work_mem = '256MB';
SELECT setseed(0.42);

INSERT INTO departments (id, code, name) VALUES (1,'CSE','Computer Science and Engineering'),(2,'ECE','Electronics and Communication Engineering'),(3,'EE','Electrical Engineering'),(4,'ME','Mechanical Engineering'),(5,'CE','Civil Engineering');
INSERT INTO programmes (id, code, name, department_id) SELECT id, 'BT-' || code, 'B.Tech ' || name, id FROM departments;
-- Year y of a branch: 1 is the first year, now in semester 1; 4 is the last, now in semester 7.
INSERT INTO batches (id, name, programme_id, start_year, end_year)
SELECT (p.id - 1) * 4 + y, d.code || ' ' || (2027 - y) || '-' || (2031 - y), p.id, 2027 - y, 2031 - y FROM programmes p JOIN departments d ON d.id = p.id, generate_series(1, 4) y;
INSERT INTO semesters (number, academic_year, is_active)
SELECT DISTINCT n, (b.start_year + (n - 1) / 2) || '-' || right((b.start_year + (n - 1) / 2 + 1)::text, 2), FALSE FROM batches b, generate_series(1, 7) n WHERE n <= (2026 - b.start_year) * 2 + 1;
UPDATE semesters SET is_active = TRUE WHERE number = 1 AND academic_year = '2026-27';
INSERT INTO sections (name, programme_id, batch_id, semester_id, closed_at)
SELECT chr(64 + k), b.programme_id, b.id, s.id, CASE WHEN n < (2026 - b.start_year) * 2 + 1 THEN now() - ((((2026 - b.start_year) * 2 + 1 - n) * 180) || ' days')::interval END
  FROM batches b, generate_series(1, 7) n, generate_series(1, 3) k, semesters s
 WHERE n <= (2026 - b.start_year) * 2 + 1 AND s.number = n AND s.academic_year = (b.start_year + (n - 1) / 2) || '-' || right((b.start_year + (n - 1) / 2 + 1)::text, 2);
CREATE TEMP TABLE sec AS SELECT s.id, s.name, s.programme_id, s.batch_id, s.semester_id, sem.number AS n, s.closed_at, b.start_year FROM sections s JOIN semesters sem ON sem.id = s.semester_id JOIN batches b ON b.id = s.batch_id;

INSERT INTO courses (code, title, credits, department_id, semester_number)
SELECT d.code || n || '0' || k, d.code || ' subject ' || n || '.' || k, 3 + k % 2, d.id, n FROM departments d, generate_series(1, 8) n, generate_series(1, 6) k;
INSERT INTO programme_courses (programme_id, course_id, semester_number, kind) SELECT department_id, id, semester_number, 'compulsory' FROM courses;

-- bcrypt of the password above
\set hash '\'$2a$10$vqslm.cdMHqy5TZMnCweQezfy0YXcP8alybIjWYQIKwaPOoPEKama\''
INSERT INTO users (full_name, email, institutional_id, password_hash, role) VALUES ('Admin One', 'admin@college.test', 'ADM-1', :hash, 'admin'), ('Admin Two', 'admin2@college.test', 'ADM-2', :hash, 'admin');
INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id) SELECT 'Head of ' || code, 'hod' || id || '@college.test', 'HOD-' || id, :hash, 'hod', id FROM departments;
INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id) SELECT 'Teacher ' || d.code || ' ' || k, 't' || d.id || '-' || k || '@college.test', 'EMP-' || d.id || '-' || k, :hash, 'teacher', d.id FROM departments d, generate_series(1, 24) k;
INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id, programme_id, batch_id, semester_id, section_id)
SELECT (ARRAY['Aarav','Diya','Kabir','Meera','Rohan','Sneha','Vikram','Ananya','Imran','Priya'])[1 + k % 10] || ' ' || (ARRAY['Das','Sen','Roy','Khan','Paul','Ghosh','Dutta','Nair','Singh','Bose'])[1 + (k / 10) % 10] || ' ' || k,
       's' || b.id || '-' || k || '@college.test', 'STU-' || b.id || '-' || k, :hash, 'student', b.programme_id, b.programme_id, b.id, s.semester_id, s.id
  FROM batches b, generate_series(1, 200) k, sec s WHERE s.batch_id = b.id AND s.closed_at IS NULL AND s.name = chr(65 + k % 3);

INSERT INTO classes (section_id, course_id, kind) SELECT s.id, c.id, 'compulsory' FROM sec s JOIN courses c ON c.department_id = s.programme_id AND c.semester_number = s.n;
INSERT INTO faculty_courses (teacher_id, course_id, section_id, semester_id)
SELECT t.id, c.id, s.id, s.semester_id FROM sec s JOIN courses c ON c.department_id = s.programme_id AND c.semester_number = s.n
  JOIN users t ON t.institutional_id = 'EMP-' || s.programme_id || '-' || (1 + (s.id * 6 + c.id) % 24);
CREATE TEMP TABLE cls AS SELECT f.*, s.closed_at, s.start_year, s.n, row_number() OVER (PARTITION BY f.section_id ORDER BY f.course_id) - 1 AS place FROM faculty_courses f JOIN sec s ON s.id = f.section_id;

INSERT INTO enrollments (student_id, course_id, section_id, semester_id, status, decided_by)
SELECT u.id, k.course_id, k.section_id, k.semester_id, CASE WHEN k.closed_at IS NULL THEN 'active' ELSE 'completed' END, 'rule'
  FROM users u JOIN sec now_ ON now_.id = u.section_id JOIN sec s ON s.batch_id = u.batch_id AND s.name = now_.name JOIN cls k ON k.section_id = s.id;
CREATE TEMP TABLE enr AS SELECT student_id, course_id, section_id FROM enrollments;
CREATE INDEX ON enr(section_id, course_id); ANALYZE enr; ANALYZE cls;

INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room)
SELECT section_id, course_id, teacher_id, semester_id, d, to_char(9 + (place + d) % 6, 'FM00') || ':00', to_char(10 + (place + d) % 6, 'FM00') || ':00', 'R-' || section_id FROM cls, generate_series(1, 6) d WHERE closed_at IS NULL;
INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic, status)
SELECT course_id, section_id, teacher_id, to_char(COALESCE(closed_at, now()) - ((k * 2 + 1) || ' days')::interval, 'YYYY-MM-DD'), to_char(9 + place, 'FM00') || ':00', 'Lecture ' || (41 - k), 'completed' FROM cls, generate_series(1, 40) k;
INSERT INTO attendance (session_id, student_id, status, marked_by, marked_at)
SELECT cs.id, e.student_id, (ARRAY['present','present','present','present','present','present','late','absent','absent','excused'])[1 + floor(random() * 10)::int], cs.teacher_id, cs.session_date::timestamptz + interval '10 hours'
  FROM class_sessions cs JOIN enr e ON e.section_id = cs.section_id AND e.course_id = cs.course_id;

INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks)
SELECT course_id, section_id, teacher_id, 'Assignment ' || k, 'Write one page.', COALESCE(closed_at, now() + interval '20 days') - ((k * 12) || ' days')::interval, 20 FROM cls, generate_series(1, 4) k;
INSERT INTO submissions (assignment_id, student_id, note, submitted_at, status, marks, feedback, graded_by, graded_at)
SELECT a.id, e.student_id, 'My answer.', a.due_at - interval '1 day', 'reviewed', 8 + floor(random() * 12), 'Good.', a.teacher_id, a.due_at FROM assignments a JOIN enr e ON e.section_id = a.section_id AND e.course_id = a.course_id WHERE a.due_at < now() AND random() < 0.9;
INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, duration_minutes, room, published_by, max_marks, results_published)
SELECT course_id, section_id, semester_id, CASE k WHEN 1 THEN 'internal' ELSE 'end_semester' END, to_char(COALESCE(closed_at, now() + interval '30 days') - ((40 - k * 18) || ' days')::interval, 'YYYY-MM-DD'), '10:00', 120, 'Hall', teacher_id, 100, NOT (closed_at IS NULL AND k = 2) FROM cls, generate_series(1, 2) k;
INSERT INTO exam_results (exam_id, student_id, marks, graded_by, graded_at) SELECT x.id, e.student_id, 30 + floor(random() * 70), x.published_by, now() FROM exams x JOIN enr e ON e.section_id = x.section_id AND e.course_id = x.course_id WHERE x.results_published;

INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, start_at, end_at, is_published, results_released, total_marks)
SELECT course_id, section_id, semester_id, teacher_id, 'Quiz ' || k, COALESCE(closed_at, now()) - ((k * 15 + 1) || ' days')::interval, COALESCE(closed_at, now()) - ((k * 15) || ' days')::interval, TRUE, TRUE, 10 FROM cls, generate_series(1, 2) k;
INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position)
SELECT q.id, 'mcq', 'Question ' || q.id || '.' || k, '[{"key":"a","text":"One"},{"key":"b","text":"Two"},{"key":"c","text":"Three"},{"key":"d","text":"Four"}]', '["b"]', 1, k FROM quizzes q, generate_series(1, 10) k;
INSERT INTO quiz_attempts (quiz_id, student_id, started_at, expires_at, submitted_at, status, score, max_marks)
SELECT q.id, e.student_id, q.start_at, q.end_at, q.end_at, 'evaluated', floor(random() * 11), 10 FROM quizzes q JOIN enr e ON e.section_id = q.section_id AND e.course_id = q.course_id;
INSERT INTO quiz_answers (attempt_id, question_id, answer, awarded_marks, is_correct)
SELECT a.id, qq.id, CASE WHEN qq.position < a.score + 1 THEN '["b"]'::jsonb ELSE '["a"]'::jsonb END, CASE WHEN qq.position < a.score + 1 THEN 1 ELSE 0 END, qq.position < a.score + 1 FROM quiz_attempts a JOIN quiz_questions qq ON qq.quiz_id = a.quiz_id;

INSERT INTO resources (course_id, uploader_id, title, description, file_name, mime_type, size_bytes, text_content, audience, status)
SELECT c.id, (SELECT teacher_id FROM cls WHERE course_id = c.id LIMIT 1), c.title || ', unit ' || k, '', c.code || '-' || k || '.txt', 'text/plain', 4000, repeat('Unit ' || k || ' of ' || c.title || ' explains idea' || (c.id * 7 + k) || ' with examples and exercises. ', 60), 'students', 'indexed' FROM courses c, generate_series(1, 5) k WHERE EXISTS (SELECT 1 FROM cls WHERE course_id = c.id);
INSERT INTO notifications (user_id, type, title, body, link, dedupe_key, read_at, created_at)
SELECT u.id, 'announcement', 'Notice ' || k, 'Text', '/announcements', 'n' || k, CASE WHEN k > 3 THEN now() END, now() - (k || ' days')::interval FROM users u, generate_series(1, 60) k;
INSERT INTO announcements (author_id, title, body, audience, published_at) SELECT 1, 'Notice ' || k, 'Text of notice ' || k, 'all', now() - (k || ' days')::interval FROM generate_series(1, 300) k;
INSERT INTO audit_logs (actor_id, action, target_type, target_id, summary, created_at) SELECT 1 + floor(random() * 4100)::int, 'login', 'user', '1', 'User signed in', now() - (random() * 700 || ' days')::interval FROM generate_series(1, 400000);
RESET session_replication_role;
VACUUM ANALYZE;
SELECT (SELECT count(*) FROM users WHERE role = 'student') AS students, (SELECT count(*) FROM sections WHERE closed_at IS NULL) AS open_sections, (SELECT count(*) FROM classes) AS classes, (SELECT count(*) FROM attendance) AS attendance, (SELECT count(*) FROM quiz_answers) AS quiz_answers, pg_size_pretty(pg_database_size(current_database())) AS size;
