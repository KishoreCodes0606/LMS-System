import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { hashPassword, signToken, verifyPassword } from '../auth.js';
import { asyncHandler, HttpError, parse } from '../http.js';
import { authenticate } from '../middleware/auth.js';
import { audit } from '../services/audit.js';

export const authRouter = Router();

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ email: z.string().min(3), password: z.string().min(1) }),
      req.body,
    );
    const row = await db.one('SELECT * FROM users WHERE lower(email) = lower(?)', [body.email.trim()]);
    if (!row || !verifyPassword(body.password, String(row.password_hash))) {
      throw new HttpError(401, 'Invalid email or password.');
    }
    if (row.status !== 'active') throw new HttpError(403, 'This account is not active');
    const token = signToken({ id: Number(row.id), email: String(row.email), role: String(row.role) });
    audit(Number(row.id), 'login', 'user', Number(row.id), 'User signed in');
    const { password_hash: _hash, ...safe } = row;
    res.json({ token, user: safe });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const row = await db.one(
      `SELECT u.id, u.full_name, u.email, u.role, u.institutional_id, u.phone, u.address, u.status,
              u.department_id, u.programme_id, u.batch_id, u.semester_id, u.section_id,
              u.registration_number, u.emergency_contact_name, u.emergency_contact_relation,
              u.emergency_contact_phone, (u.photo_stored_name IS NOT NULL) AS has_photo,
              d.name AS department_name, p.name AS programme_name, b.name AS batch_name,
              s.number AS semester_number, sec.name AS section_name
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         LEFT JOIN programmes p ON p.id = u.programme_id
         LEFT JOIN batches b ON b.id = u.batch_id
         LEFT JOIN semesters s ON s.id = u.semester_id
         LEFT JOIN sections sec ON sec.id = u.section_id
        WHERE u.id = ?`,
      [req.user!.id],
    );
    res.json({ user: row });
  }),
);

authRouter.post(
  '/change-password',
  authenticate,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ current_password: z.string().min(1), new_password: z.string().min(8) }),
      req.body,
    );
    const row = await db.one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [
      req.user!.id,
    ]);
    if (!row || !verifyPassword(body.current_password, row.password_hash)) {
      throw new HttpError(400, 'Current password is incorrect');
    }
    await db.exec('UPDATE users SET password_hash = ? WHERE id = ?', [
      hashPassword(body.new_password),
      req.user!.id,
    ]);
    audit(req.user!.id, 'password_change', 'user', req.user!.id, 'Password changed');
    res.json({ ok: true });
  }),
);
