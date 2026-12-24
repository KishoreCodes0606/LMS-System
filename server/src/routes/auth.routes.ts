import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { hashPassword, signToken, verifyPassword } from '../auth.js';
import { asyncHandler, HttpError, parse } from '../http.js';
import { authenticate } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { clearFailures, recordFailure, retryAfterSeconds } from '../services/loginGuard.js';

export const authRouter = Router();

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({ email: z.string().min(3), password: z.string().min(1) }),
      req.body,
    );
    const account = body.email.trim().toLowerCase();
    const wait = retryAfterSeconds(account);
    if (wait > 0) {
      res.setHeader('retry-after', String(wait));
      throw new HttpError(429, `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} minutes.`);
    }
    const row = await db.one('SELECT * FROM users WHERE lower(email) = ?', [account]);
    if (!row || !(await verifyPassword(body.password, String(row.password_hash)))) {
      recordFailure(account);
      throw new HttpError(401, 'Invalid email or password.');
    }
    clearFailures(account);
    if (row.status !== 'active') throw new HttpError(403, 'This account is not active');
    const token = signToken({ id: Number(row.id), email: String(row.email), role: String(row.role), token_version: Number(row.token_version) });
    audit(Number(row.id), 'login', 'user', Number(row.id), 'User signed in');
    const { password_hash: _hash, token_version: _version, photo_stored_name: _photo, ...safe } = row;
    res.json({ token, user: safe });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const row = await db.one(
      `SELECT u.id, u.full_name, u.email, u.role, u.institutional_id, u.phone, u.address, u.status, u.must_change_password,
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
    if (body.new_password === body.current_password) throw new HttpError(400, 'Choose a password that is different from the old one');
    const row = await db.one<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [
      req.user!.id,
    ]);
    if (!row || !(await verifyPassword(body.current_password, row.password_hash))) {
      throw new HttpError(400, 'Current password is incorrect');
    }
    const updated = await db.one<{ token_version: number }>(
      'UPDATE users SET password_hash = ?, token_version = token_version + 1, must_change_password = FALSE WHERE id = ? RETURNING token_version',
      [hashPassword(body.new_password), req.user!.id],
    );
    audit(req.user!.id, 'password_change', 'user', req.user!.id, 'Password changed');
    // Other devices are signed out. This one continues with a new token.
    res.json({ ok: true, token: signToken({ ...req.user!, token_version: updated!.token_version }) });
  }),
);
