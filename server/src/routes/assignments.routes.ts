import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import type { SessionUser } from '../auth.js';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, canManageClass, canReadClass, classReach, isActiveInClass, isEnrolled, openSection } from '../services/access.js';
import { filePathFor, upload, extractText } from '../services/files.js';
import { aiHealth, suggestComments } from '../services/aiClient.js';
import { enrolledStudentIds, notifyUsers } from '../services/notify.js';

export const assignmentsRouter = Router();
assignmentsRouter.use(authenticate);

assignmentsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id) || null;
    if (courseId && !(await canAccessCourse(req.user!, courseId))) {
      throw new HttpError(403, 'You cannot access this course');
    }

    if (req.user!.role === 'student') {
      const rows = await db.all(
        `SELECT a.*, c.code, c.title AS course_title, s.name AS section_name,
                sub.id AS submission_id, sub.status AS submission_status, sub.marks, sub.feedback,
                sub.submitted_at, sub.note
           FROM assignments a
           JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
           JOIN courses c ON c.id = a.course_id
           JOIN sections s ON s.id = a.section_id
           LEFT JOIN submissions sub ON sub.assignment_id = a.id AND sub.student_id = e.student_id
          WHERE e.student_id = ? AND e.status = 'active' AND (?::int IS NULL OR a.course_id = ?::int)
          ORDER BY a.due_at DESC`,
        [req.user!.id, courseId, courseId],
      );
      res.json({ assignments: rows });
      return;
    }

    // Everyone who teaches the class sees its work, whoever set it.
    const reach = classReach(req.user!, 'a');
    const rows = await db.all(
      `SELECT a.*, c.code, c.title AS course_title, s.name AS section_name,
              (SELECT COUNT(*) FROM submissions s2 WHERE s2.assignment_id = a.id) AS submission_count,
              (SELECT COUNT(*) FROM submissions s2 WHERE s2.assignment_id = a.id AND s2.status = 'reviewed') AS reviewed_count,
              (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = a.course_id AND e.section_id = a.section_id AND e.status = 'active') AS class_size
         FROM assignments a
         JOIN courses c ON c.id = a.course_id
         JOIN sections s ON s.id = a.section_id
        WHERE ${reach.sql} AND ${openSection('s')} AND (?::int IS NULL OR a.course_id = ?::int)
        ORDER BY a.due_at DESC`,
      [...reach.params, courseId, courseId],
    );
    res.json({ assignments: rows });
  }),
);

assignmentsRouter.post(
  '/',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        course_id: z.coerce.number().int().positive(),
        section_id: z.coerce.number().int().positive(),
        title: z.string().min(2).max(200),
        description: z.string().max(5000).optional().default(''),
        due_at: z.string().min(10),
        max_marks: z.coerce.number().int().min(1).max(100).default(20),
      }),
      req.body,
    );
    if (!(await canManageClass(req.user!, body.course_id, body.section_id))) throw new HttpError(403, 'This is not your class');
    if (Number.isNaN(Date.parse(body.due_at))) throw new HttpError(400, 'Invalid due date');
    const id = await db.insert(
      'INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [body.course_id, body.section_id, req.user!.id, body.title, body.description, body.due_at, body.max_marks],
    );
    audit(req.user!.id, 'create', 'assignment', id, body.title);
    await notifyUsers(await enrolledStudentIds(body.course_id, body.section_id), {
      type: 'assignment_new',
      title: `New assignment: ${body.title}`,
      body: `Due ${new Date(body.due_at).toLocaleString('en-IN')}. Maximum marks: ${body.max_marks}.`,
      link: `/assignments/${id}`,
      courseId: body.course_id,
      dedupeKey: `assignment-new-${id}`,
    });
    res.status(201).json({ id });
  }),
);

assignmentsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const assignment = await db.one(
      `SELECT a.*, c.code, c.title AS course_title, s.name AS section_name, u.full_name AS teacher_name
         FROM assignments a JOIN courses c ON c.id = a.course_id
         JOIN sections s ON s.id = a.section_id JOIN users u ON u.id = a.teacher_id
        WHERE a.id = ?`,
      [id],
    );
    if (!assignment) throw new HttpError(404, 'Assignment not found');

    if (req.user!.role === 'student') {
      if (!(await isEnrolled(req.user!.id, Number(assignment.course_id), Number(assignment.section_id)))) {
        throw new HttpError(403, 'You are not enrolled in this class');
      }
      const submission = await db.one('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?', [
        id,
        req.user!.id,
      ]);
      const can_submit = await isActiveInClass(req.user!.id, Number(assignment.course_id), Number(assignment.section_id));
      res.json({ assignment, submission: submission ?? null, can_submit });
      return;
    }

    if (!(await canReadClass(req.user!, Number(assignment.course_id), Number(assignment.section_id)))) {
      throw new HttpError(403, 'Not your class');
    }
    const submissions = await db.all(
      `SELECT s.*, u.full_name, u.institutional_id, u.email
         FROM submissions s JOIN users u ON u.id = s.student_id
        WHERE s.assignment_id = ? ORDER BY s.submitted_at`,
      [id],
    );
    res.json({ assignment, submissions, can_mark: await canManageClass(req.user!, Number(assignment.course_id), Number(assignment.section_id)) });
  }),
);

async function ownAssignment(user: SessionUser, id: number) {
  const row = await db.one<{ id: number; course_id: number; section_id: number; title: string; description: string | null; due_at: string; max_marks: number }>('SELECT * FROM assignments WHERE id = ?', [id]);
  if (!row) throw new HttpError(404, 'Assignment not found');
  if (!(await canManageClass(user, row.course_id, row.section_id))) throw new HttpError(403, 'Not your class');
  return row;
}

assignmentsRouter.put(
  '/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const row = await ownAssignment(req.user!, intParam(req.params.id));
    const body = parse(
      z.object({
        title: z.string().trim().min(2).max(200),
        description: z.string().max(3000).default(''),
        due_at: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Enter a valid date'),
        max_marks: z.coerce.number().int().min(1).max(100),
      }),
      req.body,
    );
    if (body.max_marks !== row.max_marks && (await db.one('SELECT 1 AS ok FROM submissions WHERE assignment_id = ? AND marks IS NOT NULL', [row.id]))) {
      throw new HttpError(409, 'Some work is already marked, so the maximum marks stay as they are');
    }
    const moved = new Date(body.due_at).getTime() !== new Date(row.due_at).getTime();
    await transaction(async (tx) => {
      await tx.exec('UPDATE assignments SET title = ?, description = ?, due_at = ?, max_marks = ? WHERE id = ?', [body.title, body.description, new Date(body.due_at).toISOString(), body.max_marks, row.id]);
      // Late means later than the deadline that counts now. Marked work keeps its status.
      if (moved) await tx.exec("UPDATE submissions SET status = CASE WHEN submitted_at > ? THEN 'late' ELSE 'submitted' END WHERE assignment_id = ? AND status <> 'reviewed'", [new Date(body.due_at).toISOString(), row.id]);
    });
    audit(req.user!.id, 'update', 'assignment', row.id, `was: ${row.title}, due ${new Date(row.due_at).toISOString()}, ${row.max_marks} marks`);
    if (moved) {
      await notifyUsers(await enrolledStudentIds(row.course_id, row.section_id), {
        type: 'assignment_changed',
        title: `New deadline: ${body.title}`,
        body: `It is now due ${new Date(body.due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}.`,
        link: `/assignments/${row.id}`,
        courseId: row.course_id,
        dedupeKey: `assignment-due-${row.id}-${new Date(body.due_at).getTime()}`,
      });
    }
    res.json({ ok: true });
  }),
);

assignmentsRouter.delete(
  '/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const row = await ownAssignment(req.user!, intParam(req.params.id));
    if (await db.one('SELECT 1 AS ok FROM submissions WHERE assignment_id = ? LIMIT 1', [row.id])) throw new HttpError(409, 'Students have handed in work, so this assignment is part of the record');
    await db.exec('DELETE FROM assignments WHERE id = ?', [row.id]);
    audit(req.user!.id, 'delete', 'assignment', row.id, row.title);
    res.json({ ok: true });
  }),
);

assignmentsRouter.post(
  '/:id/submit',
  requireRole('student'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const assignment = await db.one<{ id: number; course_id: number; section_id: number; due_at: string }>(
      'SELECT * FROM assignments WHERE id = ?',
      [id],
    );
    if (!assignment) throw new HttpError(404, 'Assignment not found');
    if (!(await isActiveInClass(req.user!.id, assignment.course_id, assignment.section_id))) {
      throw new HttpError(403, 'You are not enrolled in this class');
    }
    if (!req.file && !req.body.note) throw new HttpError(400, 'Attach a file or write a note');

    const existing = await db.one<{ id: number; status: string; stored_name: string | null }>(
      'SELECT id, status, stored_name FROM submissions WHERE assignment_id = ? AND student_id = ?',
      [id, req.user!.id],
    );
    if (existing?.status === 'reviewed') {
      throw new HttpError(409, 'This submission was already reviewed. Contact your teacher.');
    }
    const late = new Date(assignment.due_at).getTime() < Date.now();
    const status = late ? 'late' : 'submitted';

    if (existing) {
      await db.exec(
        `UPDATE submissions SET file_name = COALESCE(?, file_name), stored_name = COALESCE(?, stored_name),
                note = ?, submitted_at = now(), status = ? WHERE id = ?`,
        [
          req.file?.originalname ?? null,
          req.file?.filename ?? null,
          req.body.note ?? null,
          status,
          existing.id,
        ],
      );
      res.json({ id: existing.id, status });
      return;
    }
    const submissionId = await db.insert(
      `INSERT INTO submissions (assignment_id, student_id, file_name, stored_name, note, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.user!.id,
        req.file?.originalname ?? null,
        req.file?.filename ?? null,
        req.body.note ?? null,
        status,
      ],
    );
    res.status(201).json({ id: submissionId, status });
  }),
);

assignmentsRouter.get(
  '/submissions/:id/file',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one(
      'SELECT s.*, a.course_id, a.section_id FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.id = ?',
      [id],
    );
    if (!row) throw new HttpError(404, 'Submission not found');
    const isOwner = Number(row.student_id) === req.user!.id;
    if (!isOwner && !(await canReadClass(req.user!, Number(row.course_id), Number(row.section_id)))) {
      throw new HttpError(403, 'Not allowed');
    }
    if (!row.stored_name) throw new HttpError(404, 'No file attached');
    const file = filePathFor(String(row.stored_name));
    if (!fs.existsSync(file)) throw new HttpError(404, 'File is no longer available');
    res.download(file, String(row.file_name ?? 'submission'));
  }),
);

const READ_LIMIT = 40_000;

async function submittedWork(id: number) {
  const row = await db.one<{ course_id: number; section_id: number; title: string; description: string | null; note: string | null; stored_name: string | null }>(
    'SELECT s.note, s.stored_name, a.course_id, a.section_id, a.title, a.description FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.id = ?',
    [id],
  );
  if (!row) throw new HttpError(404, 'Submission not found');
  let unreadable: string | null = null;
  let file = '';
  if (row.stored_name) {
    const path = filePathFor(row.stored_name);
    if (!fs.existsSync(path)) unreadable = 'The file is no longer on the server.';
    else {
      file = await extractText(path).catch(() => '');
      if (!file) unreadable = 'No text could be read from this file. It may be a scan or photos, so open the original.';
    }
  }
  const text = [row.note?.trim(), file].filter(Boolean).join('\n\n').slice(0, READ_LIMIT);
  return { ...row, text, unreadable };
}

/** "400-600 words" in the instructions, so that nobody has to count. */
function wordsAsked(description: string | null): { from: number; to: number } | null {
  const match = /(\d{2,5})\s*(?:-|\u2013|to|and)\s*(\d{2,5})\s*words/i.exec(description ?? '');
  return match && Number(match[1]) < Number(match[2]) ? { from: Number(match[1]), to: Number(match[2]) } : null;
}

assignmentsRouter.get(
  '/submissions/:id/work',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const work = await submittedWork(intParam(req.params.id));
    if (!(await canReadClass(req.user!, work.course_id, work.section_id))) throw new HttpError(403, 'Not your class');
    const health = await aiHealth();
    res.json({
      text: work.text,
      unreadable: work.unreadable,
      words: work.text.split(/\s+/).filter(Boolean).length,
      asked: wordsAsked(work.description),
      suggestions_available: health?.tutor_provider === 'local',
    });
  }),
);

/** Comments for the teacher to choose from. Nothing is saved, and the student sees nothing of it. */
assignmentsRouter.post(
  '/submissions/:id/suggestions',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const work = await submittedWork(id);
    if (!(await canManageClass(req.user!, work.course_id, work.section_id))) throw new HttpError(403, 'Not your class');
    if (work.text.trim().split(/\s+/).length < 8) throw new HttpError(409, 'There is too little text to compare with the notes');
    // The comments quote the notes, so only notes this student may read are used.
    const documents = await db.all<{ id: number }>(
      "SELECT id FROM resources WHERE course_id = ? AND status = 'indexed' AND audience <> 'faculty' AND (section_id IS NULL OR section_id = ?)",
      [work.course_id, work.section_id],
    );
    if (!documents.length) throw new HttpError(409, 'This course has no readable notes to compare with');
    const result = await suggestComments({
      task: `${work.title}. ${work.description ?? ''}`.slice(0, 2000),
      work: work.text.slice(0, 12_000),
      course_id: work.course_id,
      allowed_document_ids: documents.map((row) => `resource-${row.id}`),
    });
    if (!result.available) throw new HttpError(409, 'The AI model on this computer is not running');
    audit(req.user!.id, 'suggest', 'feedback', id, `${result.points.length} comments`);
    res.json({ points: result.points });
  }),
);

assignmentsRouter.post(
  '/submissions/:id/grade',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(
      z.object({
        marks: z.coerce.number().min(0),
        feedback: z.string().max(3000).optional().default(''),
        ai_helped: z.boolean().optional().default(false),
      }),
      req.body,
    );
    const row = await db.one<{
      id: number;
      assignment_id: number;
      course_id: number;
      section_id: number;
      max_marks: number;
      student_id: number;
      marks: number | null;
      title: string;
    }>(
      `SELECT s.id, s.assignment_id, s.student_id, s.marks, a.course_id, a.section_id, a.max_marks, a.title FROM submissions s
         JOIN assignments a ON a.id = s.assignment_id WHERE s.id = ?`,
      [id],
    );
    if (!row) throw new HttpError(404, 'Submission not found');
    if (!(await canManageClass(req.user!, row.course_id, row.section_id))) throw new HttpError(403, 'Not your class');
    if (body.marks > row.max_marks) throw new HttpError(400, `Marks cannot exceed ${row.max_marks}`);
    await db.exec(
      `UPDATE submissions SET marks = ?, feedback = ?, ai_helped = ?, status = 'reviewed', graded_by = ?, graded_at = now()
        WHERE id = ?`,
      [body.marks, body.feedback, body.ai_helped, req.user!.id, id],
    );
    audit(req.user!.id, 'grade', 'submission', id, `marks=${body.marks}`);
    await notifyUsers([Number(row.student_id)], {
      type: 'assignment_graded',
      title: `Your work was evaluated: ${row.title}`,
      body: `Marks: ${body.marks} / ${row.max_marks}.${body.feedback ? ` Feedback: ${body.feedback}` : ''}`,
      link: `/assignments/${row.assignment_id}`,
      courseId: row.course_id,
      // A changed mark is news again; saving the same mark twice is not.
      dedupeKey: `submission-graded-${id}${row.marks === null || Number(row.marks) === body.marks ? '' : `-${Date.now()}`}`,
    });
    res.json({ ok: true });
  }),
);
