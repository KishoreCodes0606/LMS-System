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
