import { db } from '../db.js';
import type { SessionUser } from '../auth.js';

/** Course + section pairs the user may read, based on role scope. */
export interface Scope {
  courseIds: number[];
  sectionIds: number[];
  all: boolean;
}

export async function teacherScope(userId: number): Promise<Scope> {
  const rows = await db.all<{ course_id: number; section_id: number }>(
    'SELECT course_id, section_id FROM faculty_courses WHERE teacher_id = ?',
    [userId],
  );
  return {
    courseIds: [...new Set(rows.map((r) => r.course_id))],
    sectionIds: [...new Set(rows.map((r) => r.section_id))],
    all: false,
  };
}

export async function studentScope(userId: number): Promise<Scope> {
  const rows = await db.all<{ course_id: number; section_id: number }>(
    "SELECT course_id, section_id FROM enrollments WHERE student_id = ? AND status = 'active'",
    [userId],
  );
  return {
    courseIds: [...new Set(rows.map((r) => r.course_id))],
    sectionIds: [...new Set(rows.map((r) => r.section_id))],
    all: false,
  };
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
    return { courseIds: await departmentCourseIds(user.department_id), sectionIds: [], all: false };
  }
  if (user.role === 'teacher') return teacherScope(user.id);
  return studentScope(user.id);
}

export async function canAccessCourse(user: SessionUser, courseId: number): Promise<boolean> {
  if (user.role === 'admin') return true;
  const scope = await scopeFor(user);
  return scope.courseIds.includes(courseId);
}

export async function canManageCourse(user: SessionUser, courseId: number): Promise<boolean> {
  if (user.role === 'admin') return true;
  if (user.role === 'hod') return (await departmentCourseIds(user.department_id)).includes(courseId);
  if (user.role !== 'teacher') return false;
  return (await teacherScope(user.id)).courseIds.includes(courseId);
}

/**
 * A teacher manages a class, which is one course in one section. A record with no
 * section belongs to the whole course.
 */
export async function canManageClass(
  user: SessionUser,
  courseId: number,
  sectionId: number | null,
): Promise<boolean> {
  if (user.role !== 'teacher' || sectionId === null) return canManageCourse(user, courseId);
  return (await teacherSectionsForCourse(user.id, courseId)).includes(Number(sectionId));
}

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
         AND en.section_id = ${alias}.section_id AND en.status = 'active'))`;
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

export async function isEnrolled(
  studentId: number,
  courseId: number,
  sectionId: number,
): Promise<boolean> {
  const row = await db.one(
    `SELECT 1 AS ok FROM enrollments
      WHERE student_id = ? AND course_id = ? AND section_id = ? AND status = 'active'`,
    [studentId, courseId, sectionId],
  );
  return Boolean(row);
}
