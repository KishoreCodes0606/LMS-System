import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';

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

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, hash: string): boolean {
  return bcrypt.compareSync(plain, hash);
}

export function signToken(user: { id: number; email: string; role: string }): string {
  return jwt.sign({ sub: String(user.id), email: user.email, role: user.role }, config.jwtSecret, {
    expiresIn: config.tokenTtlSeconds,
  });
}

export function verifyToken(token: string): { userId: number } | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    const userId = Number(payload.sub);
    if (!Number.isFinite(userId)) return null;
    return { userId };
  } catch {
    return null;
  }
}
