import { Router } from 'express';
import fs from 'node:fs';
import { z } from 'zod';
import { db } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../services/audit.js';
import { canAccessCourse, canManageClass, canManageCourse, canReadResource, readableResourceFilter } from '../services/access.js';
import { extractText, filePathFor, removeFile, uploadFile } from '../services/files.js';
import { deleteDocument, indexDocument } from '../services/aiClient.js';
import { courseStudentIds, enrolledStudentIds, notifyUsers } from '../services/notify.js';

/** The last examination papers may be of next year's session, but not later. */
const EXAM_YEAR = z.coerce.number().int().min(1950).max(new Date().getFullYear() + 1).optional();

export const resourcesRouter = Router();
resourcesRouter.use(authenticate);

resourcesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const courseId = Number(req.query.course_id);
    if (!courseId) throw new HttpError(400, 'course_id is required');
    if (!(await canAccessCourse(req.user!, courseId))) throw new HttpError(403, 'You cannot access this subject');
    const readable = readableResourceFilter(req.user!, 'r');
    const rows = await db.all(
      `SELECT r.id, r.course_id, r.title, r.description, r.file_name, r.mime_type, r.size_bytes,
              r.audience, r.status, r.index_message, r.version, r.created_at, r.kind, r.exam_year, r.exam_type,
              u.full_name AS uploader, LENGTH(COALESCE(r.text_content, '')) AS text_length
         FROM resources r JOIN users u ON u.id = r.uploader_id
        WHERE r.course_id = ? AND ${readable.sql}
        ORDER BY r.created_at DESC`,
      [courseId, ...readable.params],
    );
    res.json({ resources: rows });
  }),
);

resourcesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one(
      `SELECT r.*, u.full_name AS uploader, c.code AS course_code, c.title AS course_title
         FROM resources r JOIN users u ON u.id = r.uploader_id JOIN courses c ON c.id = r.course_id
        WHERE r.id = ?`,
      [id],
    );
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canReadResource(req.user!, row as never))) throw new HttpError(403, 'You cannot open this material');
    res.json({ resource: row });
  }),
);

resourcesRouter.post(
  '/',
  requireRole('teacher', 'hod', 'admin'),
  uploadFile('file'),
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        course_id: z.coerce.number().int().positive(),
        title: z.string().min(2).max(200),
        description: z.string().max(1000).optional().default(''),
        section_id: z.coerce.number().int().positive().optional(),
        audience: z.enum(['students', 'faculty', 'all']).default('students'),
        text_content: z.string().optional(),
        kind: z.enum(['notes', 'past_paper']).default('notes'),
        exam_year: EXAM_YEAR,
        exam_type: z.enum(['internal', 'midterm', 'end_semester', 'practical']).optional(),
      }),
      req.body,
    );
    if (!(await canManageCourse(req.user!, body.course_id))) {
      throw new HttpError(403, 'You can only add materials to your assigned subjects');
    }
    if (body.section_id && !(await canManageClass(req.user!, body.course_id, body.section_id))) throw new HttpError(403, 'This is not your class');
    const paper = body.kind === 'past_paper';
    if (paper && !body.exam_year) throw new HttpError(400, 'Say from which year this paper is');
    if (!req.file && !body.text_content) {
      throw new HttpError(400, 'Attach a PDF/TXT/MD/CSV file or provide note text');
    }

    let text = (body.text_content ?? '').trim();
    if (req.file) {
      try {
        text = (await extractText(req.file.path)).trim() || text;
      } catch (err) {
        removeFile(req.file.filename);
        throw new HttpError(400, `Could not read the file: ${(err as Error).message}`);
      }
    }
    if (!text) {
      removeFile(req.file?.filename);
      throw new HttpError(400, 'No readable text found in this file');
    }

    const resourceId = await db.insert(
      `INSERT INTO resources (course_id, section_id, uploader_id, title, description, file_name,
         stored_name, mime_type, size_bytes, text_content, audience, kind, exam_year, exam_type, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        body.course_id,
        body.section_id ?? null,
        req.user!.id,
        body.title,
        body.description,
        req.file?.originalname ?? `${body.title}.txt`,
        req.file?.filename ?? null,
        req.file?.mimetype ?? 'text/plain',
        req.file?.size ?? Buffer.byteLength(text, 'utf8'),
        text,
        body.audience,
        body.kind,
        paper ? body.exam_year : null,
        paper ? (body.exam_type ?? null) : null,
      ],
    );
    audit(req.user!.id, 'create', 'resource', resourceId, body.title);
    if (body.audience !== 'faculty') {
      const students = body.section_id
        ? await enrolledStudentIds(body.course_id, body.section_id)
        : await courseStudentIds(body.course_id);
      await notifyUsers(students, {
        type: 'resource_new',
        title: `${paper ? 'New past paper' : 'New study material'}: ${body.title}`,
        body: body.description || 'Your teacher published new material for this subject.',
        link: `/subjects/${body.course_id}`,
        courseId: body.course_id,
        dedupeKey: `resource-new-${resourceId}`,
      });
    }

    // Index asynchronously; upload must not fail if the AI service is down.
    void indexResource(resourceId).catch(() => undefined);
    res.status(201).json({ id: resourceId, status: 'pending' });
  }),
);

/** Correct the title, the description or who may read a file without uploading it again. */
resourcesRouter.patch(
  '/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const body = parse(z.object({ title: z.string().trim().min(2).max(200), description: z.string().max(1000).default(''), audience: z.enum(['students', 'faculty', 'all']) }), req.body);
    const row = await db.one<{ course_id: number; section_id: number | null; title: string; audience: string }>('SELECT course_id, section_id, title, audience FROM resources WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your subject');
    await db.exec('UPDATE resources SET title = ?, description = ?, audience = ? WHERE id = ?', [body.title, body.description, body.audience, id]);
    audit(req.user!.id, 'update', 'resource', id, `was: ${row.title}, for ${row.audience}`);
    if (row.audience === 'faculty' && body.audience !== 'faculty') {
      await notifyUsers(row.section_id ? await enrolledStudentIds(row.course_id, row.section_id) : await courseStudentIds(row.course_id), {
        type: 'resource_new',
        title: `New study material: ${body.title}`,
        body: body.description || 'Your teacher published new material for this subject.',
        link: `/subjects/${row.course_id}`,
        courseId: row.course_id,
        dedupeKey: `resource-new-${id}`,
      });
    }
    // The tutor names its sources by title.
    if (body.title !== row.title) void indexResource(id).catch(() => undefined);
    res.json({ ok: true });
  }),
);

export async function indexResource(resourceId: number): Promise<void> {
  const row = await db.one<{
    id: number;
    title: string;
    course_id: number;
    text_content: string | null;
    mime_type: string | null;
    kind: string;
  }>('SELECT r.id, r.title, r.course_id, r.text_content, r.mime_type, r.kind FROM resources r WHERE r.id = ?', [
    resourceId,
  ]);
  // The tutor and the question drafts read only what is indexed, so a paper stays out of both.
  if (!row || row.kind === 'past_paper') return;
  if (!row.text_content?.trim()) {
    await db.exec("UPDATE resources SET status = 'failed', index_message = ? WHERE id = ?", [
      'No text to index',
      resourceId,
    ]);
    return;
  }
  try {
    const result = await indexDocument({
      document_id: `resource-${row.id}`,
      course_id: row.course_id,
      title: row.title,
      text: row.text_content,
      content_type: row.mime_type ?? 'text/plain',
    });
    await db.exec("UPDATE resources SET status = 'indexed', index_message = ? WHERE id = ?", [
      `${result.chunks} chunks indexed`,
      resourceId,
    ]);
  } catch (err) {
    await db.exec("UPDATE resources SET status = 'failed', index_message = ? WHERE id = ?", [
      (err as Error).message.slice(0, 300),
      resourceId,
    ]);
  }
}

resourcesRouter.post(
  '/:id/reindex',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ course_id: number; kind: string }>('SELECT course_id, kind FROM resources WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your subject');
    if (row.kind === 'past_paper') throw new HttpError(400, 'The tutor does not read past papers');
    await db.exec("UPDATE resources SET status = 'pending', index_message = NULL WHERE id = ?", [id]);
    await indexResource(id);
    res.json(await db.one('SELECT status, index_message FROM resources WHERE id = ?', [id]));
  }),
);

resourcesRouter.get(
  '/:id/download',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one('SELECT * FROM resources WHERE id = ?', [id]);
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canReadResource(req.user!, row as never))) throw new HttpError(403, 'You cannot open this material');
    if (row.stored_name) {
      const file = filePathFor(String(row.stored_name));
      if (fs.existsSync(file)) {
        res.download(file, String(row.file_name));
        return;
      }
    }
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${encodeURIComponent(String(row.file_name))}"`);
    res.send(String(row.text_content ?? ''));
  }),
);

resourcesRouter.delete(
  '/:id',
  requireRole('teacher', 'hod', 'admin'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const row = await db.one<{ course_id: number; stored_name: string | null; uploader_id: number }>(
      'SELECT course_id, stored_name, uploader_id FROM resources WHERE id = ?',
      [id],
    );
    if (!row) throw new HttpError(404, 'Resource not found');
    if (!(await canManageCourse(req.user!, row.course_id))) throw new HttpError(403, 'Not your subject');
    await db.exec('DELETE FROM resources WHERE id = ?', [id]);
    removeFile(row.stored_name);
    await deleteDocument(`resource-${id}`).catch(() => undefined);
    audit(req.user!.id, 'delete', 'resource', id, '');
    res.json({ ok: true });
  }),
);
