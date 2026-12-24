import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { asyncHandler, parse } from '../http.js';
import { authenticate } from '../middleware/auth.js';
import { readableResourceFilter } from '../services/access.js';

export const searchRouter = Router();

// Marks around the found words. They cannot stand in a note, so a note cannot fake them.
const OPEN = '\uE000';
const CLOSE = '\uE001';

/** Search inside the notes and past papers that this person may read. */
searchRouter.get(
  '/search',
  authenticate,
  asyncHandler(async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(2).max(120) }), req.query);
    const user = req.user!;
    const readable = readableResourceFilter(user, 'r');
    const courses: Record<string, { sql: string; params: unknown[] }> = {
      admin: { sql: 'TRUE', params: [] },
      student: {
        sql: "r.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ? AND status IN ('active', 'completed'))",
        params: [user.id],
      },
      teacher: { sql: 'r.course_id IN (SELECT course_id FROM faculty_courses WHERE teacher_id = ?)', params: [user.id] },
      hod: {
        sql: `(r.course_id IN (SELECT id FROM courses WHERE department_id = ?)
               OR r.course_id IN (SELECT course_id FROM faculty_courses WHERE teacher_id = ?))`,
        params: [user.department_id, user.id],
      },
    };
    const mine = courses[user.role];
    const results = await db.all(
      `WITH asked AS (SELECT websearch_to_tsquery('english', ?) AS words),
            found AS (
              SELECT r.id, r.title, r.kind, r.exam_year, r.text_content, c.id AS course_id, c.code, asked.words,
                     (to_tsvector('english', r.title) @@ asked.words OR r.title ILIKE '%' || ? || '%') AS in_title,
                     ts_rank(material_words(r.title, r.text_content), asked.words) AS score
                FROM resources r JOIN courses c ON c.id = r.course_id CROSS JOIN asked
               -- Two lookups in place of an OR, so that the first can use its index.
               WHERE r.id IN (SELECT w.id FROM resources w, asked WHERE material_words(w.title, w.text_content) @@ asked.words
                              UNION SELECT w.id FROM resources w WHERE w.title ILIKE '%' || ? || '%')
                 AND ${mine.sql} AND ${readable.sql}
               ORDER BY in_title DESC, score DESC, r.id LIMIT 8)
       SELECT id, title, kind, exam_year, course_id, code,
              ts_headline('english', left(text_content, 300000), words, ?) AS snippet
         FROM found ORDER BY in_title DESC, score DESC, id`,
      [q, q.replace(/[\\%_]/g, '\\$&'), q.replace(/[\\%_]/g, '\\$&'), ...mine.params, ...readable.params, `StartSel=${OPEN}, StopSel=${CLOSE}, MaxWords=34, MinWords=20`],
    );
    res.json({ results });
  }),
);
