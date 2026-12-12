import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { hashPassword } from '../auth.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';

export const usersRouter = Router();
usersRouter.use(authenticate);

const userSelect = `SELECT u.id, u.full_name, u.email, u.institutional_id, u.role, u.status,
                            u.phone, u.department_id, u.programme_id, u.batch_id, u.semester_id, u.section_id,
                            d.name AS department_name
                       FROM users u LEFT JOIN departments d ON d.id = u.department_id`;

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
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    res.json({ users: await db.all(`${userSelect} ${where} ORDER BY u.role, u.full_name`, params) });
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
      }),
      req.body,
    );
    const existing = await db.one('SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) throw new HttpError(404, 'User not found');
    if (id === req.user!.id && body.status === 'inactive') {
      throw new HttpError(400, 'You cannot deactivate your own account');
    }
    const merged = { ...existing, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) };
    await db.exec(
      `UPDATE users SET full_name = ?, phone = ?, status = ?, role = ?, department_id = ?, section_id = ?, semester_id = ?
        WHERE id = ?`,
      [
        String(merged.full_name),
        (merged.phone ?? null) as string | null,
        String(merged.status),
        String(merged.role),
        (merged.department_id ?? null) as number | null,
        (merged.section_id ?? null) as number | null,
        (merged.semester_id ?? null) as number | null,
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
    const changed = await db.exec('UPDATE users SET password_hash = ? WHERE id = ?', [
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
    const rows = await db.all(
      `${userSelect}
        WHERE u.role = 'student' AND u.status = 'active' AND (?::int IS NULL OR u.section_id = ?::int)
        ORDER BY u.full_name`,
      [sectionId, sectionId],
    );
    res.json({ students: rows });
  }),
);

usersRouter.get(
  '/directory/teachers',
  requireRole('admin', 'hod'),
  asyncHandler(async (req, res) => {
    const rows = await db.all(
      `${userSelect} WHERE u.role IN ('teacher','hod') AND u.status = 'active' ORDER BY u.full_name`,
    );
    res.json({ teachers: rows });
  }),
);
