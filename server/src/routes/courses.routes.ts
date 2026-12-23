import { Router } from 'express';
import { db } from '../db.js';
import { asyncHandler, HttpError, intParam } from '../http.js';
import { authenticate } from '../middleware/auth.js';
import { canAccessCourse, canManageCourse, readableResourceFilter, scopeFor, teacherScope } from '../services/access.js';

export const coursesRouter = Router();
coursesRouter.use(authenticate);

interface CourseRow {
  id: number;
  code: string;
  title: string;
  description: string | null;
  credits: number;
  semester_number: number;
  department_id: number;
  department_code: string;
  teachers: string | null;
  section_names: string | null;
}

async function courseListFor(userId: number, role: string, departmentId: number | null): Promise<CourseRow[]> {
  const base = `SELECT c.*, d.code AS department_code,
      (SELECT string_agg(DISTINCT u.full_name, ',') FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id WHERE fc.course_id = c.id) AS teachers,
      (SELECT string_agg(DISTINCT s.name, ',') FROM faculty_courses fc JOIN sections s ON s.id = fc.section_id WHERE fc.course_id = c.id) AS section_names
    FROM courses c JOIN departments d ON d.id = c.department_id`;

  if (role === 'admin') {
    return db.all<CourseRow>(`${base} ORDER BY c.semester_number, c.code`);
  }
  if (role === 'hod') {
    return db.all<CourseRow>(`${base} WHERE c.department_id = ? ORDER BY c.semester_number, c.code`, [departmentId]);
  }
  if (role === 'teacher') {
    const ids = (await teacherScope(userId)).courseIds;
    if (!ids.length) return [];
    return db.all<CourseRow>(
      `${base} WHERE c.id IN (${ids.map(() => '?').join(',')}) ORDER BY c.semester_number, c.code`,
      ids,
    );
  }
  const ids = (await scopeFor({ id: userId, role: 'student' } as never)).courseIds;
  if (!ids.length) return [];
  return db.all<CourseRow>(
    `${base} WHERE c.id IN (${ids.map(() => '?').join(',')}) ORDER BY c.semester_number, c.code`,
    ids,
  );
}

coursesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const courses = await courseListFor(req.user!.id, req.user!.role, req.user!.department_id);
    const attendanceByCourse = new Map(
      (req.user!.role === 'student'
        ? await db.all<{ course_id: number; eligible: number; attended: number }>(
            `SELECT cs.course_id, COUNT(a.id) AS eligible,
                    SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) AS attended
               FROM attendance a
               JOIN class_sessions cs ON cs.id = a.session_id
              WHERE a.student_id = ? AND cs.status = 'completed' GROUP BY cs.course_id`,
            [req.user!.id],
          )
        : []
      ).map((row) => [row.course_id, row]),
    );
    const enriched = [];
    for (const c of courses) {
      const teachers = c.teachers ? String(c.teachers).split(',') : [];
      const sections = c.section_names ? String(c.section_names).split(',') : [];
      let attendance: { percent: number | null; present: number; eligible: number } | null = null;
      if (req.user!.role === 'student') {
        const stat = attendanceByCourse.get(c.id);
        const eligible = stat?.eligible ?? 0;
        const attended = stat?.attended ?? 0;
        attendance = {
          eligible,
          present: attended,
          percent: eligible ? Math.round((attended / eligible) * 1000) / 10 : null,
        };
      }
      enriched.push({ ...c, teachers, sections, attendance });
    }
    res.json({ courses: enriched });
  }),
);

coursesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    if (!(await canAccessCourse(req.user!, id))) throw new HttpError(403, 'You cannot access this course');
    const course = await db.one(
      `SELECT c.*, d.code AS department_code, d.name AS department_name
         FROM courses c JOIN departments d ON d.id = c.department_id WHERE c.id = ?`,
      [id],
    );
    if (!course) throw new HttpError(404, 'Course not found');
    const teachers = await db.all(
      `SELECT u.id, u.full_name, u.email, s.name AS section_name, s.id AS section_id
         FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id
         JOIN sections s ON s.id = fc.section_id WHERE fc.course_id = ?`,
      [id],
    );
    res.json({ course, teachers, canManage: await canManageCourse(req.user!, id) });
  }),
);

coursesRouter.get(
  '/:id/roster',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    if (!(await canManageCourse(req.user!, id))) {
      throw new HttpError(403, 'Only the assigned teacher can view the roster');
    }
    const students = await db.all<Record<string, number>>(
      `SELECT u.id, u.full_name, u.email, u.institutional_id, e.section_id, sec.name AS section_name,
              (SELECT COUNT(a.id) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
                WHERE a.student_id = u.id AND cs.course_id = ? AND cs.status = 'completed'
                  AND a.status IN ('present','late')) AS attended,
              (SELECT COUNT(a.id) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
                WHERE a.student_id = u.id AND cs.course_id = ? AND cs.status = 'completed') AS marked
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         JOIN sections sec ON sec.id = e.section_id
        WHERE e.course_id = ? AND e.status = 'active'
        ORDER BY u.full_name`,
      [id, id, id],
    );
    // Each section has its own classes, so a student is measured on the classes
    // marked for them, as on the student's own attendance page.
    res.json({
      students: students.map((s) => ({
        ...s,
        percent: Number(s.marked) ? Math.round((Number(s.attended) / Number(s.marked)) * 1000) / 10 : null,
      })),
    });
  }),
);

coursesRouter.get(
  '/:id/summary',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    if (!(await canAccessCourse(req.user!, id))) throw new HttpError(403, 'You cannot access this course');
    const sessions = await db.one(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
         FROM class_sessions WHERE course_id = ?`,
      [id],
    );
    const assignments = await db.all(
      `SELECT a.id, a.title, a.due_at, a.max_marks,
              (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) AS submissions
         FROM assignments a WHERE a.course_id = ? ORDER BY a.due_at DESC`,
      [id],
    );
    const readable = readableResourceFilter(req.user!, 'r');
    const resources = await db.all(
      `SELECT r.id, r.title, r.status, r.created_at FROM resources r
        WHERE r.course_id = ? AND ${readable.sql} ORDER BY r.created_at DESC`,
      [id, ...readable.params],
    );
    res.json({ sessions, assignments, resources });
  }),
);
