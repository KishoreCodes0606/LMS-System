import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canManageCourse, scopeFor, teacherSectionsForCourse } from '../services/access.js';

export const catalogRouter = Router();
catalogRouter.use(authenticate);

catalogRouter.get(
  '/catalog',
  asyncHandler(async (_req, res) => {
    const [departments, programmes, batches, semesters, sections, courses, active] = await Promise.all([
      db.all('SELECT * FROM departments ORDER BY code'),
      db.all('SELECT * FROM programmes ORDER BY code'),
      db.all('SELECT * FROM batches ORDER BY name'),
      db.all('SELECT * FROM semesters ORDER BY number'),
      db.all(
        `SELECT s.*, p.code AS programme_code, b.name AS batch_name, sem.number AS semester_number
           FROM sections s
           JOIN programmes p ON p.id = s.programme_id
           JOIN batches b ON b.id = s.batch_id
           JOIN semesters sem ON sem.id = s.semester_id
          ORDER BY sem.number, s.name`,
      ),
      db.all(
        `SELECT c.*, d.code AS department_code
           FROM courses c JOIN departments d ON d.id = c.department_id
          ORDER BY c.semester_number, c.code`,
      ),
      db.one('SELECT * FROM semesters WHERE is_active = TRUE LIMIT 1'),
    ]);
    res.json({ departments, programmes, batches, semesters, sections, courses, activeSemester: active ?? null });
  }),
);

// ---- Departments -----------------------------------------------------------
catalogRouter.post(
  '/departments',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ code: z.string().min(1).max(10), name: z.string().min(2) }), req.body);
    const id = await db.insert('INSERT INTO departments (code, name) VALUES (?, ?)', [
      body.code.toUpperCase(),
      body.name,
    ]);
    audit(req.user!.id, 'create', 'department', id, body.code);
    res.status(201).json({ id });
  }),
);

catalogRouter.put(
  '/departments/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(z.object({ code: z.string().min(1), name: z.string().min(2) }), req.body);
    await db.exec('UPDATE departments SET code = ?, name = ? WHERE id = ?', [
      body.code.toUpperCase(),
      body.name,
      id,
    ]);
    audit(req.user!.id, 'update', 'department', id, body.code);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/departments/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const used = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM courses WHERE department_id = ?', [id]);
    if ((used?.n ?? 0) > 0) throw new HttpError(409, 'Department still has courses');
    await db.exec('DELETE FROM departments WHERE id = ?', [id]);
    audit(req.user!.id, 'delete', 'department', id, '');
    res.json({ ok: true });
  }),
);

// ---- Programmes ------------------------------------------------------------
catalogRouter.post(
  '/programmes',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        code: z.string().min(2),
        name: z.string().min(2),
        department_id: z.coerce.number().int().positive(),
        duration_years: z.coerce.number().int().min(1).max(6).default(4),
      }),
      req.body,
    );
    const id = await db.insert(
      'INSERT INTO programmes (code, name, department_id, duration_years) VALUES (?, ?, ?, ?)',
      [body.code.toUpperCase(), body.name, body.department_id, body.duration_years],
    );
    audit(req.user!.id, 'create', 'programme', id, body.code);
    res.status(201).json({ id });
  }),
);

catalogRouter.put(
  '/programmes/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        code: z.string().min(2).max(20),
        name: z.string().min(2),
        department_id: z.coerce.number().int().positive(),
        duration_years: z.coerce.number().int().min(1).max(6),
      }),
      req.body,
    );
    const changed = await db.exec(
      'UPDATE programmes SET code = ?, name = ?, department_id = ?, duration_years = ? WHERE id = ?',
      [body.code.toUpperCase(), body.name, body.department_id, body.duration_years, id],
    );
    if (!changed) throw new HttpError(404, 'Programme not found');
    audit(req.user!.id, 'update', 'programme', id, body.code);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/programmes/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const used = await db.one<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM batches WHERE programme_id = ?)
            + (SELECT COUNT(*) FROM sections WHERE programme_id = ?)
            + (SELECT COUNT(*) FROM users WHERE programme_id = ?) AS n`,
      [id, id, id],
    );
    if ((used?.n ?? 0) > 0) throw new HttpError(409, 'Programme is in use by batches, sections or users');
    const changed = await db.exec('DELETE FROM programmes WHERE id = ?', [id]);
    if (!changed) throw new HttpError(404, 'Programme not found');
    audit(req.user!.id, 'delete', 'programme', id, '');
    res.json({ ok: true });
  }),
);

// ---- Batches ---------------------------------------------------------------
catalogRouter.post(
  '/batches',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(3),
        programme_id: z.coerce.number().int().positive(),
        start_year: z.coerce.number().int().min(2000).max(2100),
        end_year: z.coerce.number().int().min(2000).max(2100),
      }),
      req.body,
    );
    if (body.end_year <= body.start_year) throw new HttpError(400, 'End year must be after start year');
    const id = await db.insert('INSERT INTO batches (name, programme_id, start_year, end_year) VALUES (?, ?, ?, ?)', [
      body.name,
      body.programme_id,
      body.start_year,
      body.end_year,
    ]);
    res.status(201).json({ id });
  }),
);

catalogRouter.put(
  '/batches/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        name: z.string().min(3),
        programme_id: z.coerce.number().int().positive(),
        start_year: z.coerce.number().int().min(2000).max(2100),
        end_year: z.coerce.number().int().min(2000).max(2100),
      }),
      req.body,
    );
    if (body.end_year <= body.start_year) throw new HttpError(400, 'End year must be after start year');
    const changed = await db.exec(
      'UPDATE batches SET name = ?, programme_id = ?, start_year = ?, end_year = ? WHERE id = ?',
      [body.name, body.programme_id, body.start_year, body.end_year, id],
    );
    if (!changed) throw new HttpError(404, 'Batch not found');
    audit(req.user!.id, 'update', 'batch', id, body.name);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/batches/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const used = await db.one<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM sections WHERE batch_id = ?)
            + (SELECT COUNT(*) FROM users WHERE batch_id = ?) AS n`,
      [id, id],
    );
    if ((used?.n ?? 0) > 0) throw new HttpError(409, 'Batch is in use by sections or users');
    const changed = await db.exec('DELETE FROM batches WHERE id = ?', [id]);
    if (!changed) throw new HttpError(404, 'Batch not found');
    audit(req.user!.id, 'delete', 'batch', id, '');
    res.json({ ok: true });
  }),
);

// ---- Semesters -------------------------------------------------------------
catalogRouter.post(
  '/semesters',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        number: z.coerce.number().int().min(1).max(12),
        academic_year: z.string().min(4),
        is_active: z.boolean().optional(),
      }),
      req.body,
    );
    const id = await db.insert('INSERT INTO semesters (number, academic_year, is_active) VALUES (?, ?, ?)', [
      body.number,
      body.academic_year,
      Boolean(body.is_active),
    ]);
    res.status(201).json({ id });
  }),
);

catalogRouter.post(
  '/semesters/:id/activate',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    await transaction(async (tx) => {
      await tx.exec('UPDATE semesters SET is_active = FALSE');
      await tx.exec('UPDATE semesters SET is_active = TRUE WHERE id = ?', [id]);
    });
    audit(req.user!.id, 'activate', 'semester', id, 'Active semester changed');
    res.json({ ok: true });
  }),
);

catalogRouter.put(
  '/semesters/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({ number: z.coerce.number().int().min(1).max(12), academic_year: z.string().min(4).max(20) }),
      req.body,
    );
    try {
      const changed = await db.exec('UPDATE semesters SET number = ?, academic_year = ? WHERE id = ?', [
        body.number,
        body.academic_year,
        id,
      ]);
      if (!changed) throw new HttpError(404, 'Semester not found');
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(409, 'That semester number and academic year already exist');
    }
    audit(req.user!.id, 'update', 'semester', id, `${body.number} ${body.academic_year}`);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/semesters/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ is_active: boolean }>('SELECT is_active FROM semesters WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Semester not found');
    if (row.is_active) throw new HttpError(409, 'This is the active semester. Activate another semester first.');
    const used = await db.one<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM sections WHERE semester_id = ?)
            + (SELECT COUNT(*) FROM enrollments WHERE semester_id = ?)
            + (SELECT COUNT(*) FROM faculty_courses WHERE semester_id = ?)
            + (SELECT COUNT(*) FROM exams WHERE semester_id = ?)
            + (SELECT COUNT(*) FROM users WHERE semester_id = ?) AS n`,
      [id, id, id, id, id],
    );
    if ((used?.n ?? 0) > 0) throw new HttpError(409, 'Semester is in use by sections, enrolments, classes or exams');
    await db.exec('DELETE FROM semesters WHERE id = ?', [id]);
    audit(req.user!.id, 'delete', 'semester', id, '');
    res.json({ ok: true });
  }),
);

// ---- Sections --------------------------------------------------------------
catalogRouter.post(
  '/sections',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        name: z.string().min(1).max(10),
        programme_id: z.coerce.number().int().positive(),
        batch_id: z.coerce.number().int().positive(),
        semester_id: z.coerce.number().int().positive(),
      }),
      req.body,
    );
    const id = await db.insert(
      'INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)',
      [body.name, body.programme_id, body.batch_id, body.semester_id],
    );
    res.status(201).json({ id });
  }),
);

catalogRouter.put(
  '/sections/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        name: z.string().min(1).max(10),
        programme_id: z.coerce.number().int().positive(),
        batch_id: z.coerce.number().int().positive(),
        semester_id: z.coerce.number().int().positive(),
      }),
      req.body,
    );
    const batch = await db.one<{ programme_id: number }>('SELECT programme_id FROM batches WHERE id = ?', [
      body.batch_id,
    ]);
    if (!batch) throw new HttpError(400, 'Batch does not exist');
    if (Number(batch.programme_id) !== body.programme_id) {
      throw new HttpError(400, 'The chosen batch belongs to another programme');
    }
    const changed = await db.exec(
      'UPDATE sections SET name = ?, programme_id = ?, batch_id = ?, semester_id = ? WHERE id = ?',
      [body.name, body.programme_id, body.batch_id, body.semester_id, id],
    );
    if (!changed) throw new HttpError(404, 'Section not found');
    audit(req.user!.id, 'update', 'section', id, body.name);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/sections/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const used = await db.one<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM enrollments WHERE section_id = ?)
            + (SELECT COUNT(*) FROM faculty_courses WHERE section_id = ?)
            + (SELECT COUNT(*) FROM timetable WHERE section_id = ?)
            + (SELECT COUNT(*) FROM exams WHERE section_id = ?)
            + (SELECT COUNT(*) FROM users WHERE section_id = ?) AS n`,
      [id, id, id, id, id],
    );
    if ((used?.n ?? 0) > 0) throw new HttpError(409, 'Section is in use by enrolments, classes, timetable or exams');
    const changed = await db.exec('DELETE FROM sections WHERE id = ?', [id]);
    if (!changed) throw new HttpError(404, 'Section not found');
    audit(req.user!.id, 'delete', 'section', id, '');
    res.json({ ok: true });
  }),
);

// ---- Courses ---------------------------------------------------------------
catalogRouter.post(
  '/courses',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        code: z.string().min(2).max(20),
        title: z.string().min(2),
        description: z.string().optional().default(''),
        credits: z.coerce.number().int().min(1).max(10).default(3),
        department_id: z.coerce.number().int().positive(),
        semester_number: z.coerce.number().int().min(1).max(8),
      }),
      req.body,
    );
    const id = await db.insert(
      'INSERT INTO courses (code, title, description, credits, department_id, semester_number) VALUES (?, ?, ?, ?, ?, ?)',
      [body.code.toUpperCase(), body.title, body.description, body.credits, body.department_id, body.semester_number],
    );
    audit(req.user!.id, 'create', 'course', id, body.code);
    res.status(201).json({ id });
  }),
);

catalogRouter.put(
  '/courses/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        title: z.string().min(2),
        description: z.string().optional().default(''),
        credits: z.coerce.number().int().min(1).max(10),
        semester_number: z.coerce.number().int().min(1).max(8),
      }),
      req.body,
    );
    await db.exec('UPDATE courses SET title = ?, description = ?, credits = ?, semester_number = ? WHERE id = ?', [
      body.title,
      body.description,
      body.credits,
      body.semester_number,
      id,
    ]);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/courses/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const used = await db.one<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM enrollments WHERE course_id = ?)
            + (SELECT COUNT(*) FROM faculty_courses WHERE course_id = ?)
            + (SELECT COUNT(*) FROM assignments WHERE course_id = ?)
            + (SELECT COUNT(*) FROM resources WHERE course_id = ?)
            + (SELECT COUNT(*) FROM exams WHERE course_id = ?)
            + (SELECT COUNT(*) FROM timetable WHERE course_id = ?) AS n`,
      [id, id, id, id, id, id],
    );
    if ((used?.n ?? 0) > 0) {
      throw new HttpError(409, 'Course has academic records. Keep it, or remove its allocations first.');
    }
    const changed = await db.exec('DELETE FROM courses WHERE id = ?', [id]);
    if (!changed) throw new HttpError(404, 'Course not found');
    audit(req.user!.id, 'delete', 'course', id, '');
    res.json({ ok: true });
  }),
);

// ---- Enrolments ------------------------------------------------------------
catalogRouter.get(
  '/enrollments',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    const sectionId = Number(req.query.section_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (!(await canManageCourse(req.user!, courseId))) {
      throw new HttpError(403, 'You cannot view enrolments for this course');
    }
    const rows = await db.all(
      `SELECT e.id, e.status, e.section_id, u.id AS student_id, u.full_name, u.institutional_id, u.email
         FROM enrollments e JOIN users u ON u.id = e.student_id
        WHERE e.course_id = ? AND (?::int IS NULL OR e.section_id = ?::int)
        ORDER BY u.full_name`,
      [courseId, sectionId || null, sectionId || null],
    );
    res.json({ enrollments: rows });
  }),
);

catalogRouter.post(
  '/enrollments',
  requireRole('admin', 'teacher'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        student_id: z.coerce.number().int().positive(),
        course_id: z.coerce.number().int().positive(),
        section_id: z.coerce.number().int().positive(),
        semester_id: z.coerce.number().int().positive(),
      }),
      req.body,
    );
    if (!(await canManageCourse(req.user!, body.course_id))) throw new HttpError(403, 'Not your course');
    if (req.user!.role === 'teacher') {
      const allowed = await teacherSectionsForCourse(req.user!.id, body.course_id);
      if (!allowed.includes(body.section_id)) throw new HttpError(403, 'Not your section');
    }
    const student = await db.one<{ id: number; role: string }>('SELECT id, role FROM users WHERE id = ?', [
      body.student_id,
    ]);
    if (!student || student.role !== 'student') throw new HttpError(400, 'Student does not exist');
    try {
      await db.insert('INSERT INTO enrollments (student_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)', [
        body.student_id,
        body.course_id,
        body.section_id,
        body.semester_id,
      ]);
    } catch {
      throw new HttpError(409, 'Student is already enrolled in this course and section');
    }
    audit(req.user!.id, 'enroll', 'enrollment', body.student_id, `course ${body.course_id}`);
    res.status(201).json({ ok: true });
  }),
);

catalogRouter.delete(
  '/enrollments/:id',
  requireRole('admin', 'teacher'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ course_id: number }>('SELECT course_id FROM enrollments WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Enrolment not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your course');
    await db.exec('DELETE FROM enrollments WHERE id = ?', [id]);
    audit(req.user!.id, 'unenroll', 'enrollment', id, '');
    res.json({ ok: true });
  }),
);

// ---- Timetable -------------------------------------------------------------

function minutesOfTime(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/** A section, a teacher and a room can each hold only one class per time slot. */
async function assertSlotFree(
  exceptId: number | null,
  slot: { section_id: number; teacher_id: number; day_of_week: number; start_time: string; end_time: string; room: string },
): Promise<void> {
  const rows = await db.all<{
    section_id: number;
    teacher_id: number;
    start_time: string;
    end_time: string;
    room: string;
  }>('SELECT section_id, teacher_id, start_time, end_time, room FROM timetable WHERE day_of_week = ?', [
    slot.day_of_week,
  ]);
  const start = minutesOfTime(slot.start_time);
  const end = minutesOfTime(slot.end_time);
  if (end <= start) throw new HttpError(400, 'The end time must be after the start time');
  for (const row of rows) {
    const rowStart = minutesOfTime(row.start_time);
    const rowEnd = minutesOfTime(row.end_time);
    if (start >= rowEnd || end <= rowStart) continue;
    if (Number(row.section_id) === slot.section_id) {
      throw new HttpError(409, 'This section already has a class in that time slot');
    }
    if (Number(row.teacher_id) === slot.teacher_id) {
      throw new HttpError(409, 'This teacher already has a class in that time slot');
    }
    if (row.room && row.room.trim().toLowerCase() === slot.room.trim().toLowerCase()) {
      throw new HttpError(409, `Room ${slot.room} is already used in that time slot`);
    }
  }
}
catalogRouter.get(
  '/timetable',
  asyncHandler(async (req, res) => {
    const scope = await scopeFor(req.user!);
    const sectionId = Number(req.query.section_id) || null;
    const base = `SELECT t.*, c.code, c.title, u.full_name AS teacher_name, s.name AS section_name
                    FROM timetable t
                    JOIN courses c ON c.id = t.course_id
                    JOIN users u ON u.id = t.teacher_id
                    JOIN sections s ON s.id = t.section_id`;
    let rows: Record<string, unknown>[];
    if (scope.all) {
      rows = await db.all(
        `${base} WHERE (?::int IS NULL OR t.section_id = ?::int) ORDER BY t.day_of_week, t.start_time`,
        [sectionId, sectionId],
      );
    } else {
      const ids = scope.courseIds.length ? scope.courseIds : [-1];
      const placeholders = ids.map(() => '?').join(',');
      // Students and teachers belong to a class: one course in one section.
      const { role, id: userId } = req.user!;
      const ownClass =
        role === 'student'
          ? `AND EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = ? AND e.course_id = t.course_id
                            AND e.section_id = t.section_id AND e.status = 'active')`
          : role === 'teacher'
            ? `AND EXISTS (SELECT 1 FROM faculty_courses fc WHERE fc.teacher_id = ? AND fc.course_id = t.course_id
                            AND fc.section_id = t.section_id)`
            : '';
      rows = await db.all(
        `${base} WHERE t.course_id IN (${placeholders}) ${ownClass}
           AND (?::int IS NULL OR t.section_id = ?::int)
         ORDER BY t.day_of_week, t.start_time`,
        [...ids, ...(ownClass ? [userId] : []), sectionId, sectionId],
      );
    }
    res.json({ timetable: rows });
  }),
);

catalogRouter.post(
  '/timetable',
  requireRole('admin', 'hod', 'teacher'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        section_id: z.coerce.number().int().positive(),
        course_id: z.coerce.number().int().positive(),
        teacher_id: z.coerce.number().int().positive(),
        semester_id: z.coerce.number().int().positive(),
        day_of_week: z.coerce.number().int().min(1).max(6),
        start_time: z.string().regex(/^\d{2}:\d{2}$/),
        end_time: z.string().regex(/^\d{2}:\d{2}$/),
        room: z.string().min(1),
      }),
      req.body,
    );
    if (!(await canManageCourse(req.user!, body.course_id))) throw new HttpError(403, 'Not your course');
    await assertSlotFree(null, body);
    const id = await db.insert(
      'INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        body.section_id,
        body.course_id,
        body.teacher_id,
        body.semester_id,
        body.day_of_week,
        body.start_time,
        body.end_time,
        body.room,
      ],
    );
    res.status(201).json({ id });
  }),
);

catalogRouter.put(
  '/timetable/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        section_id: z.coerce.number().int().positive(),
        course_id: z.coerce.number().int().positive(),
        teacher_id: z.coerce.number().int().positive(),
        semester_id: z.coerce.number().int().positive(),
        day_of_week: z.coerce.number().int().min(1).max(6),
        start_time: z.string().regex(/^\d{2}:\d{2}$/),
        end_time: z.string().regex(/^\d{2}:\d{2}$/),
        room: z.string().min(1).max(40),
      }),
      req.body,
    );
    const existing = await db.one<{ teacher_id: number; course_id: number }>(
      'SELECT teacher_id, course_id FROM timetable WHERE id = ?',
      [id],
    );
    if (!existing) throw new HttpError(404, 'Timetable slot not found');
    if (req.user!.role === 'teacher' && Number(existing.teacher_id) !== req.user!.id) {
      throw new HttpError(403, 'This is not your class slot');
    }
    if (
      !(await canManageCourse(req.user!, existing.course_id)) ||
      !(await canManageCourse(req.user!, body.course_id))
    ) {
      throw new HttpError(403, 'Not your course');
    }
    await assertSlotFree(id, body);
    await db.exec(
      `UPDATE timetable SET section_id = ?, course_id = ?, teacher_id = ?, semester_id = ?, day_of_week = ?,
              start_time = ?, end_time = ?, room = ? WHERE id = ?`,
      [
        body.section_id,
        body.course_id,
        body.teacher_id,
        body.semester_id,
        body.day_of_week,
        body.start_time,
        body.end_time,
        body.room,
        id,
      ],
    );
    audit(
      req.user!.id,
      'update',
      'timetable',
      id,
      `was: day ${existing.course_id} / ${existing.teacher_id}`,
    );
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/timetable/:id',
  requireRole('admin', 'hod'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const slot = await db.one<{ course_id: number }>('SELECT course_id FROM timetable WHERE id = ?', [id]);
    if (!slot) throw new HttpError(404, 'Timetable slot not found');
    if (!(await canManageCourse(req.user!, slot.course_id))) throw new HttpError(403, 'Not your course');
    await db.exec('DELETE FROM timetable WHERE id = ?', [id]);
    res.json({ ok: true });
  }),
);
