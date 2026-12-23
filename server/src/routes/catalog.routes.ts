import { Router } from 'express';
import { z } from 'zod';
import type { SessionUser } from '../auth.js';
import { db, isDuplicate, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { assertUnused, sectionJoins, sectionLabel } from '../services/enrolment.js';
import { copyPlan } from './setup.routes.js';

export const catalogRouter = Router();
catalogRouter.use(authenticate);

catalogRouter.get(
  '/catalog',
  asyncHandler(async (_req, res) => {
    const [departments, programmes, batches, semesters, sections, courses] = await Promise.all([
      db.all('SELECT * FROM departments ORDER BY code'),
      db.all('SELECT * FROM programmes ORDER BY code'),
      db.all('SELECT * FROM batches ORDER BY name'),
      db.all(
        `SELECT sem.*, EXISTS (SELECT 1 FROM sections s WHERE s.semester_id = sem.id AND s.closed_at IS NULL) AS running,
                EXISTS (SELECT 1 FROM sections s WHERE s.semester_id = sem.id AND s.closed_at IS NOT NULL) AS has_finished
           FROM semesters sem ORDER BY academic_year DESC, number`,
      ),
      db.all(
        `SELECT s.*, p.code AS programme_code, p.department_id, b.name AS batch_name, sem.number AS semester_number, ${sectionLabel()} AS label
           FROM sections s ${sectionJoins()}
          ORDER BY s.closed_at IS NOT NULL, p.code, b.start_year DESC, sem.number, s.name`,
      ),
      db.all(
        `SELECT c.*, d.code AS department_code
           FROM courses c JOIN departments d ON d.id = c.department_id
          ORDER BY c.semester_number, c.code`,
      ),
    ]);
    res.json({ departments, programmes, batches, semesters, sections, courses });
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
    await assertUnused('departments', id, 'department');
    if (!(await db.exec('DELETE FROM departments WHERE id = ?', [id]))) throw new HttpError(404, 'Department not found');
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
    await assertUnused('programmes', id, 'programme', ['programme_courses']);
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
    await assertUnused('batches', id, 'batch');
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
      }),
      req.body,
    );
    if (await db.one('SELECT 1 AS ok FROM semesters WHERE number = ? AND academic_year = ?', [body.number, body.academic_year])) {
      throw new HttpError(409, `Semester ${body.number} of ${body.academic_year} already exists`);
    }
    const id = await db.insert('INSERT INTO semesters (number, academic_year) VALUES (?, ?)', [body.number, body.academic_year]);
    audit(req.user!.id, 'create', 'semester', id, `${body.number} ${body.academic_year}`);
    res.status(201).json({ id });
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
    const before = await db.one<{ number: number; academic_year: string }>('SELECT number, academic_year FROM semesters WHERE id = ?', [id]);
    if (before && (before.number !== body.number || before.academic_year !== body.academic_year) && (await db.one('SELECT 1 AS ok FROM sections WHERE semester_id = ? AND closed_at IS NOT NULL', [id]))) {
      throw new HttpError(409, 'A finished section belongs to this semester, so its name stays as it is');
    }
    try {
      const changed = await db.exec('UPDATE semesters SET number = ?, academic_year = ? WHERE id = ?', [
        body.number,
        body.academic_year,
        id,
      ]);
      if (!changed) throw new HttpError(404, 'Semester not found');
    } catch (err) {
      if (!isDuplicate(err)) throw err;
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
    await assertUnused('semesters', id, 'semester');
    if (!(await db.exec('DELETE FROM semesters WHERE id = ?', [id]))) throw new HttpError(404, 'Semester not found');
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
        programme_id: z.coerce.number().int().positive().optional(),
        batch_id: z.coerce.number().int().positive(),
        semester_id: z.coerce.number().int().positive(),
      }),
      req.body,
    );
    const batch = await db.one<{ programme_id: number }>('SELECT programme_id FROM batches WHERE id = ?', [body.batch_id]);
    if (!batch) throw new HttpError(400, 'Batch does not exist');
    if (await db.one('SELECT 1 AS ok FROM sections WHERE name = ? AND batch_id = ? AND semester_id = ?', [body.name, body.batch_id, body.semester_id])) {
      throw new HttpError(409, `Section ${body.name} already exists for this batch and semester`);
    }
    // A new section starts with the subjects its programme takes in that semester.
    const { id, subjects } = await transaction(async (tx) => {
      const sectionId = await tx.insert('INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)', [body.name, batch.programme_id, body.batch_id, body.semester_id]);
      return { id: sectionId, subjects: await copyPlan(tx, sectionId) };
    });
    audit(req.user!.id, 'create', 'section', id, `${body.name}, ${subjects} subjects from the plan`);
    res.status(201).json({ id, subjects });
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
    const before = await db.one<{ batch_id: number; semester_id: number }>('SELECT batch_id, semester_id FROM sections WHERE id = ?', [id]);
    if (!before) throw new HttpError(404, 'Section not found');
    if (before.batch_id !== body.batch_id || before.semester_id !== body.semester_id) {
      // Students, teachers and marks carry the semester. A new semester gets a new section.
      await assertUnused('sections', id, 'section', ['classes']).catch(() => {
        throw new HttpError(409, 'This section already has people or records. Finish the semester for its batch instead of changing it here.');
      });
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
    // Its list of subjects is only a plan. Everything else is a record.
    await assertUnused('sections', id, 'section', ['classes']);
    const changed = await db.exec('DELETE FROM sections WHERE id = ?', [id]);
    if (!changed) throw new HttpError(404, 'Section not found');
    audit(req.user!.id, 'delete', 'section', id, '');
    res.json({ ok: true });
  }),
);

// ---- Courses ---------------------------------------------------------------
/** An HOD keeps the subjects of the own department. The department of a new one is never taken from the request. */
function ownDepartment(user: SessionUser, departmentId: number): number {
  if (user.role === 'admin') return departmentId;
  if (!user.department_id) throw new HttpError(403, 'Your account has no department');
  if (departmentId !== user.department_id) throw new HttpError(403, 'This subject belongs to another department');
  return departmentId;
}

catalogRouter.post(
  '/courses',
  requireRole('hod', 'admin'),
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
    ownDepartment(req.user!, body.department_id);
    if (await db.one('SELECT 1 AS ok FROM courses WHERE code = ?', [body.code.toUpperCase()])) throw new HttpError(409, `${body.code.toUpperCase()} already exists`);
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
  requireRole('hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        code: z.string().trim().min(2).max(20).optional(),
        title: z.string().min(2),
        description: z.string().optional().default(''),
        credits: z.coerce.number().int().min(1).max(10),
        semester_number: z.coerce.number().int().min(1).max(8),
      }),
      req.body,
    );
    const before = await db.one<{ department_id: number; code: string; credits: number; semester_number: number }>('SELECT * FROM courses WHERE id = ?', [id]);
    if (!before) throw new HttpError(404, 'Subject not found');
    ownDepartment(req.user!, before.department_id);
    const code = (body.code ?? before.code).toUpperCase();
    const frozen = code !== before.code || body.credits !== Number(before.credits) || body.semester_number !== before.semester_number;
    if (frozen && (await db.one('SELECT 1 AS ok FROM classes k JOIN sections s ON s.id = k.section_id WHERE k.course_id = ? AND s.closed_at IS NOT NULL LIMIT 1', [id]))) {
      throw new HttpError(409, 'This subject is part of a finished semester, so its code, credits and semester stay as they are. You can change the title and description.');
    }
    if (code !== before.code && (await db.one('SELECT 1 AS ok FROM courses WHERE code = ? AND id <> ?', [code, id]))) throw new HttpError(409, `${code} already exists`);
    await db.exec('UPDATE courses SET code = ?, title = ?, description = ?, credits = ?, semester_number = ? WHERE id = ?', [
      code,
      body.title,
      body.description,
      body.credits,
      body.semester_number,
      id,
    ]);
    audit(req.user!.id, 'update', 'course', id, `was ${before.code}, ${before.credits} credits, semester ${before.semester_number}`);
    res.json({ ok: true });
  }),
);

catalogRouter.delete(
  '/courses/:id',
  requireRole('hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const course = await db.one<{ department_id: number }>('SELECT department_id FROM courses WHERE id = ?', [id]);
    if (!course) throw new HttpError(404, 'Subject not found');
    ownDepartment(req.user!, course.department_id);
    await assertUnused('courses', id, 'subject');
    const changed = await db.exec('DELETE FROM courses WHERE id = ?', [id]);
    if (!changed) throw new HttpError(404, 'Course not found');
    audit(req.user!.id, 'delete', 'course', id, '');
    res.json({ ok: true });
  }),
);
