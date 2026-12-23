import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canManageCourse, teacherSectionsForCourse } from '../services/access.js';

export const qrAttendanceRouter = Router();
qrAttendanceRouter.use(authenticate);

interface ClassSession {
  id: number;
  course_id: number;
  section_id: number;
  teacher_id: number;
  session_date: string;
  start_time: string | null;
  status: string;
}

interface QrSession {
  id: number;
  class_session_id: number;
  teacher_id: number;
  duration_minutes: number;
  opened_at: string;
  closes_at: string;
  status: 'open' | 'closed';
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** No 0/O or 1/I/L, so a code can be read from the back of the room. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 6;
const MAX_WRONG_CODES = 5;
const WRONG_CODE_WINDOW_MS = 10 * 60_000;

function newCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
}

function hashCode(code: string): string {
  return crypto.createHmac('sha256', config.jwtSecret).update(code).digest('hex');
}

/** Wrong short codes per student. In memory, which is enough for one API process. */
const wrongCodes = new Map<number, { count: number; resetAt: number }>();

function assertMayTryCode(studentId: number): void {
  const entry = wrongCodes.get(studentId);
  if (entry && entry.resetAt <= Date.now()) wrongCodes.delete(studentId);
  else if (entry && entry.count >= MAX_WRONG_CODES) {
    throw new HttpError(429, 'Too many wrong codes. Ask your teacher to mark you present.');
  }
}

function recordWrongCode(studentId: number): void {
  const entry = wrongCodes.get(studentId) ?? { count: 0, resetAt: Date.now() + WRONG_CODE_WINDOW_MS };
  entry.count += 1;
  wrongCodes.set(studentId, entry);
}

/** The token behind a typed code, looked up only in the student's own open classes. */
async function tokenHashForCode(studentId: number, code: string): Promise<string> {
  assertMayTryCode(studentId);
  const row = await db.one<{ token_hash: string }>(
    `SELECT t.token_hash
       FROM attendance_tokens t
       JOIN attendance_sessions s ON s.id = t.attendance_session_id AND s.status = 'open'
       JOIN class_sessions cs ON cs.id = s.class_session_id
       JOIN enrollments e ON e.course_id = cs.course_id AND e.section_id = cs.section_id
                         AND e.student_id = ? AND e.status = 'active'
      WHERE t.code_hash = ? AND t.revoked_at IS NULL`,
    [studentId, hashCode(code)],
  );
  if (!row) {
    recordWrongCode(studentId);
    throw new HttpError(400, 'This code is not right for any of your open classes. Check the current code.');
  }
  return row.token_hash;
}

function newToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

async function loadClassSession(id: number): Promise<ClassSession> {
  const row = await db.one<ClassSession>('SELECT * FROM class_sessions WHERE id = ?', [id]);
  if (!row) throw new HttpError(404, 'Class session not found');
  return row;
}

/** Only the assigned teacher or an admin may run the session. */
async function assertSessionOwner(user: { id: number; role: string }, session: ClassSession): Promise<void> {
  if (user.role === 'admin') return;
  if (user.role !== 'teacher') throw new HttpError(403, 'Only staff can run an attendance session');
  const sections = await teacherSectionsForCourse(user.id, session.course_id);
  if (Number(session.teacher_id) !== user.id && !sections.includes(Number(session.section_id))) {
    throw new HttpError(403, 'This is not your class');
  }
}

/** Read access for monitoring: assigned teacher, department HOD, admin. */
async function assertMonitor(user: { id: number; role: string; department_id: number | null }, session: ClassSession): Promise<void> {
  if (user.role === 'admin') return;
  if (user.role === 'hod') {
    if (!(await canManageCourse(user as never, session.course_id))) {
      throw new HttpError(403, 'This course is outside your department');
    }
    return;
  }
  await assertSessionOwner(user, session);
}

async function issueToken(attendanceSessionId: number, closesAt: string): Promise<{ token: string; code: string; expires_at: string }> {
  // A new token revokes earlier ones. The raw token is returned once; only its
  // hash is stored, so a database read cannot replay a code.
  await db.exec(
    'UPDATE attendance_tokens SET revoked_at = now() WHERE attendance_session_id = ? AND revoked_at IS NULL',
    [attendanceSessionId],
  );
  const token = newToken();
  const code = newCode();
  const row = await db.one<{ expires_at: string }>(
    `INSERT INTO attendance_tokens (attendance_session_id, token_hash, code_hash, expires_at)
     VALUES (?, ?, ?, LEAST(now() + interval '90 seconds', ?::timestamptz))
     RETURNING expires_at`,
    [attendanceSessionId, hashToken(token), hashCode(code), closesAt],
  );
  return { token, code, expires_at: row?.expires_at ?? closesAt };
}

qrAttendanceRouter.post(
  '/attendance-sessions',
  requireRole('teacher', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        class_session_id: z.coerce.number().int().positive(),
        duration_minutes: z.coerce.number().int().min(1).max(120).default(15),
      }),
      req.body,
    );
    const classSession = await loadClassSession(body.class_session_id);
    await assertSessionOwner(req.user!, classSession);
    if (classSession.status === 'cancelled') throw new HttpError(409, 'This class is cancelled');

    const existing = await db.one<QrSession>('SELECT * FROM attendance_sessions WHERE class_session_id = ?', [
      classSession.id,
    ]);
    if (existing && existing.status === 'open') {
      const issued = await issueToken(existing.id, existing.closes_at);
      res.json({ session: existing, ...issued });
      return;
    }
    if (existing) throw new HttpError(409, 'This class already had a QR session. Open a new class session instead.');

    const session = await db.one<QrSession>(
      `INSERT INTO attendance_sessions (class_session_id, teacher_id, duration_minutes, closes_at)
       VALUES (?, ?, ?, now() + (? || ' minutes')::interval)
       RETURNING *`,
      [classSession.id, req.user!.id, body.duration_minutes, String(body.duration_minutes)],
    );
    const issued = await issueToken(session!.id, session!.closes_at);
    audit(req.user!.id, 'open', 'attendance_session', session!.id, classSession.session_date);
    res.status(201).json({ session, ...issued });
  }),
);

qrAttendanceRouter.get(
  '/attendance-sessions',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id) || null;
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'You cannot view this course');
    const rows = await db.all(
      `SELECT qs.*, cs.session_date, cs.start_time, cs.topic, c.code, c.title, s.name AS section_name,
              (SELECT COUNT(*) FROM attendance a WHERE a.session_id = qs.class_session_id) AS checked_in
         FROM attendance_sessions qs
         JOIN class_sessions cs ON cs.id = qs.class_session_id
         JOIN courses c ON c.id = cs.course_id
         JOIN sections s ON s.id = cs.section_id
        WHERE cs.course_id = ?
        ORDER BY qs.opened_at DESC LIMIT 50`,
      [courseId],
    );
    res.json({ sessions: rows });
  }),
);

qrAttendanceRouter.get(
  '/attendance-sessions/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const session = await db.one<QrSession>('SELECT * FROM attendance_sessions WHERE id = ?', [id]);
    if (!session) throw new HttpError(404, 'Attendance session not found');
    const classSession = await loadClassSession(session.class_session_id);
    await assertMonitor(req.user!, classSession);

    const checkedIn = await db.all(
      `SELECT u.id AS student_id, u.full_name, u.institutional_id, a.status, a.marked_at, a.verification_method
         FROM attendance a JOIN users u ON u.id = a.student_id
        WHERE a.session_id = ? ORDER BY a.marked_at`,
      [classSession.id],
    );
    const pending = await db.all(
      `SELECT u.id AS student_id, u.full_name, u.institutional_id
         FROM enrollments e JOIN users u ON u.id = e.student_id
        WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active'
          AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = ? AND a.student_id = u.id)
        ORDER BY u.full_name`,
      [classSession.course_id, classSession.section_id, classSession.id],
    );
    const active = await db.one<{ expires_at: string }>(
      `SELECT expires_at FROM attendance_tokens
        WHERE attendance_session_id = ? AND revoked_at IS NULL AND expires_at > now()
        ORDER BY issued_at DESC LIMIT 1`,
      [id],
    );
    const expired = new Date(session.closes_at).getTime() <= Date.now();
    res.json({
      session: { ...session, status: expired && session.status === 'open' ? 'expired' : session.status },
      class_session: classSession,
      checked_in: checkedIn,
      pending,
      token_active: Boolean(active),
      token_expires_at: active?.expires_at ?? null,
      server_time: new Date().toISOString(),
    });
  }),
);

qrAttendanceRouter.post(
  '/attendance-sessions/:id/token',
  requireRole('teacher', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const session = await db.one<QrSession>('SELECT * FROM attendance_sessions WHERE id = ?', [id]);
    if (!session) throw new HttpError(404, 'Attendance session not found');
    const classSession = await loadClassSession(session.class_session_id);
    await assertSessionOwner(req.user!, classSession);
    if (session.status !== 'open') throw new HttpError(409, 'This session is closed');
    if (new Date(session.closes_at).getTime() <= Date.now()) throw new HttpError(409, 'This session has expired');
    const issued = await issueToken(id, session.closes_at);
    res.json(issued);
  }),
);

qrAttendanceRouter.post(
  '/attendance-sessions/:id/close',
  requireRole('teacher', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const session = await db.one<QrSession>('SELECT * FROM attendance_sessions WHERE id = ?', [id]);
    if (!session) throw new HttpError(404, 'Attendance session not found');
    const classSession = await loadClassSession(session.class_session_id);
    await assertSessionOwner(req.user!, classSession);
    const markedAbsent = await transaction(async (tx) => {
      await tx.exec("UPDATE attendance_sessions SET status = 'closed', closed_at = now() WHERE id = ?", [id]);
      await tx.exec(
        'UPDATE attendance_tokens SET revoked_at = now() WHERE attendance_session_id = ? AND revoked_at IS NULL',
        [id],
      );
      await tx.exec("UPDATE class_sessions SET status = 'completed' WHERE id = ? AND status = 'scheduled'", [
        classSession.id,
      ]);
      // Everyone enrolled gets a row. Without it an absence would not lower the percentage.
      return tx.exec(
        `INSERT INTO attendance (session_id, student_id, status, marked_by, verification_method)
         SELECT ?, e.student_id, 'absent', ?, 'qr'
           FROM enrollments e
          WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active'
         ON CONFLICT (session_id, student_id) DO NOTHING`,
        [classSession.id, req.user!.id, classSession.course_id, classSession.section_id],
      );
    });
    audit(req.user!.id, 'close', 'attendance_session', id, `${classSession.session_date}, ${markedAbsent} absent`);
    res.json({ ok: true, marked_absent: markedAbsent });
  }),
);

/** A student scans the QR code and posts the token. Identity comes from the session only. */
qrAttendanceRouter.post(
  '/attendance/check-in',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ token: z.string().trim().min(CODE_LENGTH).max(200) }), req.body);
    const typed = body.token.replace(/[\s-]/g, '').toUpperCase();
    const tokenHash =
      typed.length === CODE_LENGTH ? await tokenHashForCode(req.user!.id, typed) : hashToken(body.token);

    const token = await db.one<{
      id: number;
      attendance_session_id: number;
      expires_at: string;
      revoked_at: string | null;
      status: string;
      closes_at: string;
      class_session_id: number;
    }>(
      `SELECT t.id, t.attendance_session_id, t.expires_at, t.revoked_at, s.status, s.closes_at, s.class_session_id
         FROM attendance_tokens t JOIN attendance_sessions s ON s.id = t.attendance_session_id
        WHERE t.token_hash = ?`,
      [tokenHash],
    );
    if (!token) throw new HttpError(400, 'This code is not valid. Ask your teacher for the current code.');
    if (token.revoked_at) throw new HttpError(409, 'This code has been replaced. Scan the current code.');
    if (new Date(token.expires_at).getTime() <= Date.now()) {
      throw new HttpError(409, 'This code has expired. Scan the current code.');
    }
    if (token.status !== 'open' || new Date(token.closes_at).getTime() <= Date.now()) {
      throw new HttpError(409, 'Attendance for this class is closed');
    }

    const classSession = await loadClassSession(token.class_session_id);
    if (classSession.status === 'cancelled') throw new HttpError(409, 'This class is cancelled');

    const enrolled = await db.one(
      `SELECT 1 AS ok FROM enrollments
        WHERE student_id = ? AND course_id = ? AND section_id = ? AND status = 'active'`,
      [req.user!.id, classSession.course_id, classSession.section_id],
    );
    if (!enrolled) throw new HttpError(403, 'You are not enrolled in this class');

    const written = await db.exec(
      `INSERT INTO attendance (session_id, student_id, status, marked_by, marked_at, verification_method)
       VALUES (?, ?, 'present', ?, now(), 'qr')
       ON CONFLICT (session_id, student_id) DO NOTHING`,
      [classSession.id, req.user!.id, classSession.teacher_id],
    );
    if (!written) throw new HttpError(409, 'Your attendance is already recorded for this class');

    audit(req.user!.id, 'check_in', 'attendance', classSession.id, `QR attendance session ${token.attendance_session_id}`);
    res.json({
      ok: true,
      course_id: classSession.course_id,
      session_id: classSession.id,
      session_date: classSession.session_date,
      checked_in_at: new Date().toISOString(),
    });
  }),
);
