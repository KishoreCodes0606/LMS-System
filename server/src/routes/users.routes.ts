import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { hashPassword } from '../auth.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import fs from 'node:fs';
import { audit } from '../services/audit.js';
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
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    res.json({ users: await db.all(`${isTeacher ? directorySelect : userSelect} ${where} ORDER BY u.role, u.full_name`, params) });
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
    try {
      const id = await db.insert(
        `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id,
          programme_id, batch_id, semester_id, section_id, phone)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          body.full_name,
          body.email.toLowerCase(),
          body.institutional_id,
          hashPassword(body.password),
          body.role,
          body.department_id ?? null,
          body.programme_id ?? null,
          body.batch_id ?? null,
          body.semester_id ?? null,
          body.section_id ?? null,
          body.phone ?? null,
        ],
      );
      audit(req.user!.id, 'create', 'user', id, `${body.role} ${body.email}`);
      res.status(201).json({ id });
    } catch {
      throw new HttpError(409, 'Could not create user. Check the role and academic mapping.');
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
        semester_id: z.coerce.number().int().positive().nullable().optional(),
        registration_number: z.string().max(40).nullable().optional(),
      }),
      req.body,
    );
    const existing = await db.one('SELECT * FROM users WHERE id = ?', [id]);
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
    const merged = { ...existing, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
    await db.exec(
      `UPDATE users SET full_name = ?, phone = ?, status = ?, role = ?, department_id = ?, section_id = ?,
              semester_id = ?, registration_number = ?
        WHERE id = ?`,
      [
        String(merged.full_name),
        (merged.phone ?? null) as string | null,
        String(merged.status),
        String(merged.role),
        (merged.department_id ?? null) as number | null,
        (merged.section_id ?? null) as number | null,
        (merged.semester_id ?? null) as number | null,
        body.registration_number !== undefined
          ? body.registration_number
            ? body.registration_number.trim()
            : null
          : ((existing as { registration_number?: string | null }).registration_number ?? null),
        id,
      ],
    );
    audit(req.user!.id, 'update', 'user', id, Object.keys(body).join(','));
    res.json({ ok: true });
  }),
);

usersRouter.post(
  '/:id/reset-password',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(z.object({ password: z.string().min(8) }), req.body);
    const changed = await db.exec('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [
      hashPassword(body.password),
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
