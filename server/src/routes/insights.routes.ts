import { Router } from 'express';
import { db } from '../db.js';
import { asyncHandler } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { sameTerm } from '../services/access.js';

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const insightsRouter = Router();
insightsRouter.use(authenticate);

interface AttendanceRow {
  id: number;
  code: string;
  title: string;
  eligible: number;
  attended: number | null;
  absent: number | null;
  late: number | null;
  excused: number | null;
}

/**
 * Personal learning insights for the signed-in student. Every number comes from
 * recorded attendance, submissions and published examination marks. The
 * recommendations are rule based and explainable; no prediction is made.
 */
insightsRouter.get(
  '/insights/me',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const studentId = req.user!.id;

    const overall = await db.one<{ eligible: number; attended: number | null }>(
      `SELECT COUNT(a.id) AS eligible,
              SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) AS attended
         FROM enrollments e
         JOIN class_sessions cs ON ${sameTerm('cs', 'e')} AND cs.status = 'completed'
         JOIN attendance a ON a.session_id = cs.id AND a.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'active'`,
      [studentId],
    );

    const courses = await db.all<AttendanceRow>(
      `SELECT c.id, c.code, c.title,
              COUNT(a.id) AS eligible,
              SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) AS attended,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN a.status = 'excused' THEN 1 ELSE 0 END) AS excused
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         LEFT JOIN class_sessions cs ON ${sameTerm('cs', 'e')} AND cs.status = 'completed'
         LEFT JOIN attendance a ON a.session_id = cs.id AND a.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'active'
        GROUP BY c.id ORDER BY c.code`,
      [studentId],
    );

    const trendStart = new Date();
    trendStart.setMonth(trendStart.getMonth() - 5);
    trendStart.setDate(1);
    const trendFrom = formatDate(trendStart);

    const trend = await db.all<{ month: string; marked: number; attended: number | null }>(
      `SELECT to_char(cs.session_date::date, 'YYYY-MM') AS month,
              COUNT(a.id) AS marked,
              SUM(CASE WHEN a.status IN ('present','late') THEN 1 ELSE 0 END) AS attended
         FROM enrollments e
         JOIN class_sessions cs ON ${sameTerm('cs', 'e')} AND cs.status = 'completed'
         JOIN attendance a ON a.session_id = cs.id AND a.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'active' AND cs.session_date >= ?
        GROUP BY 1 ORDER BY 1`,
      [studentId, trendFrom],
    );

    const assignmentStats = await db.one<{
      total: number;
      submitted: number | null;
      late: number | null;
      reviewed: number | null;
      pending: number | null;
      overdue: number | null;
    }>(
      `SELECT COUNT(a.id) AS total,
              COUNT(s.id) AS submitted,
              SUM(CASE WHEN s.status = 'late' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN s.status = 'reviewed' THEN 1 ELSE 0 END) AS reviewed,
              SUM(CASE WHEN s.id IS NULL AND a.due_at >= now() THEN 1 ELSE 0 END) AS pending,
              SUM(CASE WHEN s.id IS NULL AND a.due_at < now() THEN 1 ELSE 0 END) AS overdue
         FROM assignments a
         JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
         LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'active'`,
      [studentId],
    );

    const assessment = await db.all<{
      course_id: number;
      code: string;
      assignment_marks: number | null;
      assignment_max: number;
      exam_marks: number | null;
      exam_max: number;
    }>(
      `SELECT c.id AS course_id, c.code,
              (SELECT COALESCE(SUM(s.marks), 0) FROM submissions s
                 JOIN assignments a2 ON a2.id = s.assignment_id
                WHERE s.student_id = ? AND ${sameTerm('a2', 'e')}
                  AND s.status = 'reviewed' AND s.marks IS NOT NULL) AS assignment_marks,
              (SELECT COALESCE(SUM(a3.max_marks), 0) FROM submissions s3
                 JOIN assignments a3 ON a3.id = s3.assignment_id
                WHERE s3.student_id = ? AND ${sameTerm('a3', 'e')}
                  AND s3.status = 'reviewed' AND s3.marks IS NOT NULL) AS assignment_max,
              (SELECT COALESCE(SUM(er.marks), 0) FROM exam_results er
                 JOIN exams e2 ON e2.id = er.exam_id
                WHERE er.student_id = ? AND ${sameTerm('e2', 'e')} AND e2.results_published) AS exam_marks,
              (SELECT COALESCE(SUM(e3.max_marks), 0) FROM exams e3
                 JOIN exam_results er2 ON er2.exam_id = e3.id
                WHERE er2.student_id = ? AND er2.marks IS NOT NULL AND ${sameTerm('e3', 'e')} AND e3.results_published) AS exam_max
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
        WHERE e.student_id = ? AND e.status = 'active'
        ORDER BY c.code`,
      [studentId, studentId, studentId, studentId, studentId],
    );

    const submissions = await db.all<{
      kind: string;
      title: string;
      at: string;
      marks: number | null;
      max_marks: number;
      code: string;
    }>(
      `SELECT 'assignment' AS kind, a.title, s.submitted_at AS at, s.marks, a.max_marks, c.code
         FROM submissions s
         JOIN assignments a ON a.id = s.assignment_id
         JOIN courses c ON c.id = a.course_id
        WHERE s.student_id = ?
        ORDER BY s.submitted_at DESC LIMIT 5`,
      [studentId],
    );

    const examActivity = await db.all<{
      kind: string;
      title: string;
      at: string;
      marks: number | null;
      max_marks: number;
      code: string;
    }>(
      `SELECT 'exam' AS kind, e.exam_type AS title, e.exam_date AS at, er.marks, e.max_marks, c.code
         FROM exam_results er
         JOIN exams e ON e.id = er.exam_id
         JOIN courses c ON c.id = e.course_id
        WHERE er.student_id = ? AND e.results_published AND er.marks IS NOT NULL
        ORDER BY e.exam_date DESC LIMIT 5`,
      [studentId],
    );

    const activity = [...submissions, ...examActivity]
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .slice(0, 8);

    const upcomingAssignments = await db.all(
      `SELECT a.id, a.title, a.due_at, c.code
         FROM assignments a
         JOIN enrollments e ON e.course_id = a.course_id AND e.section_id = a.section_id
         JOIN courses c ON c.id = a.course_id
         LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = e.student_id
        WHERE e.student_id = ? AND e.status = 'active' AND s.id IS NULL AND a.due_at >= now()
        ORDER BY a.due_at LIMIT 5`,
      [studentId],
    );

    const upcomingExams = await db.all(
      `SELECT e.id, e.exam_type, e.exam_date, e.start_time, e.room, c.code
         FROM exams e
         JOIN enrollments en ON en.course_id = e.course_id AND en.section_id = e.section_id
         JOIN courses c ON c.id = e.course_id
        WHERE en.student_id = ? AND en.status = 'active' AND e.is_published AND e.exam_date >= ?
        ORDER BY e.exam_date LIMIT 5`,
      [studentId, formatDate(new Date())],
    );

    const eligible = Number(overall?.eligible) || 0;
    const attended = Number(overall?.attended) || 0;
    const overallPercent = eligible ? round((attended / eligible) * 100) : null;

    const courseRows = courses.map((course) => {
      const total = Number(course.eligible) || 0;
      const present = Number(course.attended) || 0;
      return {
        id: course.id,
        code: course.code,
        title: course.title,
        eligible: total,
        attended: present,
        absent: Number(course.absent) || 0,
        late: Number(course.late) || 0,
        excused: Number(course.excused) || 0,
        percent: total ? round((present / total) * 100) : null,
      };
    });

    const assessed = assessment
      .map((row) => {
        const marks = (Number(row.assignment_marks) || 0) + (Number(row.exam_marks) || 0);
        const max = (Number(row.assignment_max) || 0) + (Number(row.exam_max) || 0);
        return {
          course_id: row.course_id,
          code: row.code,
          assignment_marks: round(Number(row.assignment_marks) || 0),
          assignment_max: Number(row.assignment_max) || 0,
          exam_marks: round(Number(row.exam_marks) || 0),
          exam_max: Number(row.exam_max) || 0,
          percent: max > 0 ? round((marks / max) * 100) : null,
        };
      })
      .filter((row) => row.percent !== null);

    const totalAssignments = Number(assignmentStats?.total) || 0;
    const submitted = Number(assignmentStats?.submitted) || 0;

    const recommendations: Array<{ tone: 'amber' | 'blue' | 'green'; title: string; detail: string }> = [];
    if (overallPercent === null) {
      recommendations.push({
        tone: 'blue',
        title: 'No attendance recorded yet',
        detail: 'Insights start after your teacher marks the first class session.',
      });
    } else if (overallPercent < 75) {
      recommendations.push({
        tone: 'amber',
        title: `Attendance is ${overallPercent}%`,
        detail: 'Try to attend the next classes. Your subject records show which classes you missed.',
      });
    }
    for (const course of courseRows.filter((row) => row.percent !== null && row.percent < 75).slice(0, 2)) {
      recommendations.push({
        tone: 'amber',
        title: `${course.code} attendance is ${course.percent}%`,
        detail: `You attended ${course.attended} of ${course.eligible} marked classes in ${course.title}.`,
      });
    }
    if ((Number(assignmentStats?.pending) || 0) > 0) {
      recommendations.push({
        tone: 'blue',
        title: `${plural(Number(assignmentStats?.pending), 'assignment')} still open`,
        detail: 'Open the Assignments page to submit before the deadline.',
      });
    }
    if ((Number(assignmentStats?.late) || 0) > 0) {
      recommendations.push({
        tone: 'amber',
        title: plural(Number(assignmentStats?.late), 'late submission'),
        detail: 'Late work was accepted, but plan to submit earlier to keep marks safe.',
      });
    }
    const weakest = [...assessed].sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100))[0];
    if (weakest && (weakest.percent ?? 100) < 60) {
      recommendations.push({
        tone: 'amber',
        title: `${weakest.code} needs revision`,
        detail: `Your recorded assessment total is ${weakest.percent}%. Review the subject material and ask the AI tutor about the weak topics.`,
      });
    }
    if (!recommendations.length) {
      recommendations.push({
        tone: 'green',
        title: 'Steady progress',
        detail: 'Attendance and recorded marks show no obvious risk area right now.',
      });
    }

    res.json({
      attendance: {
        eligible,
        attended,
        percent: overallPercent,
        courses: courseRows,
        trend: trend.map((row) => ({
          month: row.month,
          marked: Number(row.marked) || 0,
          attended: Number(row.attended) || 0,
          percent: Number(row.marked) ? round(((Number(row.attended) || 0) / Number(row.marked)) * 100) : null,
        })),
      },
      assignments: {
        total: totalAssignments,
        submitted,
        pending: Number(assignmentStats?.pending) || 0,
        overdue: Number(assignmentStats?.overdue) || 0,
        late: Number(assignmentStats?.late) || 0,
        reviewed: Number(assignmentStats?.reviewed) || 0,
        completion_percent: totalAssignments ? round((submitted / totalAssignments) * 100) : null,
      },
      assessment: assessed,
      activity,
      upcoming: { assignments: upcomingAssignments, exams: upcomingExams },
      recommendations,
      generated_at: new Date().toISOString(),
    });
  }),
);

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
