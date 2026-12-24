import { Router } from 'express';
import type { SessionUser } from '../auth.js';
import { db } from '../db.js';
import { asyncHandler } from '../http.js';
import { authenticate } from '../middleware/auth.js';
import { openSection, readableResourceFilter, sameTerm, scopeFor, teacherScope } from '../services/access.js';
import { setupAttention } from './setup.routes.js';
import { loadSettings } from '../services/settings.js';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate);

async function attendanceRate(studentId: number): Promise<number | null> {
  const row = await db.one<{ eligible: number; attended: number | null }>(
    `SELECT COUNT(a.id) AS eligible,
            SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) AS attended
       FROM enrollments e
       JOIN class_sessions cs ON ${sameTerm('cs', 'e')} AND cs.status = 'completed'
       JOIN attendance a ON a.session_id = cs.id AND a.student_id = e.student_id
      WHERE e.student_id = ? AND e.status = 'active'`,
    [studentId],
  );
  const eligible = row?.eligible ?? 0;
  if (!eligible) return null;
  return Math.round(((row?.attended ?? 0) / eligible) * 1000) / 10;
}

interface OpenWork {
  kind: 'assignment' | 'quiz';
  id: number;
  title: string;
  course_code: string;
  due_at: string;
  marks: number;
  in_progress: boolean;
}

/**
 * Work the student can still do, in the order to do it: a running quiz, then the
 * nearest deadline, then assignments that are already late.
 */
function openWork(studentId: number): Promise<OpenWork[]> {
  return db.all<OpenWork>(
    `SELECT * FROM (
       SELECT 'assignment' AS kind, a.id, a.title, c.code AS course_code, a.due_at,
              a.max_marks AS marks, FALSE AS in_progress
         FROM assignments a
         JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
                           AND e.student_id = ? AND e.status = 'active'
         JOIN courses c ON c.id = a.course_id
        WHERE a.due_at > now() - interval '14 days'
          AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.assignment_id = a.id AND s.student_id = e.student_id)
       UNION ALL
       SELECT 'quiz', q.id, q.title, c.code, COALESCE(run.expires_at, q.end_at), q.total_marks, run.id IS NOT NULL
         FROM quizzes q
         JOIN enrollments e ON e.course_id = q.course_id AND e.section_id = q.section_id
                           AND e.student_id = ? AND e.status = 'active'
         JOIN courses c ON c.id = q.course_id
         LEFT JOIN quiz_attempts run ON run.quiz_id = q.id AND run.student_id = e.student_id
                                    AND run.status = 'in_progress' AND run.expires_at > now()
        WHERE q.is_published AND q.start_at <= now() AND q.end_at > now()
          AND (run.id IS NOT NULL OR NOT EXISTS (
                SELECT 1 FROM quiz_attempts done WHERE done.quiz_id = q.id AND done.student_id = e.student_id))
     ) work
     ORDER BY in_progress DESC, due_at < now(), due_at LIMIT 8`,
    [studentId, studentId],
  );
}

/** Every marked class per course, oldest first, so an absence shows when it happened. */
async function attendanceStrips(studentId: number) {
  const rows = await db.all<{ course_id: number; code: string; title: string; date: string | null; status: string | null }>(
    `SELECT c.id AS course_id, c.code, c.title, m.session_date AS date, m.status
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       LEFT JOIN LATERAL (
         SELECT cs.session_date, cs.start_time, a.status
           FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
          WHERE a.student_id = e.student_id AND ${sameTerm('cs', 'e')} AND cs.status = 'completed'
       ) m ON TRUE
      WHERE e.student_id = ? AND e.status = 'active'
      ORDER BY c.code, m.session_date, m.start_time`,
    [studentId],
  );
  const courses = new Map<number, { course_id: number; code: string; title: string; marks: Array<{ date: string; status: string }> }>();
  for (const { date, status, ...course } of rows) {
    const entry = courses.get(course.course_id) ?? { ...course, marks: [] };
    if (date && status) entry.marks.push({ date, status });
    courses.set(course.course_id, entry);
  }
  return [...courses.values()];
}

function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** What a person who teaches needs today. An HOD who also teaches gets the same part. */
async function teachingDay(user: SessionUser, today: string) {
  const courses = (await teacherScope(user.id)).courseIds;
  const ids = courses.length ? courses : [-1];
  const sections = await db.all<{ section_id: number; course_id: number }>(
    `SELECT fc.section_id, fc.course_id FROM faculty_courses fc JOIN sections s ON s.id = fc.section_id AND s.closed_at IS NULL WHERE fc.teacher_id = ?`,
    [user.id],
  );
  const pendingSubmissions = await db.one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM submissions s
       JOIN assignments a ON a.id = s.assignment_id
      WHERE s.status IN ('submitted','late')
        AND EXISTS (SELECT 1 FROM faculty_courses fc JOIN sections sec ON sec.id = fc.section_id AND ${openSection('sec')}
                     WHERE fc.teacher_id = ? AND fc.course_id = a.course_id AND fc.section_id = a.section_id)`,
    [user.id],
  );
  const corrections = await db.one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM correction_requests q WHERE q.status = 'open'
        AND EXISTS (SELECT 1 FROM faculty_courses f WHERE f.teacher_id = ? AND f.course_id = q.course_id AND f.section_id = q.section_id)`,
    [user.id],
  );
  const todaysClasses = await db.all(
    `SELECT t.*, c.code, c.title, s.name AS section_name
       FROM timetable t JOIN courses c ON c.id = t.course_id JOIN sections s ON s.id = t.section_id
      WHERE t.teacher_id = ? AND t.day_of_week = ? AND s.closed_at IS NULL
      ORDER BY t.start_time`,
    [user.id, new Date().getDay() === 0 ? 7 : new Date().getDay()],
  );
  const sessionsNeedingMarks = await db.all(
    `SELECT cs.id, cs.course_id, cs.section_id, cs.session_date, cs.topic, c.code, s.name AS section_name
       FROM class_sessions cs JOIN courses c ON c.id = cs.course_id JOIN sections s ON s.id = cs.section_id
      WHERE cs.status = 'scheduled' AND cs.session_date <= ? AND s.closed_at IS NULL
        AND EXISTS (SELECT 1 FROM faculty_courses fc WHERE fc.teacher_id = ? AND fc.course_id = cs.course_id AND fc.section_id = cs.section_id)
      ORDER BY cs.session_date DESC LIMIT 5`,
    [today, user.id],
  );
  const drafts = await db.all(
    `SELECT q.id, q.title, q.created_at, c.code FROM ai_quizzes q JOIN courses c ON c.id = q.course_id
      WHERE q.course_id IN (${ids.map(() => '?').join(',')}) AND q.status = 'draft'
      ORDER BY q.created_at DESC LIMIT 5`,
    ids,
  );
  return {
    stats: {
      courses: courses.length,
      classes: sections.length,
      pending_submissions: pendingSubmissions?.n ?? 0,
      draft_quizzes: drafts.length,
      corrections: Number(corrections?.n ?? 0),
    },
    today_classes: todaysClasses,
    sessions_needing_marks: sessionsNeedingMarks,
    drafts,
  };
}

dashboardRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const now = new Date();
    const today = localDate(now);
    // The timetable uses 1 = Monday ... 6 = Saturday; Sunday has no classes.
    const dayOfWeek = now.getDay();

    if (user.role === 'student') {
      const courses = await db.one<{ n: number }>(
        "SELECT COUNT(*) AS n FROM enrollments WHERE student_id = ? AND status = 'active'",
        [user.id],
      );
      const pending = await db.one<{ n: number }>(
        `SELECT COUNT(*) AS n FROM assignments a
           JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
           LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = e.student_id
          WHERE e.student_id = ? AND e.status = 'active' AND s.id IS NULL AND a.due_at >= ?`,
        [user.id, new Date().toISOString()],
      );
      const exams = await db.all(
        `SELECT e.*, c.code, c.title AS course_title FROM exams e
           JOIN courses c ON c.id = e.course_id
           JOIN enrollments en ON en.course_id = e.course_id AND en.section_id = e.section_id
          WHERE en.student_id = ? AND en.status = 'active' AND e.is_published AND e.exam_date >= ?
          ORDER BY e.exam_date, e.start_time LIMIT 5`,
        [user.id, today],
      );
      const upcoming = await db.all(
        `SELECT a.id, a.title, a.due_at, a.max_marks, c.code AS course_code,
                s.status AS submission_status, s.marks
           FROM assignments a
           JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
           JOIN courses c ON c.id = a.course_id
           LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = e.student_id
          WHERE e.student_id = ? AND e.status = 'active'
          ORDER BY a.due_at DESC LIMIT 8`,
        [user.id],
      );
      const readable = readableResourceFilter(user, 'r');
      const resourceCount = await db.one<{ n: number }>(
        `SELECT COUNT(*) AS n FROM resources r
          WHERE r.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ? AND status = 'active')
            AND ${readable.sql}`,
        [user.id, ...readable.params],
      );
      const todayClasses =
        dayOfWeek === 0
          ? []
          : await db.all(
              `SELECT t.id, t.course_id, t.start_time, t.end_time, t.room,
                      c.code, c.title, u.full_name AS teacher_name, s.name AS section_name,
                      cs.id AS session_id, cs.status AS session_status, cs.topic,
                      a.status AS attendance_status
                 FROM timetable t
                 JOIN enrollments e
                   ON e.course_id = t.course_id AND e.section_id = t.section_id
                  AND e.student_id = ? AND e.status = 'active'
                 JOIN courses c ON c.id = t.course_id
                 JOIN users u ON u.id = t.teacher_id
                 JOIN sections s ON s.id = t.section_id
                 LEFT JOIN class_sessions cs
                   ON cs.course_id = t.course_id AND cs.section_id = t.section_id
                  AND cs.session_date = ? AND cs.start_time = t.start_time
                 LEFT JOIN attendance a ON a.session_id = cs.id AND a.student_id = e.student_id
                WHERE t.day_of_week = ?
                ORDER BY t.start_time`,
              [user.id, today, dayOfWeek],
            );
      const currentSemester = await db.one<{ number: number; academic_year: string }>(
        `SELECT sem.number, sem.academic_year FROM enrollments e JOIN semesters sem ON sem.id = e.semester_id
          WHERE e.student_id = ? AND e.status = 'active' ORDER BY sem.number DESC LIMIT 1`,
        [user.id],
      );
      const upcomingQuizzes = await db.all(
        `SELECT q.id, q.title, q.end_at, q.duration_minutes, q.total_marks,
                c.code, a.status AS attempt_status,
                CASE WHEN a.status <> 'in_progress' AND (q.results_released OR q.result_visibility = 'immediate')
                     THEN a.score END AS score
           FROM quizzes q
           JOIN enrollments e ON e.course_id = q.course_id AND e.section_id = q.section_id
                             AND e.student_id = ? AND e.status = 'active'
           JOIN courses c ON c.id = q.course_id
           LEFT JOIN LATERAL (
             SELECT status, score FROM quiz_attempts qa
              WHERE qa.quiz_id = q.id AND qa.student_id = e.student_id
              ORDER BY qa.attempt_no DESC LIMIT 1
           ) a ON TRUE
          WHERE q.is_published = TRUE AND q.end_at >= now()
          ORDER BY q.end_at LIMIT 5`,
        [user.id],
      );
      // The result row must belong to this student. Without this filter the join
      // returned every student's mark for the same examination.
      const recentResults = await db.all(
        `SELECT e.id, e.exam_type, e.exam_date, e.max_marks, er.marks, c.code, c.title
           FROM exam_results er
           JOIN exams e ON e.id = er.exam_id
           JOIN courses c ON c.id = e.course_id
           JOIN enrollments en ON en.course_id = e.course_id AND en.section_id = e.section_id AND en.student_id = ?
          WHERE er.student_id = ? AND e.results_published = TRUE AND er.marks IS NOT NULL
          ORDER BY e.exam_date DESC, e.id DESC LIMIT 5`,
        [user.id, user.id],
      );
      const announcements = await db.all(
        `SELECT an.id, an.title, an.published_at, an.audience, c.code AS course_code
           FROM announcements an
           LEFT JOIN courses c ON c.id = an.course_id
          WHERE (an.audience IN ('all', 'students') AND an.course_id IS NULL)
             OR (an.audience = 'department' AND an.department_id = ?)
             OR (an.audience <> 'faculty' AND an.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ? AND status = 'active'))
          ORDER BY an.pinned DESC, an.published_at DESC LIMIT 5`,
        [user.department_id, user.id],
      );
      res.json({
        role: 'student',
        stats: {
          courses: courses?.n ?? 0,
          attendance_percent: await attendanceRate(user.id),
          pending_assignments: pending?.n ?? 0,
          materials: resourceCount?.n ?? 0,
          upcoming_quizzes: upcomingQuizzes.filter((row) => !row.attempt_status).length,
          announcements: announcements.length,
        },
        upcoming_assignments: upcoming,
        upcoming_exams: exams,
        upcoming_quizzes: upcomingQuizzes,
        recent_results: recentResults,
        announcements,
        today,
        day_of_week: dayOfWeek,
        semester: currentSemester
          ? { number: currentSemester.number, academic_year: currentSemester.academic_year }
          : null,
        today_classes: todayClasses,
        open_work: await openWork(user.id),
        attendance: await attendanceStrips(user.id),
        attendance_required: (await loadSettings()).attendance_warning_percent,
      });
      return;
    }

    if (user.role === 'teacher') {
      res.json({ role: 'teacher', ...(await teachingDay(user, today)) });
      return;
    }

    if (user.role === 'hod') {
      const deptId = user.department_id ?? -1;
      const stats = await db.one<Record<string, number>>(
        `SELECT
           (SELECT COUNT(*) FROM users WHERE role = 'student' AND department_id = ? AND status = 'active') AS students,
           (SELECT COUNT(*) FROM users WHERE role IN ('teacher','hod') AND department_id = ? AND status = 'active') AS faculty,
           (SELECT COUNT(*) FROM courses WHERE department_id = ?) AS courses,
           (SELECT COUNT(*) FROM programmes WHERE department_id = ?) AS programmes`,
        [deptId, deptId, deptId, deptId],
      );
      const attendance = await db.one<{ eligible: number; attended: number | null }>(
        `SELECT COUNT(a.id) AS eligible,
                SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) AS attended
           FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
           JOIN courses c ON c.id = cs.course_id
           JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL
          WHERE cs.status = 'completed' AND c.department_id = ?`,
        [deptId],
      );
      const courses = await db.all(
        `SELECT c.id, c.code, c.title,
                (SELECT COUNT(DISTINCT e.student_id) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') AS students,
                (SELECT string_agg(DISTINCT u.full_name, ',') FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id
                   JOIN sections s ON s.id = fc.section_id AND s.closed_at IS NULL WHERE fc.course_id = c.id AND u.status = 'active') AS teacher
           FROM courses c WHERE c.department_id = ? ORDER BY c.code`,
        [deptId],
      );
      const eligible = attendance?.eligible ?? 0;
      res.json({
        role: 'hod',
        stats: {
          ...(stats ?? {}),
          attendance_percent: eligible
            ? Math.round(((attendance?.attended ?? 0) / eligible) * 1000) / 10
            : null,
        },
        courses,
        teaching: await teachingDay(user, today),
        attention: await setupAttention(user.department_id),
      });
      return;
    }

    const stats = await db.one<Record<string, number>>(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE status = 'active') AS users,
         (SELECT COUNT(*) FROM users WHERE role = 'student' AND status = 'active') AS students,
         (SELECT COUNT(*) FROM users WHERE role IN ('teacher','hod') AND status = 'active') AS faculty,
         (SELECT COUNT(*) FROM courses) AS courses,
         (SELECT COUNT(*) FROM resources WHERE kind = 'notes') AS resources,
         (SELECT COUNT(*) FROM resources WHERE status = 'indexed') AS indexed_resources,
         (SELECT COUNT(*) FROM ai_interactions) AS ai_questions`,
    );
    const recentAudit = await db.all(
      `SELECT l.*, u.full_name AS actor_name FROM audit_logs l
         LEFT JOIN users u ON u.id = l.actor_id ORDER BY l.created_at DESC LIMIT 8`,
    );
    const perDepartment = await db.all(
      `SELECT d.code, COUNT(u.id) AS users FROM departments d
         LEFT JOIN users u ON u.department_id = d.id GROUP BY d.id ORDER BY d.code`,
    );
    res.json({ role: 'admin', stats: stats ?? {}, recent_audit: recentAudit, departments: perDepartment, attention: await setupAttention(null) });
  }),
);
