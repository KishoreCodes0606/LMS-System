import { Router } from 'express';
import { db } from '../db.js';
import { asyncHandler, HttpError } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, classReach, sameTerm } from '../services/access.js';

export const reportsRouter = Router();
reportsRouter.use(authenticate);

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const escape = (value: unknown): string => {
    const raw = value === null || value === undefined ? '' : String(value);
    // A spreadsheet runs a cell that starts like this. An apostrophe keeps it a text.
    const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers.join(','), ...rows.map((row) => headers.map((h) => escape(row[h])).join(','))].join('\n');
}

function sendCsv(
  res: Parameters<Parameters<typeof asyncHandler>[0]>[1],
  filename: string,
  rows: Array<Record<string, unknown>>,
) {
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${filename}"`);
  res.send(toCsv(rows));
}

reportsRouter.get(
  '/attendancereport',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (req.user!.role === 'student' || !(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'Not allowed for this course');
    const reach = classReach(req.user!, 'e');
    const sectionId = Number(req.query.section_id) || null;
    const rows = await db.all(
      `SELECT u.institutional_id AS roll_number, u.full_name AS student, c.code AS course, s.name AS section,
              COUNT(a.id) AS sessions_marked,
              SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status = 'excused' THEN 1 ELSE 0 END) AS excused,
              ROUND(CASE WHEN COUNT(a.id) > 0
                THEN (SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) * 100.0) / COUNT(a.id)
                ELSE NULL END, 1) AS percent
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         JOIN courses c ON c.id = e.course_id
         JOIN sections s ON s.id = e.section_id
         LEFT JOIN (attendance a JOIN class_sessions cs ON cs.id = a.session_id AND cs.status = 'completed')
                ON a.student_id = u.id AND ${sameTerm('cs', 'e')}
        WHERE e.course_id = ? AND (?::int IS NULL OR e.section_id = ?::int) AND e.status = 'active' AND ${reach.sql}
        GROUP BY e.id, u.institutional_id, u.full_name, c.code, s.name
        ORDER BY u.full_name`,
      [courseId, sectionId, sectionId, ...reach.params],
    );
    audit(req.user!.id, 'export', 'report', courseId, 'attendance csv');
    sendCsv(res, `attendance-course-${courseId}.csv`, rows);
  }),
);

reportsRouter.get(
  '/course-report',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (req.user!.role === 'student' || !(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'Not allowed for this course');
    const reach = classReach(req.user!, 'e');
    const rows = await db.all(
      `SELECT u.institutional_id AS roll_number, u.full_name AS student,
              (SELECT COUNT(*) FROM assignments a2 WHERE ${sameTerm('a2', 'e')} AND (a2.section_id = e.section_id OR EXISTS (
                 SELECT 1 FROM submissions own WHERE own.assignment_id = a2.id AND own.student_id = u.id))) AS assignments,
              (SELECT COUNT(*) FROM submissions s JOIN assignments a2 ON a2.id = s.assignment_id
                WHERE s.student_id = u.id AND ${sameTerm('a2', 'e')}) AS submitted,
              (SELECT ROUND(AVG(s.marks)::numeric, 1) FROM submissions s JOIN assignments a2 ON a2.id = s.assignment_id
                WHERE s.student_id = u.id AND ${sameTerm('a2', 'e')} AND s.marks IS NOT NULL) AS average_marks
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
        WHERE e.course_id = ? AND e.status = 'active' AND ${reach.sql}
        ORDER BY u.full_name`,
      [courseId, ...reach.params],
    );
    audit(req.user!.id, 'export', 'report', courseId, 'course csv');
    sendCsv(res, `course-${courseId}-progress.csv`, rows);
  }),
);

reportsRouter.get(
  '/department-report',
  requireRole('hod', 'admin'),
  asyncHandler(async (req, res) => {
    const departmentId = req.user!.role === 'hod' ? req.user!.department_id : Number(req.query.department_id) || null;
    if (!departmentId) throw new HttpError(400, 'department_id is required');
    const rows = await db.all(
      `SELECT c.code AS course, c.title, c.semester_number, d.code AS department,
              (SELECT COUNT(DISTINCT e.student_id) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') AS students,
              (SELECT string_agg(DISTINCT u.full_name, ',') FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id JOIN sections s ON s.id = fc.section_id AND s.closed_at IS NULL WHERE fc.course_id = c.id) AS faculty,
              (SELECT COUNT(*) FROM assignments a JOIN sections s ON s.id = a.section_id AND s.closed_at IS NULL WHERE a.course_id = c.id) AS assignments,
              (SELECT COUNT(*) FROM resources r WHERE r.course_id = c.id) AS resources,
              ROUND(CASE WHEN (SELECT COUNT(a.id) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL WHERE cs.course_id = c.id AND cs.status = 'completed') > 0
                THEN (SELECT SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL WHERE cs.course_id = c.id AND cs.status = 'completed') * 100.0
                     / (SELECT COUNT(a.id) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL WHERE cs.course_id = c.id AND cs.status = 'completed')
                ELSE NULL END, 1) AS attendance_percent
         FROM courses c JOIN departments d ON d.id = c.department_id
        WHERE c.department_id = ? ORDER BY c.semester_number, c.code`,
      [departmentId],
    );
    audit(req.user!.id, 'export', 'report', departmentId, 'department csv');
    sendCsv(res, `department-${departmentId}.csv`, rows);
  }),
);

/** Student's own academic history. */
reportsRouter.get(
  '/my-history',
  asyncHandler(async (req, res) => {
    const studentId = req.user!.role === 'student' ? req.user!.id : Number(req.query.student_id);
    if (!studentId) throw new HttpError(400, 'student_id is required');
    if (req.user!.role !== 'student' && req.user!.role !== 'admin') {
      throw new HttpError(403, 'Not allowed');
    }
    const courses = await db.all(
      `SELECT c.code, c.title, c.credits, sem.number AS semester, sem.academic_year,
              e.status,
              (SELECT ROUND((100.0 * SUM(sub.marks) / NULLIF(SUM(a.max_marks), 0))::numeric, 1) FROM submissions sub
                 JOIN assignments a ON a.id = sub.assignment_id
                WHERE sub.student_id = e.student_id AND ${sameTerm('a', 'e')} AND sub.marks IS NOT NULL) AS marks_percent,
              (SELECT COUNT(a.id) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
                WHERE a.student_id = e.student_id AND ${sameTerm('cs', 'e')} AND cs.status = 'completed') AS sessions
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         JOIN sections s ON s.id = e.section_id
         JOIN semesters sem ON sem.id = e.semester_id
        WHERE e.student_id = ? AND (e.status <> 'dropped' OR NOT EXISTS (
                SELECT 1 FROM enrollments k WHERE k.student_id = e.student_id AND k.course_id = e.course_id
                   AND k.semester_id = e.semester_id AND k.status <> 'dropped'))
        ORDER BY sem.number, c.code`,
      [studentId],
    );
    res.json({ history: courses });
  }),
);

reportsRouter.get(
  '/audit-log',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const action = typeof req.query.action === 'string' && req.query.action ? req.query.action : null;
    const targetType = typeof req.query.target_type === 'string' && req.query.target_type ? req.query.target_type : null;
    const q = typeof req.query.q === 'string' && req.query.q.trim() ? `%${req.query.q.trim()}%` : null;
    const filters: string[] = [];
    const params: Array<string | number> = [];
    if (action) {
      filters.push('l.action = ?');
      params.push(action);
    }
    if (targetType) {
      filters.push('l.target_type = ?');
      params.push(targetType);
    }
    if (q) {
      filters.push('(u.full_name ILIKE ? OR l.summary ILIKE ? OR l.target_id = ?)');
      params.push(q, q, String(req.query.q).trim());
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const rows = await db.all(
      `SELECT l.id, l.action, l.target_type, l.target_id, l.summary, l.created_at, u.full_name AS actor
         FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_id
         ${where}
        ORDER BY l.created_at DESC LIMIT ?`,
      [...params, limit],
    );
    res.json({ logs: rows });
  }),
);

reportsRouter.get(
  '/overview',
  requireRole('admin', 'hod'),
  asyncHandler(async (req, res) => {
    const departmentId = req.user!.role === 'hod' ? req.user!.department_id : null;
    const rows = await db.all<{ code: string; title: string; marked: number; attended: number | null }>(
      `SELECT c.code, c.title,
              (SELECT COUNT(a.id) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
                JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL WHERE cs.course_id = c.id AND cs.status = 'completed') AS marked,
              (SELECT SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) FROM attendance a
                JOIN class_sessions cs ON cs.id = a.session_id JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL WHERE cs.course_id = c.id AND cs.status = 'completed') AS attended
         FROM courses c WHERE (?::int IS NULL OR c.department_id = ?::int)
        ORDER BY c.code`,
      [departmentId, departmentId],
    );
    res.json({
      attendance_by_course: rows.map((r) => ({
        course: r.code,
        title: r.title,
        percent: r.marked ? Math.round(((r.attended ?? 0) / r.marked) * 1000) / 10 : null,
      })),
    });
  }),
);
