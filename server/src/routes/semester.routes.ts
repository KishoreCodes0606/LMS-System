import { Router } from 'express';
import { z } from 'zod';
import { db, transaction, type Queryable } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { canReadClass, classReach, isEnrolled } from '../services/access.js';
import { audit } from '../services/audit.js';
import { lockTimetable, sectionJoins, sectionLabel, syncEnrolments } from '../services/enrolment.js';
import { notifyUsers } from '../services/notify.js';
import { finalizeAttempt } from './quizzes.routes.js';
import { copyPlan } from './setup.routes.js';

/** End of a semester: move a batch, lock its records, correct them later, and look back. */
export const semesterRouter = Router();
semesterRouter.use(authenticate);

const id = z.coerce.number().int().positive();
const RUNNING = `a.status = 'in_progress' AND a.expires_at + interval '60 seconds' > now()`;

interface OldSection {
  id: number;
  name: string;
  programme_id: number;
}

/** What stops a move. Marks that nobody released would stay hidden behind the lock. */
async function moveBlockers(q: Queryable, sectionIds: number[]) {
  return q.all<{ code: string; title: string; section: string; reason: string }>(
    `SELECT c.code, x.title, s.name AS section, x.reason FROM (
       SELECT q.course_id, q.section_id, q.title, 'A student is taking this quiz now' AS reason FROM quizzes q
        WHERE EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id AND ${RUNNING})
       UNION ALL SELECT q.course_id, q.section_id, q.title, 'Quiz results are not released' FROM quizzes q
        WHERE q.result_visibility <> 'immediate' AND NOT q.results_released AND EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id)
       UNION ALL SELECT q.course_id, q.section_id, q.title, 'Written answers are not marked' FROM quizzes q
        WHERE EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.status = 'submitted')
       UNION ALL SELECT e.course_id, e.section_id, replace(e.exam_type, '_', ' '), 'Exam marks are not published' FROM exams e
        WHERE NOT e.results_published AND EXISTS (SELECT 1 FROM exam_results r WHERE r.exam_id = e.id AND r.marks IS NOT NULL)
       UNION ALL SELECT r.course_id, r.section_id, r.label, 'A student waits for an answer about a correction' FROM correction_requests r
        WHERE r.status = 'open'
       UNION ALL SELECT cs.course_id, cs.section_id, 'QR check-in', 'A check-in is still open' FROM attendance_sessions qs
         JOIN class_sessions cs ON cs.id = qs.class_session_id WHERE qs.status = 'open'
     ) x JOIN courses c ON c.id = x.course_id JOIN sections s ON s.id = x.section_id
     WHERE x.section_id = ANY(?::int[]) ORDER BY c.code, s.name`,
    [sectionIds],
  );
}

const unmarkedWork = (q: Queryable, sectionIds: number[]) =>
  q.one<{ n: number }>("SELECT COUNT(*) AS n FROM submissions sub JOIN assignments a ON a.id = sub.assignment_id WHERE a.section_id = ANY(?::int[]) AND sub.status <> 'reviewed'", [sectionIds]);

const openSections = (q: Queryable, batchId: number, semesterId: number, lock = '') =>
  q.all<OldSection>(`SELECT id, name, programme_id FROM sections WHERE batch_id = ? AND semester_id = ? AND closed_at IS NULL ORDER BY id ${lock}`, [batchId, semesterId]);

semesterRouter.get(
  '/batches/:id/move',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const batchId = intParam(req.params.id);
    const batch = await db.one<{ id: number; name: string; programme_id: number; duration_years: number }>(
      'SELECT b.*, p.code AS programme_code, p.duration_years FROM batches b JOIN programmes p ON p.id = b.programme_id WHERE b.id = ?',
      [batchId],
    );
    if (!batch) throw new HttpError(404, 'Batch not found');
    const running = await db.all<{ id: number; number: number; academic_year: string }>(
      `SELECT DISTINCT sem.id, sem.number, sem.academic_year FROM sections s JOIN semesters sem ON sem.id = s.semester_id
        WHERE s.batch_id = ? AND s.closed_at IS NULL ORDER BY sem.number`,
      [batchId],
    );
    const past = await db.all(
      `SELECT m.id, m.moved_at, m.undone_at, f.number AS from_number, t.number AS to_number, u.full_name AS moved_by_name
         FROM semester_moves m JOIN semesters f ON f.id = m.from_semester_id LEFT JOIN semesters t ON t.id = m.to_semester_id
         JOIN users u ON u.id = m.moved_by WHERE m.batch_id = ? ORDER BY m.id DESC`,
      [batchId],
    );
    const from = running.find((row) => row.id === Number(req.query.from)) ?? running[0];
    if (!from) {
      res.json({ batch, running, past, from: null });
      return;
    }
    const sections = await openSections(db, batchId, from.id);
    const ids = sections.map((row) => row.id);
    const [students, blockers, unmarked, targets, junior, plan] = await Promise.all([
      db.all(
        `SELECT u.id, u.full_name, u.institutional_id, u.section_id,
                (SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE a.status IN ('present', 'late')) / NULLIF(COUNT(*), 0), 1)
                   FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id AND cs.status = 'completed'
                  WHERE a.student_id = u.id AND cs.section_id = u.section_id) AS attendance_percent,
                (SELECT ROUND((100 * SUM(r.marks) / NULLIF(SUM(e.max_marks), 0))::numeric, 1) FROM exam_results r JOIN exams e ON e.id = r.exam_id
                  WHERE r.student_id = u.id AND e.section_id = u.section_id AND e.results_published AND r.marks IS NOT NULL) AS exam_percent
           FROM users u WHERE u.section_id = ANY(?::int[]) AND u.role = 'student' AND u.status = 'active' ORDER BY u.full_name`,
        [ids],
      ),
      moveBlockers(db, ids),
      unmarkedWork(db, ids),
      db.all('SELECT id, number, academic_year FROM semesters WHERE number = ? ORDER BY academic_year DESC', [from.number + 1]),
      db.all(
        `SELECT s.id, ${sectionLabel()} AS label FROM sections s ${sectionJoins()}
          WHERE s.closed_at IS NULL AND s.programme_id = ? AND sem.number = ? AND s.batch_id <> ? ORDER BY s.id`,
        [batch.programme_id, from.number, batchId],
      ),
      db.all('SELECT c.code, c.title, pc.kind FROM programme_courses pc JOIN courses c ON c.id = pc.course_id WHERE pc.programme_id = ? AND pc.semester_number = ? ORDER BY pc.kind, c.code', [
        batch.programme_id,
        from.number + 1,
      ]),
    ]);
    res.json({ batch, running, past, from, sections, students, blockers, unmarked: Number(unmarked?.n ?? 0), targets, junior, plan, last: from.number >= batch.duration_years * 2 });
  }),
);

const moveSchema = z.object({
  from_semester_id: id,
  to_semester_id: id.nullable(),
  sections: z.array(z.string().trim().min(1).max(10)).max(12).default([]),
  students: z
    .array(z.object({ id, outcome: z.enum(['moved', 'held_back', 'finished']), section: z.string().trim().default(''), junior_section_id: id.nullable().default(null) }))
    .max(2000),
  accept_unmarked: z.boolean().default(false),
});

semesterRouter.post(
  '/batches/:id/move',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const batchId = intParam(req.params.id);
    const body = parse(moveSchema, req.body);
    const names = [...new Set(body.sections)];
    const last = body.to_semester_id === null;
    if (!last && !names.length) throw new HttpError(400, 'Name at least one section for the new semester');
    for (const student of body.students) {
      if (student.outcome === 'finished' && !last) throw new HttpError(400, 'Students can only finish at the end of the last semester');
      if (student.outcome === 'moved' && (last || !names.includes(student.section))) throw new HttpError(400, 'Choose a new section for every student who moves');
    }

    // Attempts that ran out are graded first. Inside the move this would wait for itself.
    const expired = await db.all<{ id: number }>(
      `SELECT a.id FROM quiz_attempts a JOIN quizzes q ON q.id = a.quiz_id JOIN sections s ON s.id = q.section_id AND s.closed_at IS NULL
        WHERE s.batch_id = ? AND s.semester_id = ? AND a.status = 'in_progress' AND NOT (${RUNNING})`,
      [batchId, body.from_semester_id],
    );
    for (const attempt of expired) await finalizeAttempt(attempt.id);

    const result = await transaction(async (tx) => {
      const batch = await tx.one<{ programme_id: number }>('SELECT programme_id FROM batches WHERE id = ? FOR UPDATE', [batchId]);
      if (!batch) throw new HttpError(404, 'Batch not found');
      await lockTimetable(tx);
      const old = await openSections(tx, batchId, body.from_semester_id, 'FOR UPDATE');
      if (!old.length) throw new HttpError(409, 'This semester is already finished for the batch');
      const oldIds = old.map((row) => row.id);
      const from = (await tx.one<{ number: number }>('SELECT number FROM semesters WHERE id = ?', [body.from_semester_id]))!;
      if (body.to_semester_id) {
        const to = await tx.one<{ number: number }>('SELECT number FROM semesters WHERE id = ?', [body.to_semester_id]);
        if (to?.number !== from.number + 1) throw new HttpError(400, `Choose a semester ${from.number + 1}`);
      }
      const blockers = await moveBlockers(tx, oldIds);
      if (blockers.length) throw new HttpError(409, `${blockers[0].reason}: ${blockers[0].code} ${blockers[0].title}, section ${blockers[0].section}`, blockers);
      if (!body.accept_unmarked && Number((await unmarkedWork(tx, oldIds))?.n ?? 0)) throw new HttpError(409, 'Some submitted work has no marks yet. Confirm that it stays unmarked.');

      const students = await tx.all<{ id: number; section_id: number }>("SELECT id, section_id FROM users WHERE section_id = ANY(?::int[]) AND role = 'student' AND status = 'active' ORDER BY id FOR UPDATE", [oldIds]);
      const chosen = new Map(body.students.map((row) => [row.id, row]));
      if (chosen.size !== students.length || students.some((row) => !chosen.has(row.id))) throw new HttpError(409, 'The students of these sections changed while you were reviewing them. Reload and check the list.');

      const move = await tx.insert('INSERT INTO semester_moves (batch_id, from_semester_id, to_semester_id, moved_by) VALUES (?, ?, ?, ?)', [batchId, body.from_semester_id, body.to_semester_id, req.user!.id]);
      const created = new Map<string, number>();
      if (body.to_semester_id) {
        for (const name of names) {
          // A section that was prepared in advance is used as it is.
          const ready = await tx.one<{ id: number; closed_at: string | null }>('SELECT id, closed_at FROM sections WHERE batch_id = ? AND semester_id = ? AND name = ? FOR UPDATE', [batchId, body.to_semester_id, name]);
          if (ready?.closed_at) throw new HttpError(409, `Section ${name} of that semester is already finished`);
          const sectionId =
            ready?.id ??
            (await tx.insert('INSERT INTO sections (name, programme_id, batch_id, semester_id, opened_by_move_id) VALUES (?, ?, ?, ?, ?)', [name, batch.programme_id, batchId, body.to_semester_id, move]));
          if (!(await tx.one('SELECT 1 AS ok FROM classes WHERE section_id = ?', [sectionId]))) await copyPlan(tx, sectionId);
          created.set(name, sectionId);
        }
      }
      await tx.exec("UPDATE live_polls SET status = 'closed', closed_at = now() WHERE section_id = ANY(?::int[]) AND status = 'open'", [oldIds]);
      await tx.exec("UPDATE enrollments SET status = 'completed' WHERE section_id = ANY(?::int[]) AND status = 'active'", [oldIds]);

      const touched = new Set<number>(created.values());
      for (const student of students) {
        const choice = chosen.get(student.id)!;
        const target = choice.outcome === 'moved' ? created.get(choice.section)! : choice.outcome === 'held_back' ? choice.junior_section_id : null;
        if (choice.outcome === 'held_back' && target) {
          const fits = await tx.one(
            `SELECT 1 AS ok FROM sections s JOIN semesters sem ON sem.id = s.semester_id
              WHERE s.id = ? AND s.closed_at IS NULL AND s.programme_id = ? AND sem.number = ? AND s.batch_id <> ? FOR SHARE OF s`,
            [target, batch.programme_id, from.number, batchId],
          );
          if (!fits) throw new HttpError(400, 'A student who is held back can only join a running section of the same semester');
        }
        await tx.exec('INSERT INTO semester_move_students (move_id, student_id, outcome, from_section_id, to_section_id) VALUES (?, ?, ?, ?, ?)', [move, student.id, choice.outcome, student.section_id, target]);
        if (target) {
          await tx.exec('UPDATE users u SET section_id = s.id, semester_id = s.semester_id, batch_id = s.batch_id FROM sections s WHERE s.id = ? AND u.id = ?', [target, student.id]);
          touched.add(target);
        } else if (choice.outcome === 'held_back') {
          await tx.exec('UPDATE users SET section_id = NULL WHERE id = ?', [student.id]);
        }
      }
      for (const sectionId of touched) await syncEnrolments(tx, sectionId);
      await tx.exec('UPDATE sections SET closed_at = now() WHERE id = ANY(?::int[])', [oldIds]);
      return { id: move, sections: [...created].map(([name, sectionId]) => ({ id: sectionId, name })), moved: students.filter((row) => chosen.get(row.id)!.outcome === 'moved').map((row) => row.id), total: students.length };
    });
    audit(req.user!.id, 'finish', 'semester', result.id, `batch ${batchId}, ${result.moved.length} of ${result.total} students moved`);
    await notifyUsers(result.moved, {
      type: 'semester_started',
      title: 'Your new semester has started',
      body: 'Your subjects and sections are up to date. Your finished semester stays in your results.',
      link: '/subjects',
      dedupeKey: `semester-move-${result.id}`,
    });
    res.status(201).json({ ok: true, id: result.id, sections: result.sections, moved: result.moved.length });
  }),
);

semesterRouter.post(
  '/semester-moves/:id/undo',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const moveId = intParam(req.params.id);
    await transaction(async (tx) => {
      const move = await tx.one<{ batch_id: number; undone_at: string | null; from_semester_id: number }>('SELECT * FROM semester_moves WHERE id = ? FOR UPDATE', [moveId]);
      if (!move) throw new HttpError(404, 'Semester change not found');
      if (move.undone_at) throw new HttpError(409, 'This was already undone');
      await lockTimetable(tx);
      const students = await tx.all<{ student_id: number; outcome: string; from_section_id: number; to_section_id: number | null }>('SELECT * FROM semester_move_students WHERE move_id = ?', [moveId]);
      const fresh = (await tx.all<{ id: number }>('SELECT id FROM sections WHERE opened_by_move_id = ?', [moveId])).map((row) => row.id);
      const old = (await tx.all<{ id: number }>('SELECT id FROM sections WHERE batch_id = ? AND semester_id = ? AND closed_at IS NOT NULL', [move.batch_id, move.from_semester_id])).map((row) => row.id);
      // Students who went to a section that was there before: held back, or prepared in advance.
      const held = students.filter((row) => row.to_section_id !== null && !fresh.includes(row.to_section_id));
      const junior = [...new Set(held.map((row) => row.to_section_id).filter((value): value is number => value !== null))];
      const heldIds = held.map((row) => row.student_id);
      await tx.all('SELECT id FROM sections WHERE id = ANY(?::int[]) ORDER BY id FOR UPDATE', [[...fresh, ...old, ...junior]]);
      const blocker = await tx.one<{ reason: string }>(
        `SELECT 'the new semester is already finished' AS reason FROM sections WHERE id = ANY(?::int[]) AND closed_at IS NOT NULL
         UNION ALL SELECT 'classes were held' FROM class_sessions cs WHERE cs.section_id = ANY(?::int[]) AND (cs.status <> 'scheduled' OR cs.timetable_id IS NULL
             OR EXISTS (SELECT 1 FROM attendance a WHERE a.session_id = cs.id) OR EXISTS (SELECT 1 FROM attendance_sessions q WHERE q.class_session_id = cs.id))
         UNION ALL SELECT 'there are assignments' FROM assignments WHERE section_id = ANY(?::int[])
         UNION ALL SELECT 'there are quizzes' FROM quizzes WHERE section_id = ANY(?::int[])
         UNION ALL SELECT 'there are examinations' FROM exams WHERE section_id = ANY(?::int[])
         UNION ALL SELECT 'there is study material' FROM resources WHERE section_id = ANY(?::int[])
         UNION ALL SELECT 'there were class questions' FROM live_polls WHERE section_id = ANY(?::int[])
         UNION ALL SELECT 'students were added or moved since' FROM users u LEFT JOIN semester_move_students m ON m.student_id = u.id AND m.move_id = ?
            WHERE (u.section_id = ANY(?::int[]) AND m.student_id IS NULL)
               OR (m.student_id IS NOT NULL AND m.outcome <> 'finished' AND u.section_id IS DISTINCT FROM m.to_section_id)
         UNION ALL SELECT 'a student of another batch joined a subject' FROM enrollments e WHERE e.section_id = ANY(?::int[]) AND e.status = 'active'
            AND NOT EXISTS (SELECT 1 FROM semester_move_students m WHERE m.move_id = ? AND m.student_id = e.student_id)
         UNION ALL SELECT 'a student already has records in the new section' FROM (
              SELECT a.student_id, cs.section_id FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
              UNION ALL SELECT sub.student_id, a.section_id FROM submissions sub JOIN assignments a ON a.id = sub.assignment_id
              UNION ALL SELECT qa.student_id, q.section_id FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
              UNION ALL SELECT r.student_id, e.section_id FROM exam_results r JOIN exams e ON e.id = r.exam_id
              UNION ALL SELECT pa.student_id, p.section_id FROM live_poll_answers pa JOIN live_polls p ON p.id = pa.poll_id
            ) x WHERE x.student_id = ANY(?::int[]) AND x.section_id = ANY(?::int[]) LIMIT 1`,
        [fresh, fresh, fresh, fresh, fresh, fresh, fresh, moveId, fresh, fresh, moveId, heldIds, junior],
      );
      if (blocker) throw new HttpError(409, `This can no longer be undone: ${blocker.reason}.`);

      const from = [...new Set(students.map((row) => row.from_section_id))];
      const reopened = [...new Set([...from, ...old])];
      await tx.exec('UPDATE sections SET closed_at = NULL, reopened_until = NULL, reopen_reason = NULL WHERE id = ANY(?::int[])', [reopened]);
      await tx.exec("UPDATE enrollments SET status = 'active' WHERE section_id = ANY(?::int[]) AND status = 'completed'", [reopened]);
      for (const student of students) {
        await tx.exec('UPDATE users u SET section_id = s.id, semester_id = s.semester_id, batch_id = s.batch_id FROM sections s WHERE s.id = ? AND u.id = ?', [student.from_section_id, student.student_id]);
      }
      await tx.exec("UPDATE enrollments SET status = 'dropped' WHERE student_id = ANY(?::int[]) AND section_id = ANY(?::int[]) AND decided_by = 'rule' AND status = 'active'", [heldIds, junior]);
      await tx.exec('DELETE FROM sections WHERE id = ANY(?::int[])', [fresh]);
      await tx.exec('UPDATE semester_moves SET undone_at = now() WHERE id = ?', [moveId]);
    });
    audit(req.user!.id, 'undo', 'semester', moveId, 'semester change undone');
    res.json({ ok: true });
  }),
);

// ---- Corrections after the end ------------------------------------------------------

semesterRouter.post(
  '/sections/:id/reopen',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const sectionId = intParam(req.params.id);
    const body = parse(z.object({ reason: z.string().trim().min(10, 'Write a reason of at least 10 characters').max(400), days: z.coerce.number().int().min(1).max(14) }), req.body);
    const section = await db.one<{ closed_at: string | null; label: string }>(`SELECT s.closed_at, ${sectionLabel()} AS label FROM sections s ${sectionJoins()} WHERE s.id = ?`, [sectionId]);
    if (!section) throw new HttpError(404, 'Section not found');
    if (!section.closed_at) throw new HttpError(409, 'This section is still running');
    await db.exec("UPDATE sections SET reopened_until = now() + (? || ' days')::interval, reopen_reason = ? WHERE id = ?", [String(body.days), body.reason, sectionId]);
    audit(req.user!.id, 'reopen', 'section', sectionId, `${body.days} days: ${body.reason}`);
    const teachers = await db.all<{ teacher_id: number }>('SELECT DISTINCT teacher_id FROM faculty_courses WHERE section_id = ?', [sectionId]);
    await notifyUsers(teachers.map((row) => row.teacher_id), {
      type: 'section_reopened',
      title: `${section.label} is open for corrections`,
      body: `For ${body.days} ${body.days === 1 ? 'day' : 'days'} you can correct marks and attendance. Reason: ${body.reason}`,
      link: '/history',
      dedupeKey: `reopen-${sectionId}-${Date.now()}`,
    });
    res.json({ ok: true });
  }),
);

semesterRouter.delete(
  '/sections/:id/reopen',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const sectionId = intParam(req.params.id);
    const changed = await db.exec('UPDATE sections SET reopened_until = NULL WHERE id = ? AND reopened_until > now()', [sectionId]);
    if (!changed) throw new HttpError(409, 'This section is not open for corrections');
    audit(req.user!.id, 'lock', 'section', sectionId, 'corrections finished');
    res.json({ ok: true });
  }),
);

// ---- Looking back ---------------------------------------------------------------------

semesterRouter.get(
  '/history',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const reach =
      user.role === 'student'
        ? { sql: "EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = ? AND e.course_id = x.course_id AND e.section_id = x.section_id AND e.status = 'completed')", params: [user.id] as unknown[] }
        : classReach(user, 'x');
    res.json({
      classes: await db.all(
        `SELECT x.course_id, x.section_id, c.code, c.title, ${sectionLabel()} AS section_label, sem.number AS semester_number, sem.academic_year,
                s.closed_at, CASE WHEN s.reopened_until > now() THEN s.reopened_until END AS reopened_until, s.reopen_reason,
                (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = x.course_id AND e.section_id = x.section_id AND e.status = 'completed') AS students,
                (SELECT string_agg(u.full_name, ', ' ORDER BY u.full_name) FROM faculty_courses fc JOIN users u ON u.id = fc.teacher_id
                  WHERE fc.course_id = x.course_id AND fc.section_id = x.section_id) AS teachers
           FROM classes x JOIN courses c ON c.id = x.course_id JOIN sections s ON s.id = x.section_id AND s.closed_at IS NOT NULL ${sectionJoins()}
          WHERE ${reach.sql} ORDER BY s.closed_at DESC, s.name, c.code LIMIT 500`,
        reach.params,
      ),
    });
  }),
);

/** One finished class. A student sees the own row only. */
semesterRouter.get(
  '/history/:sectionId/:courseId',
  asyncHandler(async (req, res) => {
    const sectionId = intParam(req.params.sectionId);
    const courseId = intParam(req.params.courseId);
    const user = req.user!;
    const student = user.role === 'student' ? user.id : null;
    const allowed = student ? await isEnrolled(student, courseId, sectionId) : await canReadClass(user, courseId, sectionId);
    if (!allowed) throw new HttpError(403, 'This is not your class');
    const [students, assignments, exams, quizzes, sessions] = await Promise.all([
      db.all(
        `SELECT u.id, u.full_name, u.institutional_id,
                (SELECT COUNT(*) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id WHERE a.student_id = u.id AND cs.course_id = e.course_id AND cs.section_id = e.section_id AND cs.status = 'completed') AS marked,
                (SELECT COUNT(*) FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id WHERE a.student_id = u.id AND cs.course_id = e.course_id AND cs.section_id = e.section_id AND cs.status = 'completed' AND a.status IN ('present', 'late')) AS attended,
                (SELECT SUM(sub.marks) FROM submissions sub JOIN assignments a ON a.id = sub.assignment_id WHERE sub.student_id = u.id AND a.course_id = e.course_id AND a.section_id = e.section_id) AS assignment_marks,
                (SELECT SUM(r.marks) FROM exam_results r JOIN exams x ON x.id = r.exam_id WHERE r.student_id = u.id AND x.course_id = e.course_id AND x.section_id = e.section_id AND x.results_published) AS exam_marks
           FROM enrollments e JOIN users u ON u.id = e.student_id
          WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'completed' AND (?::int IS NULL OR u.id = ?::int) ORDER BY u.full_name`,
        [courseId, sectionId, student, student],
      ),
      db.all('SELECT id, title, max_marks, due_at FROM assignments WHERE course_id = ? AND section_id = ? ORDER BY due_at', [courseId, sectionId]),
      db.all('SELECT id, exam_type, exam_date, max_marks FROM exams WHERE course_id = ? AND section_id = ? AND (?::int IS NULL OR (is_published AND results_published)) ORDER BY exam_date', [courseId, sectionId, student]),
      db.all('SELECT id, title, total_marks FROM quizzes WHERE course_id = ? AND section_id = ? AND is_published ORDER BY start_at', [courseId, sectionId]),
      db.one("SELECT COUNT(*) AS held FROM class_sessions WHERE course_id = ? AND section_id = ? AND status = 'completed'", [courseId, sectionId]),
    ]);
    res.json({ students, assignments, exams, quizzes, classes_held: (sessions as { held: number }).held });
  }),
);
