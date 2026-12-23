import { db, type Queryable } from '../db.js';
import { HttpError } from '../http.js';

/** A section by its full name. "A" alone means nothing once there are two batches. */
export const sectionLabel = (s = 's', p = 'p', b = 'b', sem = 'sem'): string =>
  `${p}.code || ' ' || ${b}.name || ', semester ' || ${sem}.number || ', section ' || ${s}.name`;

export const sectionJoins = (s = 's'): string => `JOIN programmes p ON p.id = ${s}.programme_id
  JOIN batches b ON b.id = ${s}.batch_id JOIN semesters sem ON sem.id = ${s}.semester_id`;

/** All setup changes of timetables and moves wait for each other, so two people cannot both win a slot. */
export const lockTimetable = (tx: Queryable) => tx.exec("SELECT pg_advisory_xact_lock(hashtext('timetable'))");

/**
 * Give every student of a section its compulsory subjects, and take away the ones the rule gave
 * them earlier that no longer apply. Repeating it changes nothing. It never deletes a row and
 * never undoes what a person decided, such as a dropped or added subject.
 */
export async function syncEnrolments(tx: Queryable, sectionId: number | null, studentId: number | null = null): Promise<{ added: number; dropped: number }> {
  const dropped = await tx.exec(
    `UPDATE enrollments e SET status = 'dropped' FROM sections s
      WHERE s.id = e.section_id AND s.closed_at IS NULL AND e.status = 'active' AND e.decided_by = 'rule'
        AND (e.section_id = ?::int OR e.student_id = ?::int)
        AND NOT EXISTS (SELECT 1 FROM users u JOIN classes k ON k.section_id = u.section_id AND k.kind = 'compulsory'
             WHERE u.id = e.student_id AND u.role = 'student' AND k.section_id = e.section_id AND k.course_id = e.course_id)`,
    [sectionId, studentId],
  );
  if (!sectionId) return { added: 0, dropped };
  const added = await tx.exec(
    `INSERT INTO enrollments (student_id, course_id, section_id, semester_id, decided_by)
     SELECT u.id, k.course_id, s.id, s.semester_id, 'rule'
       FROM sections s JOIN classes k ON k.section_id = s.id AND k.kind = 'compulsory'
       JOIN users u ON u.section_id = s.id AND u.role = 'student' AND u.status = 'active'
      WHERE s.id = ? AND s.closed_at IS NULL AND (?::int IS NULL OR u.id = ?::int)
        AND NOT EXISTS (SELECT 1 FROM enrollments o JOIN sections os ON os.id = o.section_id AND os.closed_at IS NULL
             WHERE o.student_id = u.id AND o.course_id = k.course_id AND o.section_id <> s.id AND o.status = 'active')
     ON CONFLICT (student_id, course_id, section_id, semester_id) DO UPDATE SET status = 'active'
      WHERE enrollments.decided_by = 'rule' AND enrollments.status = 'dropped'`,
    [sectionId, studentId, studentId],
  );
  return { added, dropped };
}

/**
 * Put a student in a section, or in none. Programme, batch and semester always follow the section.
 * Electives and dropped subjects go along when the new section runs the subject. The others stay
 * as they are and are returned, so that somebody can settle them.
 */
export async function placeStudent(tx: Queryable, studentId: number, sectionId: number | null): Promise<string[]> {
  const student = await tx.one<{ section_id: number | null; role: string }>('SELECT section_id, role FROM users WHERE id = ? FOR UPDATE', [studentId]);
  if (!student) throw new HttpError(404, 'Student not found');
  if (student.role !== 'student') throw new HttpError(400, 'Only a student can be placed in a section');
  const old = student.section_id;
  if (sectionId) {
    const section = await tx.one<{ programme_id: number; batch_id: number; semester_id: number; department_id: number; closed_at: string | null }>(
      `SELECT s.*, p.department_id FROM sections s JOIN programmes p ON p.id = s.programme_id WHERE s.id = ? FOR SHARE OF s`,
      [sectionId],
    );
    if (!section) throw new HttpError(400, 'Section does not exist');
    if (section.closed_at) throw new HttpError(409, 'That section has finished its semester. Choose a running one.');
    if (old && old !== sectionId) {
      const carried = await tx.all<{ course_id: number }>(
        `INSERT INTO enrollments (student_id, course_id, section_id, semester_id, status, decided_by)
         SELECT e.student_id, e.course_id, k.section_id, ?, e.status, 'person'
           FROM enrollments e JOIN classes k ON k.section_id = ? AND k.course_id = e.course_id
           JOIN sections s ON s.id = e.section_id AND s.closed_at IS NULL
          WHERE e.student_id = ? AND e.section_id = ? AND e.decided_by = 'person' AND e.status <> 'completed'
         ON CONFLICT (student_id, course_id, section_id, semester_id)
         DO UPDATE SET status = excluded.status, decided_by = 'person'
         RETURNING course_id`,
        [section.semester_id, sectionId, studentId, old],
      );
      if (carried.length) {
        await tx.exec("UPDATE enrollments SET status = 'dropped', decided_by = 'rule' WHERE student_id = ? AND section_id = ? AND course_id = ANY(?::int[])", [
          studentId,
          old,
          carried.map((row) => row.course_id),
        ]);
      }
    }
    await tx.exec('UPDATE users SET section_id = ?, semester_id = ?, batch_id = ?, programme_id = ?, department_id = ? WHERE id = ?', [
      sectionId,
      section.semester_id,
      section.batch_id,
      section.programme_id,
      section.department_id,
      studentId,
    ]);
  } else {
    await tx.exec('UPDATE users SET section_id = NULL, semester_id = NULL WHERE id = ?', [studentId]);
  }
  await syncEnrolments(tx, sectionId, studentId);
  if (!old || old === sectionId) return [];
  const left = await tx.all<{ code: string }>(
    `SELECT c.code FROM enrollments e JOIN courses c ON c.id = e.course_id
      WHERE e.student_id = ? AND e.section_id = ? AND e.status = 'active' AND e.decided_by = 'person' ORDER BY c.code`,
    [studentId, old],
  );
  return left.map((row) => row.code);
}

const RECORD_NAMES: Record<string, string> = {
  class_sessions: 'classes held or planned',
  faculty_courses: 'assigned teachers',
  enrollments: 'enrolments',
  timetable: 'timetable slots',
  users: 'people',
  programme_courses: 'a programme plan',
  live_polls: 'class questions',
  practice_questions: 'practice questions',
  ai_quizzes: 'question drafts',
  exams: 'examinations',
  resources: 'study material',
  announcements: 'notices',
  semester_moves: 'semester changes',
  semester_move_students: 'semester changes',
  course_maps: 'a course map',
  concepts: 'a course map',
};

/**
 * Refuse to delete something that anything else refers to. The list of tables comes from the
 * database itself, so a table added later cannot be forgotten here and lose records quietly.
 */
export async function assertUnused(table: string, id: number, what: string, ignore: string[] = []): Promise<void> {
  const refs = await db.all<{ child: string; col: string }>(
    `SELECT c.conrelid::regclass::text AS child, a.attname AS col
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = to_regclass(?)`,
    [table],
  );
  const used = new Set<string>();
  for (const { child, col } of refs) {
    if (ignore.includes(child)) continue;
    if (await db.one(`SELECT 1 AS ok FROM ${child} WHERE ${col} = ? LIMIT 1`, [id])) used.add(RECORD_NAMES[child] ?? child.replace(/_/g, ' '));
  }
  if (used.size) throw new HttpError(409, `This ${what} still has ${[...used].slice(0, 4).join(', ')}, so it cannot be deleted.`);
}
