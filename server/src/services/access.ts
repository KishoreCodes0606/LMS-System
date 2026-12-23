import { db } from '../db.js';
import type { SessionUser } from '../auth.js';

/** Course + section pairs the user may read, based on role scope. */
export interface Scope {
  courseIds: number[];
  sectionIds: number[];
  all: boolean;
}

/** Running, or reopened by an administrator so that marks can be corrected. */
export const openSection = (s: string): string => `(${s}.closed_at IS NULL OR ${s}.reopened_until > now())`;

type ClassRow = { course_id: number; section_id: number };

const toScope = (rows: ClassRow[]): Scope => ({
  courseIds: [...new Set(rows.map((r) => r.course_id))],
  sectionIds: [...new Set(rows.map((r) => r.section_id))],
  all: false,
});

/** Running classes of a teacher. A finished semester is reached through its own list. */
export async function teacherScope(userId: number): Promise<Scope> {
  return toScope(
    await db.all<ClassRow>(
      `SELECT fc.course_id, fc.section_id FROM faculty_courses fc JOIN sections s ON s.id = fc.section_id
        WHERE fc.teacher_id = ? AND ${openSection('s')}`,
      [userId],
    ),
  );
}

export async function studentScope(userId: number): Promise<Scope> {
  return toScope(
    await db.all<ClassRow>("SELECT course_id, section_id FROM enrollments WHERE student_id = ? AND status = 'active'", [userId]),
  );
}

export async function departmentCourseIds(departmentId: number | null): Promise<number[]> {
  if (!departmentId) return [];
  const rows = await db.all<{ id: number }>('SELECT id FROM courses WHERE department_id = ?', [
    departmentId,
  ]);
  return rows.map((r) => r.id);
}

export async function scopeFor(user: SessionUser): Promise<Scope> {
  if (user.role === 'admin') return { courseIds: [], sectionIds: [], all: true };
  if (user.role === 'hod') {
    // The department's own subjects, those its sections take from others, and those the HOD teaches.
    const rows = await db.all<{ id: number }>(
      `SELECT id FROM courses WHERE department_id = ?
       UNION SELECT k.course_id FROM classes k JOIN sections s ON s.id = k.section_id AND ${openSection('s')}
               JOIN programmes p ON p.id = s.programme_id WHERE p.department_id = ?
       UNION SELECT fc.course_id FROM faculty_courses fc JOIN sections s ON s.id = fc.section_id AND ${openSection('s')}
              WHERE fc.teacher_id = ?`,
      [user.department_id, user.department_id, user.id],
    );
    return { courseIds: rows.map((r) => r.id), sectionIds: [], all: false };
  }
  if (user.role === 'teacher') return teacherScope(user.id);
  return studentScope(user.id);
}

/** Open the page of a course, also one from a finished semester. */
export async function canAccessCourse(user: SessionUser, courseId: number): Promise<boolean> {
  if ((await scopeFor(user)).courseIds.includes(courseId) || user.role === 'admin') return true;
  if (user.role === 'student') {
    return Boolean(
      await db.one("SELECT 1 AS ok FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'completed'", [user.id, courseId]),
    );
  }
  return Boolean(await db.one('SELECT 1 AS ok FROM faculty_courses WHERE teacher_id = ? AND course_id = ?', [user.id, courseId]));
}

/**
 * Course-wide work: the subject record, notes for every section, question drafts, the course map.
 * For the HOD of the subject's department and for anyone teaching it now.
 */
export async function canManageCourse(user: SessionUser, courseId: number): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (user.role === 'hod' && (await departmentCourseIds(user.department_id)).includes(courseId)) return true;
  if (user.role !== 'teacher' && user.role !== 'hod') return false;
  return (await teacherScope(user.id)).courseIds.includes(courseId);
}

/**
 * One rule for reading a class, as SQL on `x`, which has course_id and section_id. Used for lists
 * and for single checks: the class teacher, the HOD of the students, and the HOD of the subject.
 */
export function classReach(user: SessionUser, x: string): { sql: string; params: unknown[] } {
  if (user.role === 'admin') return { sql: 'TRUE', params: [] };
  const teaches = `EXISTS (SELECT 1 FROM faculty_courses rf WHERE rf.teacher_id = ?
                    AND rf.course_id = ${x}.course_id AND rf.section_id = ${x}.section_id)`;
  if (user.role === 'teacher') return { sql: teaches, params: [user.id] };
  if (user.role !== 'hod') return { sql: 'FALSE', params: [] };
  return {
    sql: `(${teaches}
      OR EXISTS (SELECT 1 FROM courses rc WHERE rc.id = ${x}.course_id AND rc.department_id = ?)
      OR EXISTS (SELECT 1 FROM sections rs JOIN programmes rp ON rp.id = rs.programme_id
                  WHERE rs.id = ${x}.section_id AND rp.department_id = ?))`,
    params: [user.id, user.department_id, user.department_id],
  };
}

export async function canReadClass(user: SessionUser, courseId: number, sectionId: number): Promise<boolean> {
  const reach = classReach(user, 'x');
  return Boolean(
    await db.one(`SELECT 1 AS ok FROM (SELECT ?::int AS course_id, ?::int AS section_id) x WHERE ${reach.sql}`, [
      courseId,
      sectionId,
      ...reach.params,
    ]),
  );
}

/**
 * Class work: attendance, assignments, quizzes, questions and marks. Only the people who teach the
 * class, HODs among them, and administrators. Overseeing a class does not allow marking it.
 */
export async function canManageClass(
  user: SessionUser,
  courseId: number,
  sectionId: number | null,
): Promise<boolean> {
  if (sectionId === null) return canManageCourse(user, courseId);
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher' && user.role !== 'hod') return false;
  return (await teacherSectionsForCourse(user.id, courseId)).includes(Number(sectionId));
}

/** Set up a section: its subjects, teachers, timetable and students. For the HOD of its programme. */
export async function canSetUpSection(user: SessionUser, sectionId: number): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (user.role !== 'hod') return false;
  return Boolean(
    await db.one(
      `SELECT 1 AS ok FROM sections s JOIN programmes p ON p.id = s.programme_id WHERE s.id = ? AND p.department_id = ?`,
      [sectionId, user.department_id],
    ),
  );
}

/**
 * SQL: `row` belongs to the same subject and semester as enrolment `e`, in any section. A student who
 * repeats a subject is not measured on last year, and one who changed section keeps earlier marks.
 */
export const sameTerm = (row: string, e: string): string => `${row}.course_id = ${e}.course_id AND EXISTS (
  SELECT 1 FROM sections ts JOIN sections te ON te.semester_id = ts.semester_id
   WHERE ts.id = ${row}.section_id AND te.id = ${e}.section_id)`;

/** Audiences of study material that a role may read. */
export function visibleAudiences(role: SessionUser['role']): string[] {
  return role === 'student' ? ['students', 'all'] : ['students', 'faculty', 'all'];
}

/** A student reads material of the whole course or of their own section. */
export async function canReadResource(
  user: SessionUser,
  resource: { course_id: number; section_id: number | null; audience: string },
): Promise<boolean> {
  if (!(await canAccessCourse(user, Number(resource.course_id)))) return false;
  if (!visibleAudiences(user.role).includes(resource.audience)) return false;
  if (user.role !== 'student' || resource.section_id === null) return true;
  return isEnrolled(user.id, Number(resource.course_id), Number(resource.section_id));
}

/** The same rule as `canReadResource` as a SQL filter on `alias`, for lists. */
export function readableResourceFilter(user: SessionUser, alias: string): { sql: string; params: unknown[] } {
  const audiences = visibleAudiences(user.role);
  const filter = {
    sql: `${alias}.audience IN (${audiences.map(() => '?').join(',')})`,
    params: [...audiences] as unknown[],
  };
  if (user.role === 'student') {
    filter.sql += ` AND (${alias}.section_id IS NULL OR EXISTS (
      SELECT 1 FROM enrollments en
       WHERE en.student_id = ? AND en.course_id = ${alias}.course_id
         AND en.section_id = ${alias}.section_id AND en.status IN ('active', 'completed')))`;
    filter.params.push(user.id);
  }
  return filter;
}

/** Section ids a teacher is assigned to for one course. */
export async function teacherSectionsForCourse(teacherId: number, courseId: number): Promise<number[]> {
  const rows = await db.all<{ section_id: number }>(
    'SELECT section_id FROM faculty_courses WHERE teacher_id = ? AND course_id = ?',
    [teacherId, courseId],
  );
  return rows.map((r) => r.section_id);
}

/** May read the class: also after its semester has finished. */
export async function isEnrolled(studentId: number, courseId: number, sectionId: number): Promise<boolean> {
  return Boolean(
    await db.one(
      `SELECT 1 AS ok FROM enrollments
        WHERE student_id = ? AND course_id = ? AND section_id = ? AND status IN ('active', 'completed')`,
      [studentId, courseId, sectionId],
    ),
  );
}

/** May still hand in work and answer. */
export async function isActiveInClass(studentId: number, courseId: number, sectionId: number): Promise<boolean> {
  return Boolean(
    await db.one("SELECT 1 AS ok FROM enrollments WHERE student_id = ? AND course_id = ? AND section_id = ? AND status = 'active'", [
      studentId,
      courseId,
      sectionId,
    ]),
  );
}
