import { Router } from 'express';
import { z } from 'zod';
import { db, transaction } from '../db.js';
import { asyncHandler, HttpError, intParam, parse } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { canAccessCourse, canManageCourse, readableResourceFilter } from '../services/access.js';
import { audit } from '../services/audit.js';
import { findLoop, headingsOf, suggestConcept, type MapLink, type MapUnit } from '../services/courseMap.js';
import { courseStudentIds, notifyUsers } from '../services/notify.js';
import { visibleToStudent } from '../services/practice.js';

export const courseMapRouter = Router();
courseMapRouter.use(authenticate);
const staff = requireRole('teacher', 'hod', 'admin');

interface MapRow {
  id: number;
  version: number;
  status: string;
  revision: number;
  units: MapUnit[];
  links: MapLink[];
  edited_at: string;
  approved_at: string | null;
}

const mapOf = (courseId: number, status: 'draft' | 'approved') =>
  db.one<MapRow & { edited_by_name: string; approved_by_name: string | null }>(
    `SELECT m.*, e.full_name AS edited_by_name, a.full_name AS approved_by_name FROM course_maps m
       JOIN users e ON e.id = m.edited_by LEFT JOIN users a ON a.id = m.approved_by WHERE m.course_id = ? AND m.status = ?`,
    [courseId, status],
  );

const conceptsOf = (units: MapUnit[]) => units.flatMap((unit) => unit.concepts);

courseMapRouter.get(
  '/courses/:id/map',
  asyncHandler(async (req, res) => {
    const courseId = intParam(req.params.id);
    const user = req.user!;
    if (!(await canAccessCourse(user, courseId))) throw new HttpError(403, 'You cannot access this subject');
    const approved = await mapOf(courseId, 'approved');
    // Notes the reader may open. A concept keeps no link to a file they cannot read.
    const readable = readableResourceFilter(user, 'r');
    const notes = await db.all<{ id: number; title: string }>(`SELECT r.id, r.title FROM resources r WHERE r.course_id = ? AND r.kind = 'notes' AND ${readable.sql} ORDER BY r.created_at`, [courseId, ...readable.params]);

    if (user.role === 'student') {
      const visible = visibleToStudent(user.id);
      const rows = approved
        ? await db.all<{ concept_id: number; questions: number; tried: number; right_now: number; settled: number }>(
            `SELECT qc.concept_id, COUNT(*) AS questions, COUNT(card.last_reviewed_at) AS tried,
                    COUNT(*) FILTER (WHERE card.last_correct) AS right_now, COUNT(*) FILTER (WHERE card.last_correct AND card.box >= 3) AS settled
               FROM question_concepts qc JOIN practice_questions pq ON pq.id = qc.question_id
               LEFT JOIN practice_cards card ON card.question_id = pq.id AND card.student_id = ?
              WHERE pq.course_id = ? AND ${visible.sql} GROUP BY qc.concept_id`,
            [user.id, courseId, ...visible.params],
          )
        : [];
      const states = Object.fromEntries(
        rows.map((row) => {
          // Comfortable: nothing answered wrongly last time, and two questions (or all there are)
          // right again after a gap of days. Anything less is simply practised.
          const comfortable = row.tried > 0 && row.right_now === row.tried && row.settled >= Math.min(2, row.questions);
          return [row.concept_id, { state: comfortable ? 'comfortable' : row.tried ? 'practised' : 'not_started', questions: row.questions }];
        }),
      );
      res.json({ approved: approved ?? null, notes, states });
      return;
    }
    const counts = await db.all<{ concept_id: number; n: number }>(
      'SELECT qc.concept_id, COUNT(*) AS n FROM question_concepts qc JOIN practice_questions pq ON pq.id = qc.question_id WHERE pq.course_id = ? GROUP BY qc.concept_id',
      [courseId],
    );
    const canEdit = await canManageCourse(user, courseId);
    res.json({
      approved: approved ?? null,
      draft: canEdit ? ((await mapOf(courseId, 'draft')) ?? null) : null,
      notes,
      can_edit: canEdit,
      question_counts: Object.fromEntries(counts.map((row) => [row.concept_id, row.n])),
    });
  }),
);

const draftSchema = z.object({
  revision: z.coerce.number().int().min(0),
  units: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(120),
        // A new concept has a negative number that only has a meaning inside this request.
        concepts: z.array(z.object({ id: z.number().int(), name: z.string().trim().min(2).max(90), resource_id: z.number().int().positive().nullable().default(null) })).max(40),
      }),
    )
    .max(30),
  links: z.array(z.tuple([z.number().int(), z.number().int()])).max(600),
});

courseMapRouter.put(
  '/courses/:id/map/draft',
  staff,
  asyncHandler(async (req, res) => {
    const courseId = intParam(req.params.id);
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'Not your subject');
    const body = parse(draftSchema, req.body);
    const all = body.units.flatMap((unit) => unit.concepts);
    const names = new Set<string>();
    for (const concept of all) {
      const key = concept.name.toLowerCase();
      if (names.has(key)) throw new HttpError(400, `"${concept.name}" is in the map twice`);
      names.add(key);
    }
    if (new Set(all.map((concept) => concept.id)).size !== all.length) throw new HttpError(400, 'A concept is in the map twice');
    const known = new Set(all.map((concept) => concept.id));
    if (body.links.some(([first, then]) => !known.has(first) || !known.has(then) || first === then)) throw new HttpError(400, 'A link points to a concept that is not in the map');
    const loop = findLoop(all, body.links);
    if (loop) throw new HttpError(400, `These build on each other in a circle: ${loop.join(', then ')}. Remove one of the links.`);

    const saved = await transaction(async (tx) => {
      await tx.one('SELECT id FROM courses WHERE id = ? FOR UPDATE', [courseId]);
      const draft = await tx.one<{ id: number; revision: number }>("SELECT id, revision FROM course_maps WHERE course_id = ? AND status = 'draft'", [courseId]);
      if ((draft?.revision ?? 0) !== body.revision) throw new HttpError(409, 'Somebody else saved this map while you were editing. Reload to see their version.');
      const own = await tx.all<{ id: number; name: string }>('SELECT id, name FROM concepts WHERE course_id = ?', [courseId]);
      const notes = new Set((await tx.all<{ id: number }>('SELECT id FROM resources WHERE course_id = ?', [courseId])).map((row) => row.id));
      const numbers = new Map<number, number>();
      for (const concept of all) {
        if (concept.resource_id && !notes.has(concept.resource_id)) throw new HttpError(400, 'A chosen note belongs to another subject');
        if (concept.id > 0) {
          if (!own.some((row) => row.id === concept.id)) throw new HttpError(400, 'A concept belongs to another subject');
          numbers.set(concept.id, concept.id);
          continue;
        }
        // The same name as before is the same concept, so its practice questions stay with it.
        const again = own.find((row) => row.name.toLowerCase() === concept.name.toLowerCase() && !known.has(row.id));
        numbers.set(concept.id, again?.id ?? (await tx.insert('INSERT INTO concepts (course_id, name) VALUES (?, ?)', [courseId, concept.name])));
      }
      const units = body.units.map((unit) => ({ title: unit.title, concepts: unit.concepts.map((concept) => ({ ...concept, id: numbers.get(concept.id)! })) }));
      const links = [...new Map(body.links.map(([first, then]) => [`${first} ${then}`, [numbers.get(first)!, numbers.get(then)!]])).values()];
      const values = [JSON.stringify(units), JSON.stringify(links), req.user!.id];
      if (draft) {
        await tx.exec('UPDATE course_maps SET units = ?::jsonb, links = ?::jsonb, edited_by = ?, edited_at = now(), revision = revision + 1 WHERE id = ?', [...values, draft.id]);
        return draft.revision + 1;
      }
      await tx.exec(
        `INSERT INTO course_maps (units, links, edited_by, course_id, version)
         SELECT ?::jsonb, ?::jsonb, ?, ?, COALESCE(MAX(version), 0) + 1 FROM course_maps WHERE course_id = ?`,
        [...values, courseId, courseId],
      );
      return 1;
    });
    audit(req.user!.id, 'update', 'course_map', courseId, `${body.units.length} units, ${all.length} concepts`);
    res.json({ ok: true, revision: saved, draft: await mapOf(courseId, 'draft') });
  }),
);

/** Headings of the chosen notes as a first draft. Nothing is saved here. */
courseMapRouter.post(
  '/courses/:id/map/from-notes',
  staff,
  asyncHandler(async (req, res) => {
    const courseId = intParam(req.params.id);
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'Not your subject');
    const body = parse(z.object({ resource_ids: z.array(z.coerce.number().int().positive()).min(1).max(20) }), req.body);
    const notes = await db.all<{ id: number; title: string; text_content: string | null }>(
      "SELECT id, title, text_content FROM resources WHERE course_id = ? AND id = ANY(?::int[]) AND audience <> 'faculty' AND kind = 'notes' ORDER BY created_at",
      [courseId, body.resource_ids],
    );
    const seen = new Set<string>();
    const units = notes
      .flatMap((note) => headingsOf(note.title, note.text_content ?? '').map((unit) => ({ title: unit.title, from: note.title, concepts: unit.concepts.map((name) => ({ name, resource_id: note.id })) })))
      .map((unit) => ({ ...unit, concepts: unit.concepts.filter(({ name }) => !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase())) }))
      .filter((unit) => unit.concepts.length);
    res.json({ units });
  }),
);

courseMapRouter.post(
  '/courses/:id/map/approve',
  staff,
  asyncHandler(async (req, res) => {
    const courseId = intParam(req.params.id);
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'Not your subject');
    const { revision } = parse(z.object({ revision: z.coerce.number().int().min(1) }), req.body);
    await transaction(async (tx) => {
      await tx.one('SELECT id FROM courses WHERE id = ? FOR UPDATE', [courseId]);
      const draft = await tx.one<MapRow>("SELECT * FROM course_maps WHERE course_id = ? AND status = 'draft'", [courseId]);
      if (!draft) throw new HttpError(409, 'There is no draft to publish');
      if (draft.revision !== revision) throw new HttpError(409, 'The draft changed since you opened it. Reload and check it again.');
      if (!conceptsOf(draft.units).length) throw new HttpError(400, 'Add at least one concept first');
      await tx.exec("UPDATE course_maps SET status = 'replaced' WHERE course_id = ? AND status = 'approved'", [courseId]);
      await tx.exec("UPDATE course_maps SET status = 'approved', approved_by = ?, approved_at = now() WHERE id = ?", [req.user!.id, draft.id]);
      for (const concept of conceptsOf(draft.units)) await tx.exec('UPDATE concepts SET name = ? WHERE id = ?', [concept.name, concept.id]);
    });
    audit(req.user!.id, 'approve', 'course_map', courseId, '');
    const course = await db.one<{ title: string }>('SELECT title FROM courses WHERE id = ?', [courseId]);
    await notifyUsers(await courseStudentIds(courseId), {
      type: 'course_map',
      title: `The subject map of ${course?.title} is ready`,
      body: 'See what the subject covers, what builds on what, and practise one concept at a time.',
      link: `/subjects/${courseId}?tab=map`,
      courseId,
      dedupeKey: `course-map-${courseId}`,
    });
    res.json({ ok: true });
  }),
);

courseMapRouter.delete(
  '/courses/:id/map/draft',
  staff,
  asyncHandler(async (req, res) => {
    const courseId = intParam(req.params.id);
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'Not your subject');
    if (!(await db.exec("DELETE FROM course_maps WHERE course_id = ? AND status = 'draft'", [courseId]))) throw new HttpError(404, 'There is no draft');
    audit(req.user!.id, 'delete', 'course_map', courseId, 'draft discarded');
    res.json({ ok: true });
  }),
);

// ---- Which practice question belongs to which concept ---------------------------------

courseMapRouter.get(
  '/courses/:id/map/questions',
  staff,
  asyncHandler(async (req, res) => {
    const courseId = intParam(req.params.id);
    if (!(await canManageCourse(req.user!, courseId))) throw new HttpError(403, 'Not your subject');
    const map = (await mapOf(courseId, 'approved')) ?? (await mapOf(courseId, 'draft'));
    const concepts = conceptsOf(map?.units ?? []);
    const rows = await db.all<{ id: number; prompt: string; options: Array<{ text: string }>; concept_ids: number[] }>(
      `SELECT pq.id, pq.prompt, pq.options, COALESCE((SELECT json_agg(qc.concept_id) FROM question_concepts qc WHERE qc.question_id = pq.id), '[]'::json) AS concept_ids
         FROM practice_questions pq WHERE pq.course_id = ? ORDER BY pq.id`,
      [courseId],
    );
    res.json({
      questions: rows.map(({ options, ...row }) => ({
        ...row,
        suggested: row.concept_ids.length ? null : suggestConcept(`${row.prompt} ${options.map((option) => option.text).join(' ')}`, concepts),
      })),
    });
  }),
);

courseMapRouter.put(
  '/practice-questions/:id/concepts',
  staff,
  asyncHandler(async (req, res) => {
    const questionId = intParam(req.params.id);
    const { concept_ids: wanted } = parse(z.object({ concept_ids: z.array(z.coerce.number().int().positive()).max(4) }), req.body);
    const question = await db.one<{ course_id: number }>('SELECT course_id FROM practice_questions WHERE id = ?', [questionId]);
    if (!question) throw new HttpError(404, 'Question not found');
    if (!(await canManageCourse(req.user!, question.course_id))) throw new HttpError(403, 'Not your subject');
    const ids = [...new Set(wanted)];
    const own = await db.all<{ id: number }>('SELECT id FROM concepts WHERE course_id = ? AND id = ANY(?::int[])', [question.course_id, ids]);
    if (own.length !== ids.length) throw new HttpError(400, 'A concept belongs to another subject');
    await transaction(async (tx) => {
      await tx.exec('DELETE FROM question_concepts WHERE question_id = ?', [questionId]);
      for (const conceptId of ids) await tx.exec('INSERT INTO question_concepts (question_id, concept_id, tagged_by) VALUES (?, ?, ?)', [questionId, conceptId, req.user!.id]);
    });
    res.json({ ok: true });
  }),
);
