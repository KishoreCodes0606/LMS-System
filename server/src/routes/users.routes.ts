import { Router } from 'express';
import { z } from 'zod';
import { db, isDuplicate, transaction } from '../db.js';
import { hashPasswordAsync } from '../auth.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import fs from 'node:fs';
import { audit } from '../services/audit.js';
import { placeStudent, sectionJoins, sectionLabel, syncEnrolments } from '../services/enrolment.js';
import { filePathFor, imageUpload, removeFile, saveProfilePhoto } from '../services/files.js';

export const usersRouter = Router();
usersRouter.use(authenticate);

const userSelect = `SELECT u.id, u.full_name, u.email, u.institutional_id, u.role, u.status,
                            u.phone, u.address, u.department_id, u.programme_id, u.batch_id,
                            u.semester_id, u.section_id, u.registration_number,
                            d.name AS department_name
                       FROM users u LEFT JOIN departments d ON d.id = u.department_id`;

/** Names and mapping only: contact details stay with the administrator and the HOD. */
const directorySelect = `SELECT u.id, u.full_name, u.email, u.institutional_id, u.role, u.status,
                                u.department_id, u.semester_id, u.section_id, d.name AS department_name
                           FROM users u LEFT JOIN departments d ON d.id = u.department_id`;

/** A teacher finds colleagues and the students of their own classes. */
const teacherReach = `(u.role <> 'student' OR EXISTS (
  SELECT 1 FROM enrollments e
    JOIN faculty_courses fc ON fc.course_id = e.course_id AND fc.section_id = e.section_id
   WHERE e.student_id = u.id AND fc.teacher_id = ?))`;

/**
 * A signed-in user may change only their own contact fields. Identity, role and
 * academic mapping are ignored here even if the request sends them: the schema
 * keeps only `phone` and `address`, and the row comes from the session.
 */
usersRouter.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        phone: z.string().max(20).nullable().optional(),
        address: z.string().max(300).nullable().optional(),
        emergency_contact_name: z.string().max(120).nullable().optional(),
        emergency_contact_relation: z.string().max(60).nullable().optional(),
        emergency_contact_phone: z.string().max(20).nullable().optional(),
      }),
      req.body,
    );
    if (
      body.phone === undefined &&
      body.address === undefined &&
      body.emergency_contact_name === undefined &&
      body.emergency_contact_relation === undefined &&
      body.emergency_contact_phone === undefined
    ) {
      throw new HttpError(400, 'No editable field was provided');
    }
    const clean = (value: string | null | undefined): string | null | undefined => {
      if (value === undefined) return undefined;
      const text = (value ?? '').trim();
      return text ? text : null;
    };
    const phone = clean(body.phone);
    const address = clean(body.address);
    if (phone && !/^\+?[0-9][0-9\s-]{8,18}$/.test(phone)) {
      throw new HttpError(400, 'Enter a valid phone number, for example +91 98765 43210');
    }
    const emergencyPhone = clean(body.emergency_contact_phone);
    if (emergencyPhone && !/^\+?[0-9][0-9\s-]{8,18}$/.test(emergencyPhone)) {
      throw new HttpError(400, 'Enter a valid emergency contact number');
    }
    if (emergencyPhone && body.emergency_contact_name === undefined) {
      const named = await db.one<{ emergency_contact_name: string | null }>(
        'SELECT emergency_contact_name FROM users WHERE id = ?',
        [req.user!.id],
      );
      if (!named?.emergency_contact_name) {
        throw new HttpError(400, 'Add the emergency contact name with the number');
      }
    }
    const existing = await db.one<{
      phone: string | null;
      address: string | null;
      emergency_contact_name: string | null;
      emergency_contact_relation: string | null;
      emergency_contact_phone: string | null;
    }>(
      `SELECT phone, address, emergency_contact_name, emergency_contact_relation, emergency_contact_phone
         FROM users WHERE id = ?`,
      [req.user!.id],
    );
    if (!existing) throw new HttpError(404, 'User not found');
    const name = clean(body.emergency_contact_name);
    const relation = clean(body.emergency_contact_relation);
    await db.exec(
      `UPDATE users SET phone = ?, address = ?, emergency_contact_name = ?, emergency_contact_relation = ?,
              emergency_contact_phone = ? WHERE id = ?`,
      [
        phone === undefined ? existing.phone : phone,
        address === undefined ? existing.address : address,
        name === undefined ? existing.emergency_contact_name : name,
        relation === undefined ? existing.emergency_contact_relation : relation,
        emergencyPhone === undefined ? existing.emergency_contact_phone : emergencyPhone,
        req.user!.id,
      ],
    );
    audit(req.user!.id, 'update', 'profile', req.user!.id, 'Contact details updated');
    res.json({ ok: true });
  }),
);

/** Upload or replace the signed-in user's photo. A student can only change their own. */
usersRouter.post(
  '/me/photo',
  imageUpload.single('photo'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose an image file');
    const saved = saveProfilePhoto(req.file.buffer);
    const previous = await db.one<{ photo_stored_name: string | null }>(
      'SELECT photo_stored_name FROM users WHERE id = ?',
      [req.user!.id],
    );
    await db.exec('UPDATE users SET photo_stored_name = ?, photo_mime = ? WHERE id = ?', [
      saved.storedName,
      saved.mime,
      req.user!.id,
    ]);
    removeFile(previous?.photo_stored_name ?? null);
    audit(req.user!.id, 'update', 'profile_photo', req.user!.id, 'Profile photo updated');
    res.json({ ok: true, mime: saved.mime });
  }),
);

usersRouter.delete(
  '/me/photo',
  asyncHandler(async (req, res) => {
    const row = await db.one<{ photo_stored_name: string | null }>('SELECT photo_stored_name FROM users WHERE id = ?', [
      req.user!.id,
    ]);
    if (!row?.photo_stored_name) throw new HttpError(404, 'No photo to remove');
    await db.exec('UPDATE users SET photo_stored_name = NULL, photo_mime = NULL WHERE id = ?', [req.user!.id]);
    removeFile(row.photo_stored_name);
    audit(req.user!.id, 'delete', 'profile_photo', req.user!.id, 'Profile photo removed');
    res.json({ ok: true });
  }),
);

/** The photo is served only to a signed-in user, and only their own file. */
usersRouter.get(
  '/me/photo',
  asyncHandler(async (req, res) => {
    const row = await db.one<{ photo_stored_name: string | null; photo_mime: string | null }>(
      'SELECT photo_stored_name, photo_mime FROM users WHERE id = ?',
      [req.user!.id],
    );
    if (!row?.photo_stored_name) throw new HttpError(404, 'No photo');
    const file = filePathFor(row.photo_stored_name);
    if (!fs.existsSync(file)) throw new HttpError(404, 'Photo file is missing');
    res.setHeader('Content-Type', row.photo_mime ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(file);
  }),
);

usersRouter.get(
  '/',
  requireRole('admin', 'hod', 'teacher'),
  asyncHandler(async (req, res) => {
    const role = typeof req.query.role === 'string' ? req.query.role : null;
    const q = typeof req.query.q === 'string' ? `%${req.query.q}%` : null;
    const filters: string[] = [];
    const params: Array<string | number | null> = [];
    if (role) {
      filters.push('u.role = ?');
      params.push(role);
    }
    if (q) {
      filters.push('(u.full_name ILIKE ? OR u.email ILIKE ? OR u.institutional_id ILIKE ?)');
      params.push(q, q, q);
    }
    if (req.user!.role === 'hod') {
      filters.push('u.department_id = ?');
      params.push(req.user!.department_id);
    }
    const isTeacher = req.user!.role === 'teacher';
    if (isTeacher) {
      filters.push(teacherReach);
      params.push(req.user!.id);
    }
    const number = (value: unknown) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);
    // Year and section belong to students. Staff of the branch stay in the list.
    for (const [field, value] of [['department_id', number(req.query.department_id)], ['batch_id', number(req.query.batch_id)], ['section_id', number(req.query.section_id)]] as const) {
      if (!value) continue;
      filters.push(field === 'department_id' ? 'u.department_id = ?' : `(u.${field} = ? AND u.role = 'student')`);
      params.push(value);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const limit = Math.min(number(req.query.limit) ?? 60, 600);
    const [users, total] = await Promise.all([
      db.all(`${isTeacher ? directorySelect : userSelect} ${where} ORDER BY u.role, u.full_name, u.id LIMIT ?`, [...params, limit]),
      db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM users u ${where}`, params),
    ]);
    res.json({ users, total: Number(total?.n ?? 0) });
  }),
);

usersRouter.post(
  '/',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        full_name: z.string().min(2),
        email: z.string().email(),
        institutional_id: z.string().min(3),
        password: z.string().min(8),
        role: z.enum(['student', 'teacher', 'hod', 'admin']),
        department_id: z.coerce.number().int().positive().nullable().optional(),
        programme_id: z.coerce.number().int().positive().nullable().optional(),
        batch_id: z.coerce.number().int().positive().nullable().optional(),
        semester_id: z.coerce.number().int().positive().nullable().optional(),
        section_id: z.coerce.number().int().positive().nullable().optional(),
        phone: z.string().optional().nullable(),
      }),
      req.body,
    );
    const exists = await db.one('SELECT id FROM users WHERE lower(email) = lower(?) OR institutional_id = ?', [
      body.email,
      body.institutional_id,
    ]);
    if (exists) throw new HttpError(409, 'Email or institutional ID already exists');
    if (body.section_id && body.role !== 'student') throw new HttpError(400, 'Only a student belongs to a section');
    try {
      const id = await transaction(async (tx) => {
        const userId = await tx.insert(
          `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id, programme_id, batch_id, phone, must_change_password)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
          [
            body.full_name,
            body.email.toLowerCase(),
            body.institutional_id,
            await hashPasswordAsync(body.password),
            body.role,
            body.department_id ?? null,
            body.programme_id ?? null,
            body.batch_id ?? null,
            body.phone ?? null,
          ],
        );
        // The section decides the programme, batch, semester and compulsory subjects.
        if (body.section_id) await placeStudent(tx, userId, body.section_id);
        return userId;
      });
      audit(req.user!.id, 'create', 'user', id, `${body.role} ${body.email}`);
      res.status(201).json({ id });
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      throw new HttpError(409, 'Email or institutional ID already exists');
    }
  }),
);

usersRouter.patch(
  '/:id',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        full_name: z.string().min(2).optional(),
        phone: z.string().nullable().optional(),
        status: z.enum(['active', 'inactive']).optional(),
        role: z.enum(['student', 'teacher', 'hod', 'admin']).optional(),
        department_id: z.coerce.number().int().positive().nullable().optional(),
        section_id: z.coerce.number().int().positive().nullable().optional(),
        email: z.string().trim().toLowerCase().email().optional(),
        institutional_id: z.string().trim().min(3).optional(),
        registration_number: z.string().max(40).nullable().optional(),
      }),
      req.body,
    );
    const existing = await db.one<{ role: string; status: string; section_id: number | null; [key: string]: unknown }>('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) throw new HttpError(404, 'User not found');
    if (body.registration_number) {
      const clash = await db.one('SELECT id FROM users WHERE registration_number = ? AND id <> ?', [
        body.registration_number.trim(),
        id,
      ]);
      if (clash) throw new HttpError(409, 'That registration number is already in use');
    }
    if (id === req.user!.id && body.status === 'inactive') {
      throw new HttpError(400, 'You cannot deactivate your own account');
    }
    const merged = { ...existing, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as typeof existing;
    const leaves = merged.role !== existing.role || merged.status !== 'active';
    if (existing.role === 'admin' && leaves && !(await db.one("SELECT 1 AS ok FROM users WHERE role = 'admin' AND status = 'active' AND id <> ?", [id]))) {
      throw new HttpError(409, 'This is the last administrator. Make somebody else an administrator first.');
    }
    for (const field of ['email', 'institutional_id'] as const) {
      if (body[field] && (await db.one(`SELECT 1 AS ok FROM users WHERE lower(${field}) = lower(?) AND id <> ?`, [body[field], id]))) {
        throw new HttpError(409, field === 'email' ? 'That email address is already in use' : 'That college ID is already in use');
      }
    }
    // Classes that are left without this teacher. Never a reason to refuse: people do leave.
    const teaches = await db.all<{ section_id: number; course_id: number; code: string; section_label: string }>(
      `SELECT fc.section_id, fc.course_id, c.code, ${sectionLabel()} AS section_label FROM faculty_courses fc JOIN courses c ON c.id = fc.course_id
         JOIN sections s ON s.id = fc.section_id AND s.closed_at IS NULL ${sectionJoins()} WHERE fc.teacher_id = ? ORDER BY c.code`,
      [id],
    );
    const staff = (role: string) => role === 'teacher' || role === 'hod';
    if (teaches.length && staff(existing.role) && !staff(merged.role)) throw new HttpError(409, `Give ${teaches[0].code} to another teacher first`);
    if (merged.role !== 'student' && body.section_id) throw new HttpError(400, 'Only a student belongs to a section');
    const unsettled = await transaction(async (tx) => {
      await tx.exec(
        `UPDATE users SET full_name = ?, email = ?, institutional_id = ?, phone = ?, status = ?, role = ?, department_id = ?, registration_number = ? WHERE id = ?`,
        [
          merged.full_name,
          merged.email,
          merged.institutional_id,
          merged.phone ?? null,
          merged.status,
          merged.role,
          merged.department_id ?? null,
          body.registration_number !== undefined ? body.registration_number?.trim() || null : (existing.registration_number ?? null),
          id,
        ],
      );
      if (merged.role !== 'student') {
        if (existing.role === 'student') {
          await tx.exec('UPDATE users SET section_id = NULL, semester_id = NULL, batch_id = NULL, programme_id = NULL WHERE id = ?', [id]);
          await syncEnrolments(tx, null, id);
        }
        return [];
      }
      if (body.section_id !== undefined && body.section_id !== existing.section_id) return placeStudent(tx, id, body.section_id);
      if (existing.status !== 'active' && merged.status === 'active' && existing.section_id) await syncEnrolments(tx, existing.section_id, id);
      return [];
    });
    audit(req.user!.id, 'update', 'user', id, Object.keys(body).join(','));
    res.json({ ok: true, unsettled, needs_teacher: merged.status === 'active' ? [] : teaches });
  }),
);

usersRouter.post(
  '/:id/reset-password',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(z.object({ password: z.string().min(8) }), req.body);
    const changed = await db.exec('UPDATE users SET password_hash = ?, token_version = token_version + 1, must_change_password = TRUE WHERE id = ?', [
      await hashPasswordAsync(body.password),
      id,
    ]);
    if (changed === 0) throw new HttpError(404, 'User not found');
    audit(req.user!.id, 'reset_password', 'user', id, 'Password reset by administrator');
    res.json({ ok: true });
  }),
);

usersRouter.get(
  '/directory/students',
  requireRole('admin', 'teacher', 'hod'),
  asyncHandler(async (req, res) => {
    const sectionId = Number(req.query.section_id) || null;
    const user = req.user!;
    const scope =
      user.role === 'teacher'
        ? { sql: `AND ${teacherReach}`, params: [user.id] }
        : user.role === 'hod'
          ? { sql: 'AND u.department_id = ?', params: [user.department_id] }
          : { sql: '', params: [] };
    const rows = await db.all(
      `${directorySelect}
        WHERE u.role = 'student' AND u.status = 'active' AND (?::int IS NULL OR u.section_id = ?::int)
          ${scope.sql}
        ORDER BY u.full_name`,
      [sectionId, sectionId, ...scope.params],
    );
    res.json({ students: rows });
  }),
);

usersRouter.get(
  '/directory/teachers',
  requireRole('admin', 'hod'),
  asyncHandler(async (req, res) => {
    const rows = await db.all(
      `${directorySelect} WHERE u.role IN ('teacher','hod') AND u.status = 'active' ORDER BY u.full_name`,
    );
    res.json({ teachers: rows });
  }),
);
