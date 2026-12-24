import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { SessionUser } from '../auth.js';
import { hashPasswordAsync } from '../auth.js';
import { db, transaction, type Queryable } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { canAccessCourse, canManageClass, canReadClass, canSetUpSection, classReach, openSection } from '../services/access.js';
import { audit } from '../services/audit.js';
import { lockTimetable, placeStudent, sectionJoins, sectionLabel, syncEnrolments } from '../services/enrolment.js';
import { enrolledStudentIds, notifyUsers } from '../services/notify.js';

/**
 * Everything between "a section exists" and "its classes are running": the programme plan, the
 * subjects of a section, their teachers, students and weekly timetable. For the HOD of the
 * programme and for administrators.
 */
export const setupRouter = Router();
setupRouter.use(authenticate);

const planners = requireRole('hod', 'admin');
const id = z.coerce.number().int().positive();
const KIND = z.enum(['compulsory', 'elective']);

interface SectionRow {
  id: number;
  name: string;
  programme_id: number;
  batch_id: number;
  semester_id: number;
  semester_number: number;
  academic_year: string;
  department_id: number;
  closed_at: string | null;
  label: string;
}

const sectionSelect = `SELECT s.*, sem.number AS semester_number, sem.academic_year, p.department_id, p.code AS programme_code,
                              b.name AS batch_name, ${sectionLabel()} AS label
                         FROM sections s ${sectionJoins()}`;

async function sectionFor(user: SessionUser, sectionId: number, change = true): Promise<SectionRow> {
  const section = await db.one<SectionRow>(`${sectionSelect} WHERE s.id = ?`, [sectionId]);
  if (!section) throw new HttpError(404, 'Section not found');
  if (!(await canSetUpSection(user, sectionId))) throw new HttpError(403, 'Only the HOD of this programme or an administrator can set up this section');
  if (change && section.closed_at) throw new HttpError(409, 'This semester is finished, so its records cannot be changed.');
  return section;
}

// ---- What a programme takes in each semester -----------------------------------

async function canPlan(user: SessionUser, programmeId: number): Promise<void> {
  const programme = await db.one<{ department_id: number }>('SELECT department_id FROM programmes WHERE id = ?', [programmeId]);
  if (!programme) throw new HttpError(404, 'Programme not found');
  if (user.role !== 'admin' && programme.department_id !== user.department_id) throw new HttpError(403, 'This programme belongs to another department');
}

setupRouter.get(
  '/programmes/:id/plan',
  planners,
  asyncHandler(async (req, res) => {
    const programmeId = intParam(req.params.id);
    await canPlan(req.user!, programmeId);
    res.json({
      plan: await db.all(
        `SELECT pc.course_id, pc.semester_number, pc.kind, c.code, c.title, c.credits, d.code AS department_code
           FROM programme_courses pc JOIN courses c ON c.id = pc.course_id JOIN departments d ON d.id = c.department_id
          WHERE pc.programme_id = ? ORDER BY pc.semester_number, pc.kind, c.code`,
        [programmeId],
      ),
    });
  }),
);

setupRouter.put(
  '/programmes/:id/plan',
  planners,
  asyncHandler(async (req, res) => {
    const programmeId = intParam(req.params.id);
    await canPlan(req.user!, programmeId);
    const body = parse(
      z.object({ semester_number: z.coerce.number().int().min(1).max(12), courses: z.array(z.object({ course_id: id, kind: KIND })).max(40) }),
      req.body,
    );
    await transaction(async (tx) => {
      await tx.exec('DELETE FROM programme_courses WHERE programme_id = ? AND semester_number = ?', [programmeId, body.semester_number]);
      for (const course of body.courses) {
        await tx.exec(
          `INSERT INTO programme_courses (programme_id, course_id, semester_number, kind) VALUES (?, ?, ?, ?)
           ON CONFLICT (programme_id, course_id, semester_number) DO UPDATE SET kind = excluded.kind`,
          [programmeId, course.course_id, body.semester_number, course.kind],
        );
      }
    });
    audit(req.user!.id, 'update', 'programme_plan', programmeId, `semester ${body.semester_number}, ${body.courses.length} subjects`);
    res.json({ ok: true });
  }),
);

/** Start a section with the subjects its programme takes in that semester. */
export async function copyPlan(tx: Queryable, sectionId: number): Promise<number> {
  return tx.exec(
    `INSERT INTO classes (section_id, course_id, kind)
     SELECT s.id, pc.course_id, pc.kind FROM sections s JOIN semesters sem ON sem.id = s.semester_id
       JOIN programme_courses pc ON pc.programme_id = s.programme_id AND pc.semester_number = sem.number
      WHERE s.id = ? ON CONFLICT DO NOTHING`,
    [sectionId],
  );
}

// ---- One section ------------------------------------------------------------------

/** What still has to happen before the classes of a section can run, in the order to do it. */
export interface Missing {
  kind: 'subjects' | 'teacher' | 'students' | 'timetable';
  text: string;
}

function missingFor(row: { classes: number; untaught: string | null; unscheduled: string | null; students: number }): Missing[] {
  const missing: Missing[] = [];
  if (!Number(row.classes)) missing.push({ kind: 'subjects', text: 'No subjects yet' });
  if (row.untaught) missing.push({ kind: 'teacher', text: `No teacher for ${row.untaught}` });
  if (!Number(row.students)) missing.push({ kind: 'students', text: 'No students yet' });
  if (row.unscheduled) missing.push({ kind: 'timetable', text: `Not in the timetable: ${row.unscheduled}` });
  return missing;
}

const readiness = `
  (SELECT COUNT(*) FROM classes k WHERE k.section_id = s.id) AS classes,
  (SELECT COUNT(*) FROM users u WHERE u.section_id = s.id AND u.role = 'student' AND u.status = 'active') AS students,
  (SELECT string_agg(c.code, ', ' ORDER BY c.code) FROM classes k JOIN courses c ON c.id = k.course_id
    WHERE k.section_id = s.id AND NOT EXISTS (SELECT 1 FROM faculty_courses fc JOIN users t ON t.id = fc.teacher_id AND t.status = 'active'
          WHERE fc.section_id = s.id AND fc.course_id = k.course_id)) AS untaught,
  (SELECT string_agg(c.code, ', ' ORDER BY c.code) FROM classes k JOIN courses c ON c.id = k.course_id
    WHERE k.section_id = s.id AND NOT EXISTS (SELECT 1 FROM timetable t WHERE t.section_id = s.id AND t.course_id = k.course_id)) AS unscheduled`;

type ReadinessRow = { id: number; label: string; classes: number; students: number; untaught: string | null; unscheduled: string | null };

/** Sections of a department (or all) with what they still need. */
export async function sectionsWithReadiness(departmentId: number | null) {
  const rows = await db.all<ReadinessRow>(
    `SELECT s.id, s.name, s.batch_id, s.semester_id, s.programme_id, s.closed_at, s.reopened_until, s.reopen_reason,
            sem.number AS semester_number, sem.academic_year, p.code AS programme_code, b.name AS batch_name, ${sectionLabel()} AS label, ${readiness}
       FROM sections s ${sectionJoins()}
      WHERE (?::int IS NULL OR p.department_id = ?::int)
      ORDER BY s.closed_at IS NOT NULL, p.code, b.start_year DESC, sem.number, s.name`,
    [departmentId, departmentId],
  );
  return rows.map(({ untaught, unscheduled, ...row }) => ({ ...row, missing: missingFor({ ...row, untaught, unscheduled }) }));
}

const NOT_PLACED = `u.role = 'student' AND u.status = 'active'
   AND (u.section_id IS NULL OR EXISTS (SELECT 1 FROM sections cs WHERE cs.id = u.section_id AND cs.closed_at IS NOT NULL))
   AND NOT EXISTS (SELECT 1 FROM semester_move_students ms JOIN semester_moves m ON m.id = ms.move_id AND m.undone_at IS NULL
                    WHERE ms.student_id = u.id AND ms.outcome = 'finished')`;

setupRouter.get(
  '/setup',
  planners,
  asyncHandler(async (req, res) => {
    const departmentId = req.user!.role === 'admin' ? null : (req.user!.department_id ?? -1);
    const [sections, unplaced, counts] = await Promise.all([
      sectionsWithReadiness(departmentId),
      db.all(
        `SELECT u.id, u.full_name, u.institutional_id, p.code AS programme_code, b.name AS batch_name
           FROM users u LEFT JOIN programmes p ON p.id = u.programme_id LEFT JOIN batches b ON b.id = u.batch_id
          WHERE ${NOT_PLACED} AND (?::int IS NULL OR u.department_id = ?::int) ORDER BY u.full_name`,
        [departmentId, departmentId],
      ),
      db.one(
        `SELECT (SELECT COUNT(*) FROM departments) AS departments, (SELECT COUNT(*) FROM programmes) AS programmes,
                (SELECT COUNT(*) FROM batches) AS batches, (SELECT COUNT(*) FROM semesters) AS semesters,
                (SELECT COUNT(*) FROM sections WHERE closed_at IS NULL) AS sections, (SELECT COUNT(*) FROM courses) AS courses,
                (SELECT COUNT(*) FROM users WHERE role = 'hod' AND status = 'active') AS hods,
                (SELECT COUNT(*) FROM users WHERE role IN ('teacher', 'hod') AND status = 'active') AS teachers`,
      ),
    ]);
    res.json({ sections, unplaced, counts });
  }),
);

setupRouter.get(
  '/sections/:id/setup',
  planners,
  asyncHandler(async (req, res) => {
    const section = await sectionFor(req.user!, intParam(req.params.id), false);
    const [ready, classes, teachers, students, choices, timetable, others] = await Promise.all([
      db.one<ReadinessRow>(`SELECT s.id, ${readiness} FROM sections s WHERE s.id = ?`, [section.id]),
      db.all<{ course_id: number }>(
        `SELECT k.course_id, k.kind, c.code, c.title, c.credits, d.code AS department_code,
                (SELECT COUNT(*) FROM enrollments e WHERE e.section_id = k.section_id AND e.course_id = k.course_id AND e.status = 'active') AS students,
                (SELECT COUNT(*) FROM timetable t WHERE t.section_id = k.section_id AND t.course_id = k.course_id) AS slots
           FROM classes k JOIN courses c ON c.id = k.course_id JOIN departments d ON d.id = c.department_id
          WHERE k.section_id = ? ORDER BY k.kind, c.code`,
        [section.id],
      ),
      db.all<{ course_id: number }>(
        `SELECT fc.course_id, u.id, u.full_name, u.status, d.code AS department_code
           FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id LEFT JOIN departments d ON d.id = u.department_id
          WHERE fc.section_id = ? ORDER BY fc.id`,
        [section.id],
      ),
      db.all<{ id: number }>(
        `SELECT u.id, u.full_name, u.institutional_id, u.status FROM users u
          WHERE u.section_id = ? AND u.role = 'student' ORDER BY u.full_name`,
        [section.id],
      ),
      // Subjects a person decided on: electives, repeated subjects, and dropped ones. Also students
      // of other sections who take a subject here.
      db.all(
        `SELECT e.id, e.student_id, e.course_id, e.section_id, e.status, c.code, u.full_name, u.institutional_id,
                e.section_id = ? AS here, u.section_id = ? AS member, os.name AS section_name
           FROM enrollments e JOIN users u ON u.id = e.student_id JOIN courses c ON c.id = e.course_id
           JOIN sections os ON os.id = e.section_id AND (os.closed_at IS NULL OR os.id = ?)
          WHERE (e.section_id = ? OR u.section_id = ?) AND (u.section_id IS DISTINCT FROM ?::int OR e.decided_by = 'person')
            AND NOT (e.status = 'dropped' AND e.decided_by = 'rule')
          ORDER BY c.code, u.full_name`,
        [section.id, section.id, section.id, section.id, section.id, section.id],
      ),
      db.all(
        `SELECT t.*, c.code, c.title, u.full_name AS teacher_name FROM timetable t JOIN courses c ON c.id = t.course_id JOIN users u ON u.id = t.teacher_id
          WHERE t.section_id = ? ORDER BY t.day_of_week, t.start_time`,
        [section.id],
      ),
      db.all(
        `SELECT s.id, ${sectionLabel()} AS label, s.closed_at IS NOT NULL AS finished FROM sections s ${sectionJoins()}
          WHERE s.id <> ? AND s.programme_id = ? AND EXISTS (SELECT 1 FROM classes k WHERE k.section_id = s.id)
          ORDER BY sem.number = ? DESC, s.id DESC`,
        [section.id, section.programme_id, section.semester_number],
      ),
    ]);
    res.json({
      section,
      missing: missingFor(ready!),
      classes: classes.map((row) => ({ ...row, teachers: teachers.filter((t) => t.course_id === row.course_id) })),
      students,
      choices,
      timetable,
      copy_from: others,
    });
  }),
);

/** Add a subject to a section, or change whether everybody takes it. */
async function setClass(tx: Queryable, sectionId: number, courseId: number, kind: 'compulsory' | 'elective'): Promise<void> {
  const before = await tx.one<{ kind: string }>('SELECT kind FROM classes WHERE section_id = ? AND course_id = ?', [sectionId, courseId]);
  if (before?.kind === 'compulsory' && kind === 'elective') {
    // Everybody who has been attending stays in, now as their own choice.
    await tx.exec("UPDATE enrollments SET decided_by = 'person' WHERE section_id = ? AND course_id = ? AND status = 'active' AND decided_by = 'rule'", [sectionId, courseId]);
  }
  await tx.exec(
    'INSERT INTO classes (section_id, course_id, kind) VALUES (?, ?, ?) ON CONFLICT (section_id, course_id) DO UPDATE SET kind = excluded.kind',
    [sectionId, courseId, kind],
  );
}

setupRouter.put(
  '/sections/:id/classes/:courseId',
  planners,
  asyncHandler(async (req, res) => {
    const section = await sectionFor(req.user!, intParam(req.params.id));
    const courseId = intParam(req.params.courseId);
    const { kind } = parse(z.object({ kind: KIND }), req.body);
    if (!(await db.one('SELECT 1 AS ok FROM courses WHERE id = ?', [courseId]))) throw new HttpError(404, 'Subject not found');
    const result = await transaction(async (tx) => {
      await setClass(tx, section.id, courseId, kind);
      return syncEnrolments(tx, section.id);
    });
    audit(req.user!.id, 'update', 'section_subject', section.id, `course ${courseId} ${kind}, ${result.added} students added`);
    res.json({ ok: true, ...result });
  }),
);

setupRouter.post(
  '/sections/:id/copy-subjects',
  planners,
  asyncHandler(async (req, res) => {
    const section = await sectionFor(req.user!, intParam(req.params.id));
    const { from_section_id: from } = parse(z.object({ from_section_id: id.nullable() }), req.body);
    const result = await transaction(async (tx) => {
      const subjects = from
        ? await tx.exec(
            `INSERT INTO classes (section_id, course_id, kind) SELECT ?, k.course_id, k.kind FROM classes k JOIN sections s ON s.id = k.section_id
              WHERE k.section_id = ? AND s.programme_id = ? ON CONFLICT DO NOTHING`,
            [section.id, from, section.programme_id],
          )
        : await copyPlan(tx, section.id);
      return { subjects, ...(await syncEnrolments(tx, section.id)) };
    });
    if (!result.subjects) throw new HttpError(409, from ? 'There was nothing new to copy from that section' : 'The programme plan has no further subjects for this semester');
    audit(req.user!.id, 'update', 'section_subject', section.id, `copied ${result.subjects} subjects`);
    res.json({ ok: true, ...result });
  }),
);

setupRouter.delete(
  '/sections/:id/classes/:courseId',
  planners,
  asyncHandler(async (req, res) => {
    const section = await sectionFor(req.user!, intParam(req.params.id));
    const courseId = intParam(req.params.courseId);
    const pair = [section.id, courseId];
    const records = await db.one<{ what: string }>(
      `SELECT 'classes held' AS what FROM class_sessions cs WHERE cs.section_id = ? AND cs.course_id = ?
          AND (cs.status = 'completed' OR EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = cs.id))
       UNION ALL SELECT 'assignments' FROM assignments WHERE section_id = ? AND course_id = ?
       UNION ALL SELECT 'quizzes' FROM quizzes WHERE section_id = ? AND course_id = ?
       UNION ALL SELECT 'examinations' FROM exams WHERE section_id = ? AND course_id = ?
       UNION ALL SELECT 'class questions' FROM live_polls WHERE section_id = ? AND course_id = ?
       UNION ALL SELECT 'study material' FROM resources WHERE section_id = ? AND course_id = ? LIMIT 1`,
      [...pair, ...pair, ...pair, ...pair, ...pair, ...pair],
    );
    if (records) throw new HttpError(409, `This class already has ${records.what}. Keep it, so that the records stay.`);
    await transaction(async (tx) => {
      for (const table of ['class_sessions', 'timetable', 'faculty_courses', 'classes']) {
        await tx.exec(`DELETE FROM ${table} WHERE section_id = ? AND course_id = ?`, pair);
      }
      await tx.exec("UPDATE enrollments SET status = 'dropped', decided_by = 'rule' WHERE section_id = ? AND course_id = ? AND status = 'active'", pair);
    });
    audit(req.user!.id, 'delete', 'section_subject', section.id, `course ${courseId}`);
    res.json({ ok: true });
  }),
);

// ---- Teachers ---------------------------------------------------------------------

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

interface Slot {
  id?: number;
  section_id: number;
  teacher_id: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room: string;
}

/** A section, a teacher and a room each hold one class at a time. Finished semesters do not count. */
async function assertSlotFree(tx: Queryable, slot: Slot): Promise<void> {
  const start = minutesOf(slot.start_time);
  const end = minutesOf(slot.end_time);
  if (end <= start) throw new HttpError(400, 'The end time must be after the start time');
  const rows = await tx.all<Slot & { code: string; label: string; teacher_name: string }>(
    `SELECT t.*, c.code, ${sectionLabel()} AS label, u.full_name AS teacher_name
       FROM timetable t JOIN courses c ON c.id = t.course_id JOIN users u ON u.id = t.teacher_id
       JOIN sections s ON s.id = t.section_id AND s.closed_at IS NULL ${sectionJoins()}
      WHERE t.day_of_week = ? AND t.id <> ?`,
    [slot.day_of_week, slot.id ?? 0],
  );
  for (const row of rows) {
    if (start >= minutesOf(row.end_time) || end <= minutesOf(row.start_time)) continue;
    const other = `${row.code} from ${row.start_time} to ${row.end_time}`;
    if (row.section_id === slot.section_id) throw new HttpError(409, `This section already has ${other}`);
    if (row.teacher_id === slot.teacher_id) throw new HttpError(409, `${row.teacher_name} already teaches ${other} (${row.label})`);
    if (row.room.trim().toLowerCase() === slot.room.trim().toLowerCase()) throw new HttpError(409, `Room ${slot.room} is taken by ${other} (${row.label})`);
  }
}

setupRouter.put(
  '/sections/:id/classes/:courseId/teachers',
  planners,
  asyncHandler(async (req, res) => {
    const section = await sectionFor(req.user!, intParam(req.params.id));
    const courseId = intParam(req.params.courseId);
    const { teacher_ids: wanted } = parse(z.object({ teacher_ids: z.array(id).max(6) }), req.body);
    const ids = [...new Set(wanted)];
    const course = await db.one<{ code: string; title: string }>(
      'SELECT c.code, c.title FROM classes k JOIN courses c ON c.id = k.course_id WHERE k.section_id = ? AND k.course_id = ?',
      [section.id, courseId],
    );
    if (!course) throw new HttpError(404, 'This section does not take that subject');
    const added = await transaction(async (tx) => {
      await lockTimetable(tx);
      const active = await tx.all<{ id: number }>("SELECT id FROM users WHERE id = ANY(?::int[]) AND role IN ('teacher', 'hod') AND status = 'active'", [ids]);
      const before = (await tx.all<{ teacher_id: number }>('SELECT teacher_id FROM faculty_courses WHERE section_id = ? AND course_id = ?', [section.id, courseId])).map((row) => row.teacher_id);
      const fresh = ids.filter((teacher) => !before.includes(teacher));
      if (fresh.some((teacher) => !active.some((row) => row.id === teacher))) throw new HttpError(400, 'Choose an active teacher or HOD');
      const gone = before.filter((teacher) => !ids.includes(teacher));
      const next = fresh[0] ?? ids[0];
      if (gone.length) {
        const slots = await tx.all<Slot>('SELECT * FROM timetable WHERE section_id = ? AND course_id = ? AND teacher_id = ANY(?::int[])', [section.id, courseId, gone]);
        if (slots.length && !next) throw new HttpError(409, 'This teacher has timetable slots for the class. Choose who takes over.');
        for (const slot of slots) {
          await assertSlotFree(tx, { ...slot, teacher_id: next });
          await tx.exec('UPDATE timetable SET teacher_id = ? WHERE id = ?', [next, slot.id]);
        }
        if (next) {
          await tx.exec("UPDATE class_sessions SET teacher_id = ? WHERE section_id = ? AND course_id = ? AND status = 'scheduled' AND teacher_id = ANY(?::int[])", [next, section.id, courseId, gone]);
        }
        await tx.exec('DELETE FROM faculty_courses WHERE section_id = ? AND course_id = ? AND teacher_id = ANY(?::int[])', [section.id, courseId, gone]);
      }
      for (const teacher of fresh) {
        await tx.exec('INSERT INTO faculty_courses (teacher_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)', [teacher, courseId, section.id, section.semester_id]);
      }
      return fresh;
    });
    audit(req.user!.id, 'assign', 'teacher', section.id, `course ${courseId}: ${ids.join(', ') || 'nobody'}`);
    await notifyUsers(added, {
      type: 'class_assigned',
      title: `You teach ${course.code} for ${section.label}`,
      body: `${course.title}. The students and the timetable are in your classes.`,
      link: `/courses/${courseId}`,
      courseId,
      dedupeKey: `class-assigned-${section.id}-${courseId}-${Date.now()}`,
    });
    res.json({ ok: true });
  }),
);

// ---- Students -----------------------------------------------------------------------

/** An HOD places students of the own department. Others come in by adding one subject. */
async function assertOwnStudent(user: SessionUser, studentId: number): Promise<void> {
  if (user.role === 'admin') return;
  const row = await db.one<{ department_id: number | null }>("SELECT department_id FROM users WHERE id = ? AND role = 'student'", [studentId]);
  if (!row) throw new HttpError(404, 'Student not found');
  if (row.department_id !== user.department_id) throw new HttpError(403, 'This student belongs to another department');
}

setupRouter.put(
  '/students/:id/section',
  planners,
  asyncHandler(async (req, res) => {
    const studentId = intParam(req.params.id);
    const { section_id: sectionId } = parse(z.object({ section_id: id.nullable() }), req.body);
    await assertOwnStudent(req.user!, studentId);
    if (sectionId) await sectionFor(req.user!, sectionId);
    const unsettled = await transaction((tx) => placeStudent(tx, studentId, sectionId));
    audit(req.user!.id, 'place', 'student', studentId, sectionId ? `section ${sectionId}` : 'no section');
    res.json({ ok: true, unsettled });
  }),
);

/** What one student takes now or dropped, and what else could be added from the sections of the programme. */
setupRouter.get(
  '/students/:id/subjects',
  planners,
  asyncHandler(async (req, res) => {
    const studentId = intParam(req.params.id);
    const student = await db.one<{ id: number; department_id: number | null }>("SELECT id, full_name, institutional_id, section_id, department_id FROM users WHERE id = ? AND role = 'student'", [studentId]);
    if (!student) throw new HttpError(404, 'Student not found');
    const department = req.user!.role === 'admin' ? null : (req.user!.department_id ?? -1);
    const takes = await db.all<{ here: boolean }>(
      `SELECT e.id, e.status, e.decided_by, e.section_id, c.id AS course_id, c.code, c.title, ${sectionLabel()} AS section_label,
              (?::int IS NULL OR p.department_id = ?::int) AS here
         FROM enrollments e JOIN courses c ON c.id = e.course_id JOIN sections s ON s.id = e.section_id AND s.closed_at IS NULL ${sectionJoins()}
        WHERE e.student_id = ? AND NOT (e.status = 'dropped' AND e.decided_by = 'rule') ORDER BY e.status, c.code`,
      [department, department, studentId],
    );
    if (department !== null && student.department_id !== department && !takes.some((row) => row.here)) throw new HttpError(403, 'This student belongs to another department');
    const options = await db.all(
      `SELECT k.course_id, k.section_id, c.code, c.title, k.kind, ${sectionLabel()} AS section_label
         FROM classes k JOIN courses c ON c.id = k.course_id JOIN sections s ON s.id = k.section_id AND s.closed_at IS NULL ${sectionJoins()}
        WHERE (?::int IS NULL OR p.department_id = ?::int)
          AND NOT EXISTS (SELECT 1 FROM enrollments e JOIN sections es ON es.id = e.section_id AND es.closed_at IS NULL
                           WHERE e.student_id = ? AND e.course_id = k.course_id AND e.status = 'active')
        ORDER BY c.code, s.id`,
      [department, department, studentId],
    );
    res.json({ student, takes, options });
  }),
);

const PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const firstPassword = () => Array.from({ length: 10 }, () => PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)]).join('');

const importSchema = z.object({
  dry_run: z.boolean().default(true),
  rows: z
    .array(z.object({ institutional_id: z.string().trim().min(3).max(40), full_name: z.string().trim().max(120).default(''), email: z.string().trim().toLowerCase().max(200).default('') }))
    .min(1)
    .max(300),
});

/**
 * Put a pasted list of students into a section. The preview and the real run take the same path,
 * and the real run either places everybody or nobody.
 */
setupRouter.post(
  '/sections/:id/students',
  planners,
  asyncHandler(async (req, res) => {
    const section = await sectionFor(req.user!, intParam(req.params.id));
    const body = parse(importSchema, req.body);
    const isAdmin = req.user!.role === 'admin';
    const known = await db.all<{ id: number; full_name: string; institutional_id: string; email: string; role: string; status: string; section_id: number | null; department_id: number | null; section_label: string | null }>(
      `SELECT u.id, u.full_name, u.institutional_id, lower(u.email) AS email, u.role, u.status, u.section_id, u.department_id, ${sectionLabel()} AS section_label
         FROM users u LEFT JOIN sections s ON s.id = u.section_id LEFT JOIN programmes p ON p.id = s.programme_id
         LEFT JOIN batches b ON b.id = s.batch_id LEFT JOIN semesters sem ON sem.id = s.semester_id
        WHERE lower(u.institutional_id) = ANY(?::text[]) OR lower(u.email) = ANY(?::text[])`,
      [body.rows.map((row) => row.institutional_id.toLowerCase()), body.rows.map((row) => row.email).filter(Boolean)],
    );
    const seen = new Set<string>();
    const emails = new Set<string>();
    const plan = body.rows.map((row) => {
      const key = row.institutional_id.toLowerCase();
      const user = known.find((item) => item.institutional_id.toLowerCase() === key);
      const result = (action: 'place' | 'move' | 'already' | 'create' | 'problem', note = '') => ({ ...row, full_name: user?.full_name || row.full_name, user_id: user?.id ?? null, action, note });
      if (seen.has(key)) return result('problem', 'This college ID is in the list twice');
      seen.add(key);
      if (user) {
        if (user.role !== 'student') return result('problem', 'This college ID belongs to a member of staff');
        if (user.status !== 'active') return result('problem', 'This account is inactive');
        if (!isAdmin && user.department_id !== null && user.department_id !== section.department_id) return result('problem', 'This student belongs to another department');
        if (user.section_id === section.id) return result('already', 'Already in this section');
        return user.section_id ? result('move', `Moves from ${user.section_label}`) : result('place');
      }
      if (!isAdmin) return result('problem', 'No account with this college ID. Ask an administrator to add it');
      if (row.full_name.length < 2) return result('problem', 'New student: add a name');
      if (!z.string().email().safeParse(row.email).success) return result('problem', 'New student: add a valid email address');
      if (known.some((item) => item.email === row.email) || emails.has(row.email)) return result('problem', 'This email address is already in use');
      emails.add(row.email);
      return result('create', 'New account');
    });
    if (body.dry_run) {
      res.json({ plan });
      return;
    }
    const problems = plan.filter((row) => row.action === 'problem');
    if (problems.length) throw new HttpError(409, `${problems.length} ${problems.length === 1 ? 'row needs' : 'rows need'} attention before anything is saved`);
    const passwords = plan.map((row) => (row.action === 'create' ? firstPassword() : ''));
    const hashes: string[] = [];
    for (const password of passwords) hashes.push(password ? await hashPasswordAsync(password) : '');
    const created: Array<{ full_name: string; institutional_id: string; email: string; password: string }> = [];
    await transaction(async (tx) => {
      for (const [index, row] of plan.entries()) {
        if (row.action === 'already') continue;
        let studentId = row.user_id;
        if (row.action === 'create') {
          studentId = await tx.insert(
            `INSERT INTO users (full_name, email, institutional_id, password_hash, role, must_change_password) VALUES (?, ?, ?, ?, 'student', TRUE)`,
            [row.full_name, row.email, row.institutional_id, hashes[index]],
          );
          created.push({ full_name: row.full_name, institutional_id: row.institutional_id, email: row.email, password: passwords[index] });
        }
        await placeStudent(tx, studentId!, section.id);
      }
    });
    audit(req.user!.id, 'place', 'section_students', section.id, `${plan.length} students, ${created.length} new accounts`);
    // The first passwords leave the server once, here. Only their hashes are kept.
    res.json({ ok: true, placed: plan.filter((row) => row.action !== 'already').length, created });
  }),
);

setupRouter.get(
  '/enrollments',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    const sectionId = Number(req.query.section_id) || null;
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (req.user!.role === 'student' || !(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'You cannot view enrolments for this course');
    const reach = classReach(req.user!, 'e');
    const rows = await db.all(
      `SELECT e.id, e.status, e.section_id, u.id AS student_id, u.full_name, u.institutional_id, u.email
         FROM enrollments e JOIN users u ON u.id = e.student_id JOIN sections s ON s.id = e.section_id AND s.closed_at IS NULL
        WHERE e.course_id = ? AND (?::int IS NULL OR e.section_id = ?::int) AND ${reach.sql}
        ORDER BY u.full_name`,
      [courseId, sectionId, sectionId, ...reach.params],
    );
    res.json({ enrollments: rows });
  }),
);

/** Add one subject for one student: an elective, or a subject to repeat, in any running section. */
setupRouter.post(
  '/enrollments',
  planners,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ student_id: id, course_id: id, section_id: id }), req.body);
    const section = await sectionFor(req.user!, body.section_id);
    await transaction(async (tx) => {
      const student = await tx.one<{ role: string; status: string; section_id: number | null }>('SELECT role, status, section_id FROM users WHERE id = ? FOR UPDATE', [body.student_id]);
      if (!student || student.role !== 'student' || student.status !== 'active') throw new HttpError(400, 'Choose an active student');
      const taught = await tx.one<{ kind: string }>('SELECT kind FROM classes WHERE section_id = ? AND course_id = ?', [section.id, body.course_id]);
      if (!taught) throw new HttpError(400, 'That section does not take this subject');
      const taken = await tx.one<{ label: string }>(
        `SELECT ${sectionLabel()} AS label FROM enrollments e JOIN sections s ON s.id = e.section_id AND s.closed_at IS NULL ${sectionJoins()}
          WHERE e.student_id = ? AND e.course_id = ? AND e.status = 'active' LIMIT 1`,
        [body.student_id, body.course_id],
      );
      if (taken) throw new HttpError(409, `This student already takes the subject with ${taken.label}`);
      const byRule = taught.kind === 'compulsory' && student.section_id === section.id;
      await tx.exec(
        `INSERT INTO enrollments (student_id, course_id, section_id, semester_id, status, decided_by) VALUES (?, ?, ?, ?, 'active', ?)
         ON CONFLICT (student_id, course_id, section_id, semester_id) DO UPDATE SET status = 'active', decided_by = excluded.decided_by`,
        [body.student_id, body.course_id, section.id, section.semester_id, byRule ? 'rule' : 'person'],
      );
    });
    audit(req.user!.id, 'enroll', 'enrollment', body.student_id, `course ${body.course_id}, section ${section.id}`);
    res.status(201).json({ ok: true });
  }),
);

/** Drop one subject. The record stays, and the automatic enrolment never brings it back. */
setupRouter.delete(
  '/enrollments/:id',
  planners,
  asyncHandler(async (req, res) => {
    const enrolmentId = intParam(req.params.id);
    const row = await db.one<{ section_id: number; course_id: number; student_id: number }>('SELECT section_id, course_id, student_id FROM enrollments WHERE id = ?', [enrolmentId]);
    if (!row) throw new HttpError(404, 'Enrolment not found');
    await sectionFor(req.user!, row.section_id);
    await db.exec("UPDATE enrollments SET status = 'dropped', decided_by = 'person' WHERE id = ?", [enrolmentId]);
    audit(req.user!.id, 'unenroll', 'enrollment', row.student_id, `course ${row.course_id}, section ${row.section_id}`);
    res.json({ ok: true });
  }),
);

// ---- Timetable -----------------------------------------------------------------------

setupRouter.get(
  '/timetable',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const sectionId = Number(req.query.section_id) || null;
    const reach =
      user.role === 'student'
        ? { sql: "EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = ? AND e.course_id = t.course_id AND e.section_id = t.section_id AND e.status = 'active')", params: [user.id] as unknown[] }
        : classReach(user, 't');
    res.json({
      timetable: await db.all(
        `SELECT t.*, c.code, c.title, u.full_name AS teacher_name, s.name AS section_name, ${sectionLabel()} AS section_label,
                (SELECT COALESCE(json_agg(json_build_object('date', cs.session_date, 'reason', cs.topic) ORDER BY cs.session_date), '[]'::json)
                   FROM class_sessions cs WHERE cs.timetable_id = t.id AND cs.status = 'cancelled' AND cs.session_date >= to_char(now() - interval '7 days', 'YYYY-MM-DD')) AS cancelled
           FROM timetable t JOIN courses c ON c.id = t.course_id JOIN users u ON u.id = t.teacher_id
           JOIN sections s ON s.id = t.section_id AND s.closed_at IS NULL ${sectionJoins()}
          WHERE ${reach.sql} AND (?::int IS NULL OR t.section_id = ?::int)
          ORDER BY t.day_of_week, t.start_time`,
        [...reach.params, sectionId, sectionId],
      ),
    });
  }),
);

/** Every running class this person may open, and what they may do there. The pickers use this list. */
setupRouter.get(
  '/my-classes',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const reach = classReach(user, 'x');
    res.json({
      classes: await db.all(
        `SELECT x.course_id, x.section_id, c.code, c.title, s.name AS section_name, ${sectionLabel()} AS section_label, s.closed_at IS NOT NULL AS correcting,
                EXISTS (SELECT 1 FROM faculty_courses f WHERE f.teacher_id = ? AND f.course_id = x.course_id AND f.section_id = x.section_id) AS teaches,
                (?::text = 'admin' OR EXISTS (SELECT 1 FROM faculty_courses f WHERE f.teacher_id = ? AND f.course_id = x.course_id AND f.section_id = x.section_id)) AS can_mark,
                (?::text = 'admin' OR (?::text = 'hod' AND p.department_id = ?::int)) AS can_set_up
           FROM (SELECT course_id, section_id FROM classes UNION SELECT course_id, section_id FROM faculty_courses) x
           JOIN courses c ON c.id = x.course_id JOIN sections s ON s.id = x.section_id AND ${openSection('s')} ${sectionJoins()}
          WHERE ${reach.sql} ORDER BY c.code, p.code, sem.number, s.name`,
        [user.id, user.role, user.id, user.role, user.role, user.department_id, ...reach.params],
      ),
    });
  }),
);

const slotSchema = z.object({
  section_id: id,
  course_id: id,
  teacher_id: id,
  day_of_week: z.coerce.number().int().min(1).max(6),
  start_time: z.string().regex(/^\d{2}:\d{2}$/),
  end_time: z.string().regex(/^\d{2}:\d{2}$/),
  room: z.string().trim().min(1).max(40),
});

/** Only somebody who teaches the class can stand in its timetable. */
async function assertTeaches(tx: Queryable, slot: z.infer<typeof slotSchema>): Promise<void> {
  const row = await tx.one('SELECT 1 AS ok FROM faculty_courses WHERE teacher_id = ? AND course_id = ? AND section_id = ?', [slot.teacher_id, slot.course_id, slot.section_id]);
  if (!row) throw new HttpError(409, 'Assign this teacher to the class first');
}

setupRouter.post(
  '/timetable',
  planners,
  asyncHandler(async (req, res) => {
    const body = parse(slotSchema, req.body);
    const section = await sectionFor(req.user!, body.section_id);
    const slotId = await transaction(async (tx) => {
      await lockTimetable(tx);
      await assertTeaches(tx, body);
      await assertSlotFree(tx, body);
      return tx.insert(
        'INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [body.section_id, body.course_id, body.teacher_id, section.semester_id, body.day_of_week, body.start_time, body.end_time, body.room],
      );
    });
    audit(req.user!.id, 'create', 'timetable', slotId, `section ${section.id}, day ${body.day_of_week} at ${body.start_time}`);
    res.status(201).json({ id: slotId });
  }),
);

async function loadSlot(slotId: number) {
  const slot = await db.one<Slot & { id: number; course_id: number }>('SELECT * FROM timetable WHERE id = ?', [slotId]);
  if (!slot) throw new HttpError(404, 'Timetable slot not found');
  return slot;
}

setupRouter.put(
  '/timetable/:id',
  planners,
  asyncHandler(async (req, res) => {
    const slotId = intParam(req.params.id);
    const body = parse(slotSchema, req.body);
    const before = await loadSlot(slotId);
    await sectionFor(req.user!, before.section_id);
    const section = await sectionFor(req.user!, body.section_id);
    await transaction(async (tx) => {
      await lockTimetable(tx);
      await assertTeaches(tx, body);
      await assertSlotFree(tx, { ...body, id: slotId });
      await tx.exec(
        'UPDATE timetable SET section_id = ?, course_id = ?, teacher_id = ?, semester_id = ?, day_of_week = ?, start_time = ?, end_time = ?, room = ? WHERE id = ?',
        [body.section_id, body.course_id, body.teacher_id, section.semester_id, body.day_of_week, body.start_time, body.end_time, body.room, slotId],
      );
    });
    audit(req.user!.id, 'update', 'timetable', slotId, `was: day ${before.day_of_week} at ${before.start_time}, room ${before.room}, teacher ${before.teacher_id}`);
    const students = await enrolledStudentIds(body.course_id, body.section_id);
    await notifyUsers([...students, body.teacher_id].filter((userId) => userId !== req.user!.id), {
      type: 'timetable_changed',
      title: 'A class in your timetable changed',
      body: `It is now on ${DAYS[body.day_of_week]} from ${body.start_time} to ${body.end_time}, room ${body.room}.`,
      link: '/timetable',
      courseId: body.course_id,
      dedupeKey: `timetable-${slotId}-${Date.now()}`,
    });
    res.json({ ok: true });
  }),
);

setupRouter.delete(
  '/timetable/:id',
  planners,
  asyncHandler(async (req, res) => {
    const slot = await loadSlot(intParam(req.params.id));
    await sectionFor(req.user!, slot.section_id);
    await db.exec('DELETE FROM timetable WHERE id = ?', [slot.id]);
    audit(req.user!.id, 'delete', 'timetable', slot.id, `day ${slot.day_of_week} at ${slot.start_time}, room ${slot.room}`);
    res.json({ ok: true });
  }),
);

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Start the class of a slot on a date, or cancel it. Doing it twice gives the same class. */
setupRouter.post(
  '/timetable/:id/class',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const slot = await loadSlot(intParam(req.params.id));
    const body = parse(
      z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), action: z.enum(['start', 'cancel', 'restore']), reason: z.string().trim().max(200).default('') }),
      req.body,
    );
    if (!(await canManageClass(req.user!, slot.course_id, slot.section_id))) {
      const may = body.action !== 'start' && (await canReadClass(req.user!, slot.course_id, slot.section_id)) && (await canSetUpSection(req.user!, slot.section_id));
      if (!may) throw new HttpError(403, 'This is not your class');
    }
    const day = new Date(`${body.date}T12:00:00`);
    if (day.getDay() !== slot.day_of_week) throw new HttpError(400, `This class is on ${DAYS[slot.day_of_week]}`);
    if (body.action === 'start' && day.getTime() > Date.now() + 86_400_000) throw new HttpError(400, 'This class is still to come');
    const status = body.action === 'cancel' ? 'cancelled' : 'scheduled';
    const session = await transaction(async (tx) => {
      const found = await tx.one<{ id: number; status: string; held: boolean }>(
        `SELECT cs.id, cs.status, cs.status = 'completed' OR EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = cs.id) AS held
           FROM class_sessions cs WHERE cs.course_id = ? AND cs.section_id = ? AND cs.session_date = ? AND cs.start_time = ? FOR UPDATE`,
        [slot.course_id, slot.section_id, body.date, slot.start_time],
      );
      if (!found) {
        return tx.insert(
          'INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic, status, timetable_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [slot.course_id, slot.section_id, slot.teacher_id, body.date, slot.start_time, status === 'cancelled' ? body.reason : '', status, slot.id],
        );
      }
      if (body.action === 'cancel' && found.held) throw new HttpError(409, 'Attendance is already recorded for this class');
      if (!found.held && found.status !== status) {
        await tx.exec('UPDATE class_sessions SET status = ?, topic = ?, timetable_id = ? WHERE id = ?', [status, status === 'cancelled' ? body.reason : '', slot.id, found.id]);
      }
      return found.id;
    });
    if (body.action !== 'start') {
      audit(req.user!.id, body.action, 'class_session', session, body.reason);
      const course = await db.one<{ code: string }>('SELECT code FROM courses WHERE id = ?', [slot.course_id]);
      const people = [...(await enrolledStudentIds(slot.course_id, slot.section_id)), slot.teacher_id];
      await notifyUsers(people.filter((userId) => userId !== req.user!.id), {
        type: 'class_cancelled',
        title: `${course?.code} on ${body.date} ${body.action === 'cancel' ? 'is cancelled' : 'takes place after all'}`,
        body: `${slot.start_time}, room ${slot.room}.${body.reason ? ` ${body.reason}` : ''}`,
        link: '/timetable',
        courseId: slot.course_id,
        dedupeKey: `class-${body.action}-${slot.id}-${body.date}-${Date.now()}`,
      });
    }
    res.json({ id: session });
  }),
);

/** What an administrator or HOD should look at first. Used on the home page. */
export async function setupAttention(departmentId: number | null) {
  const sections = (await sectionsWithReadiness(departmentId)).filter((row) => !(row as unknown as { closed_at: string | null }).closed_at && row.missing.length);
  const unplaced = await db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM users u WHERE ${NOT_PLACED} AND (?::int IS NULL OR u.department_id = ?::int)`, [departmentId, departmentId]);
  return { sections: sections.slice(0, 6).map((row) => ({ id: row.id, label: row.label, missing: row.missing })), more: Math.max(0, sections.length - 6), unplaced: Number(unplaced?.n ?? 0) };
}
