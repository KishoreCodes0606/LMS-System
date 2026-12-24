import type { NextFunction, Request, Response } from 'express';
import { db } from '../db.js';
import { remember } from '../services/memory.js';
import { HttpError } from '../http.js';
import { verifyToken, type SessionUser } from '../auth.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

/** All that works with a password somebody else chose. */
const OPEN_BEFORE_CHANGE = new Set(['/api/auth/me', '/api/auth/change-password', '/api/settings']);

const userOf = remember(['users'], 5000, (id: number) =>
  db.one(
    `SELECT id, email, role, full_name, department_id, programme_id, batch_id, semester_id,
            section_id, institutional_id, status, token_version, must_change_password
       FROM users WHERE id = ?`,
    [id],
  ),
);

async function loadUser(id: number, tokenVersion: number): Promise<SessionUser | null> {
  const row = await userOf(id);
  if (!row || row.status !== 'active' || Number(row.token_version) !== tokenVersion) return null;
  // A copy, so that no request can change what the next one gets.
  return { ...row } as unknown as SessionUser;
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(new HttpError(401, 'Authentication required'));
    return;
  }
  const payload = verifyToken(header.slice(7));
  if (!payload) {
    next(new HttpError(401, 'Session expired or invalid'));
    return;
  }
  loadUser(payload.userId, payload.tokenVersion)
    .then((user) => {
      if (!user) {
        next(new HttpError(401, 'Session ended. Please sign in again.'));
        return;
      }
      if ((user as SessionUser & { must_change_password?: boolean }).must_change_password && !OPEN_BEFORE_CHANGE.has(req.originalUrl.split('?')[0])) {
        next(new HttpError(403, 'Choose your own password first'));
        return;
      }
      req.user = user;
      next();
    })
    .catch(next);
}

export function requireRole(...roles: SessionUser['role'][]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new HttpError(401, 'Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new HttpError(403, 'You do not have permission for this action'));
      return;
    }
    next();
  };
}
