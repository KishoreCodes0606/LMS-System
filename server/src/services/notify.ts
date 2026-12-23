import { db } from '../db.js';

export interface NotificationInput {
  /** Short machine name, for example `assignment_new`. */
  type: string;
  title: string;
  body?: string | null;
  /** Client route to open, for example `/assignments/12`. */
  link?: string | null;
  courseId?: number | null;
  /**
   * Same event + same recipient writes one row only, so a retry or a double
   * submit cannot create duplicate notices.
   */
  dedupeKey?: string | null;
}

/**
 * Create one notification per recipient. A failed write is logged and skipped:
 * a notification must never break the academic operation that caused it.
 */
export async function notifyUsers(userIds: number[], input: NotificationInput): Promise<number> {
  const recipients = [...new Set(userIds)].filter((id) => Number.isInteger(id) && id > 0);
  let written = 0;
  for (const userId of recipients) {
    try {
      written += await db.exec(
        `INSERT INTO notifications (user_id, type, title, body, link, course_id, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
        [
          userId,
          input.type,
          input.title.slice(0, 200),
          input.body ? input.body.slice(0, 2000) : null,
          input.link ?? null,
          input.courseId ?? null,
          input.dedupeKey ?? null,
        ],
      );
    } catch (err) {
      console.error('Notification write failed:', (err as Error).message);
    }
  }
  return written;
}

/** Active students enrolled in one course + section. */
export async function enrolledStudentIds(courseId: number, sectionId: number): Promise<number[]> {
  const rows = await db.all<{ student_id: number }>(
    `SELECT e.student_id FROM enrollments e JOIN users u ON u.id = e.student_id
      WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active' AND u.status = 'active'`,
    [courseId, sectionId],
  );
  return rows.map((row) => row.student_id);
}

/** Active students enrolled in a course, across its sections. */
export async function courseStudentIds(courseId: number): Promise<number[]> {
  const rows = await db.all<{ student_id: number }>(
    `SELECT DISTINCT e.student_id FROM enrollments e JOIN users u ON u.id = e.student_id
      WHERE e.course_id = ? AND e.status = 'active' AND u.status = 'active'`,
    [courseId],
  );
  return rows.map((row) => row.student_id);
}

/** Teachers assigned to a course. */
export async function courseTeacherIds(courseId: number): Promise<number[]> {
  const rows = await db.all<{ teacher_id: number }>(
    `SELECT DISTINCT fc.teacher_id FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id
       JOIN sections s ON s.id = fc.section_id AND s.closed_at IS NULL
      WHERE fc.course_id = ? AND u.status = 'active'`,
    [courseId],
  );
  return rows.map((row) => row.teacher_id);
}

/** Active users by role, optionally inside one department. */
export async function userIdsByRole(roles: string[], departmentId?: number | null): Promise<number[]> {
  if (!roles.length) return [];
  const placeholders = roles.map(() => '?').join(',');
  const params: unknown[] = [...roles];
  let sql = `SELECT id FROM users WHERE status = 'active' AND role IN (${placeholders})`;
  if (departmentId) {
    sql += ' AND department_id = ?';
    params.push(departmentId);
  }
  const rows = await db.all<{ id: number }>(sql, params);
  return rows.map((row) => row.id);
}
