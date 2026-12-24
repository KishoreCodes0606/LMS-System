import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { hashAside, verifyAside } from './services/passwordWork.js';

export interface SessionUser {
  id: number;
  email: string;
  role: 'student' | 'teacher' | 'hod' | 'admin';
  full_name: string;
  department_id: number | null;
  programme_id: number | null;
  batch_id: number | null;
  semester_id: number | null;
  section_id: number | null;
  institutional_id: string;
}

/** Only for scripts and at the start. A request uses `hashPasswordAsync`. */
export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

/** Other requests are served meanwhile. */
export const hashPasswordAsync = hashAside;

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return verifyAside(plain, hash);
}

export function signToken(user: { id: number; email: string; role: string; token_version: number }): string {
  return jwt.sign({ sub: String(user.id), email: user.email, role: user.role, tv: user.token_version }, config.jwtSecret, {
    expiresIn: config.tokenTtlSeconds,
  });
}

export function verifyToken(token: string): { userId: number; tokenVersion: number } | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    const userId = Number(payload.sub);
    if (!Number.isFinite(userId)) return null;
    return { userId, tokenVersion: Number(payload.tv ?? 0) };
  } catch {
    return null;
  }
}
