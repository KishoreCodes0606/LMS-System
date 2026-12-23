import { Router } from 'express';
import { db } from '../db.js';
import { asyncHandler, HttpError } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';

export const studentRouter = Router();
studentRouter.use(authenticate);

export interface CalendarEvent {
  id: string;
  date: string;
  end_date?: string;
  start_time: string | null;
  end_time: string | null;
  type: 'class' | 'exam' | 'quiz' | 'assignment' | 'announcement';
  title: string;
  subtitle: string;
  link: string;
}

function isoDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

/**
 * One read-only calendar for a student. Every event is derived from an existing
 * record: timetable, published examinations, published quizzes, assignments and
 * announcements. No second copy of the schedule is stored.
 */
studentRouter.get(
  '/student/calendar',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const studentId = req.user!.id;
    const fromRaw = typeof req.query.from === 'string' ? req.query.from : '';
    const toRaw = typeof req.query.to === 'string' ? req.query.to : '';
    const from = /^\d{4}-\d{2}-\d{2}$/.test(fromRaw) ? fromRaw : isoDate(new Date());
    const to = /^\d{4}-\d{2}-\d{2}$/.test(toRaw) ? toRaw : isoDate(addDays(new Date(), 30));

    if (to < from) throw new HttpError(400, 'The end date is before the start date');
    const dayCount = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000);
    if (dayCount > 92) throw new HttpError(400, 'Choose a range of 92 days or less');

    const cancelled = new Set(
      (
        await db.all<{ slot: string }>(
          "SELECT timetable_id || ' ' || session_date AS slot FROM class_sessions WHERE status = 'cancelled' AND timetable_id IS NOT NULL AND session_date BETWEEN ? AND ?",
          [from, to],
        )
      ).map((row) => row.slot),
    );
    const timetable = await db.all<{
      id: number;
      course_id: number;
      day_of_week: number;
      start_time: string;
      end_time: string;
      room: string;
      code: string;
      title: string;
      section_name: string;
      teacher_name: string;
    }>(
      `SELECT t.id, t.course_id, t.day_of_week, t.start_time, t.end_time, t.room,
              c.code, c.title, s.name AS section_name, u.full_name AS teacher_name
         FROM timetable t
         JOIN enrollments e ON e.course_id = t.course_id AND e.section_id = t.section_id
                            AND e.student_id = ? AND e.status = 'active'
         JOIN courses c ON c.id = t.course_id
         JOIN sections s ON s.id = t.section_id
         JOIN users u ON u.id = t.teacher_id
        ORDER BY t.start_time`,
      [studentId],
    );

    const exams = await db.all<{
      id: number;
      exam_date: string;
      start_time: string;
      duration_minutes: number;
      room: string | null;
      exam_type: string;
      code: string;
      title: string;
    }>(
      `SELECT e.id, e.exam_date, e.start_time, e.duration_minutes, e.room, e.exam_type, c.code, c.title
         FROM exams e
         JOIN courses c ON c.id = e.course_id
         JOIN enrollments en ON en.course_id = e.course_id AND en.section_id = e.section_id
                            AND en.student_id = ? AND en.status = 'active'
        WHERE e.is_published = TRUE AND e.exam_date BETWEEN ? AND ?
        ORDER BY e.exam_date, e.start_time`,
      [studentId, from, to],
    );

    const quizzes = await db.all<{
      id: number;
      title: string;
      start_at: string;
      end_at: string;
      duration_minutes: number;
      course_code: string;
    }>(
      `SELECT q.id, q.title, q.start_at, q.end_at, q.duration_minutes, c.code AS course_code
         FROM quizzes q
         JOIN courses c ON c.id = q.course_id
         JOIN enrollments e ON e.course_id = q.course_id AND e.section_id = q.section_id
                            AND e.student_id = ? AND e.status = 'active'
        WHERE q.is_published = TRUE AND q.end_at::date >= ?::date AND q.start_at::date <= ?::date`,
      [studentId, from, to],
    );

    const assignments = await db.all<{
      id: number;
      title: string;
      due_at: string;
      course_code: string;
      max_marks: number;
    }>(
      `SELECT a.id, a.title, a.due_at, c.code AS course_code, a.max_marks
         FROM assignments a
         JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
                            AND e.student_id = ? AND e.status = 'active'
         JOIN courses c ON c.id = a.course_id
        WHERE a.due_at BETWEEN ?::date AND (?::date + interval '1 day')
        ORDER BY a.due_at`,
      [studentId, from, to],
    );

    const announcements = await db.all<{ id: number; title: string; published_at: string; audience: string }>(
      `SELECT an.id, an.title, an.published_at, an.audience
         FROM announcements an
        WHERE an.published_at::date BETWEEN ?::date AND ?::date
          AND (
            (an.audience IN ('all', 'students') AND an.course_id IS NULL)
            OR (an.audience = 'department' AND an.department_id = ?)
            OR (an.audience <> 'faculty' AND an.course_id IN (SELECT course_id FROM enrollments WHERE student_id = ? AND status = 'active'))
          )
        ORDER BY an.published_at DESC`,
      [from, to, req.user!.department_id, studentId],
    );

    const events: CalendarEvent[] = [];

    // Expand the weekly timetable inside the requested range. Sunday (0) has no rows.
    for (let cursor = new Date(`${from}T00:00:00`); isoDate(cursor) <= to; cursor = addDays(cursor, 1)) {
      const day = cursor.getDay();
      if (day === 0) continue;
      const date = isoDate(cursor);
      for (const slot of timetable.filter((row) => Number(row.day_of_week) === day && !cancelled.has(`${row.id} ${date}`))) {
        events.push({
          id: `class-${slot.course_id}-${date}-${slot.start_time}`,
          date,
          start_time: slot.start_time,
          end_time: slot.end_time,
          type: 'class',
          title: `${slot.code} · ${slot.title}`,
          subtitle: `${slot.teacher_name} · ${slot.room} · Section ${slot.section_name}`,
          link: '/timetable',
        });
      }
    }

    for (const exam of exams) {
      const startMinutes = Number(exam.start_time.slice(0, 2)) * 60 + Number(exam.start_time.slice(3, 5));
      const endMinutes = startMinutes + Number(exam.duration_minutes || 0);
      const endHour = Math.floor(endMinutes / 60) % 24;
      const endMinute = endMinutes % 60;
      events.push({
        id: `exam-${exam.id}`,
        date: exam.exam_date,
        start_time: exam.start_time.slice(0, 5),
        end_time: `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`,
        type: 'exam',
        title: `${exam.code} ${exam.exam_type.replace('_', ' ')}`,
        subtitle: `${exam.title}${exam.room ? ` · ${exam.room}` : ''}`,
        link: '/exams',
      });
    }

    for (const quiz of quizzes) {
      const closes = new Date(quiz.end_at);
      events.push({
        id: `quiz-${quiz.id}`,
        date: isoDate(closes),
        start_time: null,
        end_time: null,
        type: 'quiz',
        title: `Quiz closes: ${quiz.title}`,
        subtitle: `${quiz.course_code} · ${quiz.duration_minutes} minutes`,
        link: '/quiz',
      });
    }

    for (const assignment of assignments) {
      const due = new Date(assignment.due_at);
      events.push({
        id: `assignment-${assignment.id}`,
        date: isoDate(due),
        start_time: null,
        end_time: null,
        type: 'assignment',
        title: `Due: ${assignment.title}`,
        subtitle: `${assignment.course_code} · ${assignment.max_marks} marks`,
        link: `/assignments/${assignment.id}`,
      });
    }

    for (const notice of announcements) {
      const published = new Date(notice.published_at);
      events.push({
        id: `announcement-${notice.id}`,
        date: isoDate(published),
        start_time: null,
        end_time: null,
        type: 'announcement',
        title: notice.title,
        subtitle: notice.audience === 'all' ? 'Institution notice' : 'Department notice',
        link: '/announcements',
      });
    }

    events.sort((a, b) => (a.date === b.date ? (a.start_time ?? '').localeCompare(b.start_time ?? '') : a.date.localeCompare(b.date)));
    res.json({ from, to, events });
  }),
);
