import { Router } from 'express';
import { db } from '../db.js';
import { asyncHandler, HttpError, intParam } from '../http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { sameTerm } from '../services/access.js';
import { buildPdf, sendPdf, type PdfLine } from '../services/pdf.js';
import { loadSettings } from '../services/settings.js';

export const resultsRouter = Router();
resultsRouter.use(authenticate);

interface SemesterRow {
  id: number;
  number: number;
  academic_year: string;
  is_active: boolean;
}

interface CourseRow {
  course_id: number;
  code: string;
  title: string;
  credits: number;
  section_id: number;
  section_name: string;
  assignment_max: number;
  assignment_marks: number | null;
  assignment_count: number;
  assignment_submitted: number;
}

interface ExamRow {
  exam_id: number;
  course_id: number;
  exam_type: string;
  exam_date: string;
  max_marks: number;
  results_published: boolean;
  marks: number | null;
}

export interface ExamResultRow {
  course_id: number;
  exam_id: number;
  exam_type: string;
  exam_date: string;
  marks: number | null;
  max_marks: number;
}

/**
 * Build one student's result sheet. Only published examination marks are read,
 * so an unpublished row can never leak into a response.
 */
async function buildResultSheet(studentId: number, preferredSemesterId: number | null) {
  const student = await db.one(
    `SELECT u.id, u.full_name, u.institutional_id, u.registration_number, u.email, u.department_id,
            d.name AS department_name, p.name AS programme_name, b.name AS batch_name,
            sem.number AS semester_number, sem.academic_year, sec.name AS section_name
       FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       LEFT JOIN programmes p ON p.id = u.programme_id
       LEFT JOIN batches b ON b.id = u.batch_id
       LEFT JOIN semesters sem ON sem.id = u.semester_id
       LEFT JOIN sections sec ON sec.id = u.section_id
      WHERE u.id = ?`,
    [studentId],
  );

  const semesters = await db.all<SemesterRow>(
    `SELECT DISTINCT sem.id, sem.number, sem.academic_year,
            EXISTS (SELECT 1 FROM enrollments ra WHERE ra.student_id = e.student_id AND ra.semester_id = sem.id AND ra.status = 'active') AS is_active
       FROM enrollments e JOIN semesters sem ON sem.id = e.semester_id
      WHERE e.student_id = ?
      ORDER BY sem.number DESC, sem.academic_year DESC`,
    [studentId],
  );

  const selected = preferredSemesterId
    ? semesters.find((row) => row.id === preferredSemesterId)
    : semesters[0];

  if (preferredSemesterId && !selected) {
    throw new HttpError(403, 'This semester has no records for the student');
  }

  if (!selected) {
    return {
      student,
      semesters: [],
      selected_semester: null,
      courses: [],
      summary: null,
      pending_exams: 0,
      grading_configured: false,
    };
  }

  const courses = await db.all<CourseRow>(
    `SELECT c.id AS course_id, c.code, c.title, c.credits, e.section_id, sec.name AS section_name,
            (SELECT COALESCE(SUM(a.max_marks), 0) FROM submissions sm
               JOIN assignments a ON a.id = sm.assignment_id
              WHERE sm.student_id = ? AND ${sameTerm('a', 'e')}
                AND sm.status = 'reviewed' AND sm.marks IS NOT NULL) AS assignment_max,
            (SELECT COALESCE(SUM(s.marks), 0) FROM submissions s
               JOIN assignments a2 ON a2.id = s.assignment_id
              WHERE s.student_id = ? AND ${sameTerm('a2', 'e')}
                AND s.status = 'reviewed' AND s.marks IS NOT NULL) AS assignment_marks,
            (SELECT COUNT(*) FROM assignments a3
              WHERE ${sameTerm('a3', 'e')} AND (a3.section_id = e.section_id OR EXISTS (
                      SELECT 1 FROM submissions own WHERE own.assignment_id = a3.id AND own.student_id = e.student_id))) AS assignment_count,
            (SELECT COUNT(*) FROM submissions s2
               JOIN assignments a4 ON a4.id = s2.assignment_id
              WHERE s2.student_id = ? AND ${sameTerm('a4', 'e')}) AS assignment_submitted
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN sections sec ON sec.id = e.section_id
      WHERE e.student_id = ? AND e.semester_id = ? AND e.status IN ('active', 'completed')
      ORDER BY c.code`,
    [studentId, studentId, studentId, studentId, selected.id],
  );

  const exams = await db.all<ExamRow>(
    `SELECT e.id AS exam_id, e.course_id, e.exam_type, e.exam_date, e.max_marks, e.results_published,
            er.marks
       FROM exams e
       JOIN enrollments en ON ${sameTerm('e', 'en')}
       LEFT JOIN exam_results er ON er.exam_id = e.id AND er.student_id = en.student_id
      WHERE en.student_id = ? AND en.semester_id = ? AND en.status IN ('active', 'completed')
        AND (e.section_id = en.section_id OR er.id IS NOT NULL)
      ORDER BY e.exam_date`,
    [studentId, selected.id],
  );

  let pendingExams = 0;
  const rows = courses.map((course) => {
    const publishedExams: ExamResultRow[] = [];
    for (const exam of exams.filter((item) => item.course_id === course.course_id)) {
      if (!exam.results_published || exam.marks === null) {
        if (!exam.results_published) pendingExams += 1;
        continue;
      }
      publishedExams.push({
        course_id: exam.course_id,
        exam_id: exam.exam_id,
        exam_type: exam.exam_type,
        exam_date: exam.exam_date,
        marks: Number(exam.marks),
        max_marks: Number(exam.max_marks),
      });
    }

    const assignmentMax = Number(course.assignment_max) || 0;
    const assignmentMarks = Number(course.assignment_marks) || 0;
    const examMax = publishedExams.reduce((sum, exam) => sum + exam.max_marks, 0);
    const examMarks = publishedExams.reduce((sum, exam) => sum + (exam.marks ?? 0), 0);
    const totalMax = assignmentMax + examMax;
    const totalMarks = assignmentMarks + examMarks;

    return {
      course_id: course.course_id,
      code: course.code,
      title: course.title,
      credits: course.credits,
      section_name: course.section_name,
      assignments: {
        marks: round(assignmentMarks),
        max_marks: assignmentMax,
        submitted: Number(course.assignment_submitted) || 0,
        count: Number(course.assignment_count) || 0,
      },
      exams: publishedExams,
      exam_marks: round(examMarks),
      exam_max_marks: examMax,
      total_marks: round(totalMarks),
      total_max_marks: totalMax,
      percentage: totalMax > 0 ? round((totalMarks / totalMax) * 100) : null,
      has_marks: totalMax > 0,
    };
  });

  const totalMax = rows.reduce((sum, row) => sum + row.total_max_marks, 0);
  const totalMarks = rows.reduce((sum, row) => sum + row.total_marks, 0);

  return {
    student,
    semesters,
    selected_semester: selected,
    courses: rows,
    summary: {
      total_marks: round(totalMarks),
      total_max_marks: totalMax,
      percentage: totalMax > 0 ? round((totalMarks / totalMax) * 100) : null,
      status: pendingExams > 0 ? 'partially_published' : totalMax > 0 ? 'published' : 'pending',
    },
    pending_exams: pendingExams,
    // No grading scheme is configured in this database, so no letter grade or
    // pass/fail claim is made. Only recorded marks are shown.
    grading_configured: false,
  };
}

/** The student's own result sheet. The id always comes from the session. */
resultsRouter.get(
  '/me',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const semesterId = Number(req.query.semester_id) || null;
    res.json(await buildResultSheet(req.user!.id, semesterId));
  }),
);

/** A downloadable PDF of the student's own published result sheet. */
resultsRouter.get(
  '/me/pdf',
  requireRole('student'),
  asyncHandler(async (req, res) => {
    const semesterId = Number(req.query.semester_id) || null;
    const sheet = await buildResultSheet(req.user!.id, semesterId);
    const settings = await loadSettings();
    const student = sheet.student as unknown as {
      full_name: string;
      institutional_id: string;
      registration_number: string | null;
      department_name: string | null;
      programme_name: string | null;
      batch_name: string | null;
      semester_number: number | null;
      academic_year: string | null;
      section_name: string | null;
    };
    const semester = sheet.selected_semester as unknown as { number: number; academic_year: string } | null;

    const lines: PdfLine[] = [
      { text: settings.institution_name, bold: true, size: 16, gap: 6 },
      { text: settings.institution_location, size: 10, gap: 6 },
      { text: 'Student Result Sheet', bold: true, size: 13, gap: 12 },
      { text: `Name: ${student.full_name}`, gap: 4 },
      { text: `Roll number: ${student.institutional_id}`, gap: 4 },
    ];
    if (student.registration_number) {
      lines.push({ text: `Registration number: ${student.registration_number}`, gap: 4 });
    }
    lines.push(
      { text: `Department: ${student.department_name ?? '-'}`, gap: 4 },
      { text: `Programme: ${student.programme_name ?? '-'}`, gap: 4 },
      { text: `Section: ${student.section_name ?? '-'}`, gap: 4 },
      {
        text: semester ? `Semester ${semester.number} - ${semester.academic_year}` : 'Semester: not available',
        gap: 4,
      },
      { text: `Status: ${sheet.summary?.status ?? 'pending'}`, gap: 12 },
      { text: 'Course-wise marks', bold: true, size: 12, gap: 8 },
    );

    if (!sheet.courses.length) {
      lines.push({ text: 'No published course marks for this semester.', gap: 8 });
    }
    for (const course of sheet.courses) {
      lines.push({ text: `${course.code} - ${course.title} (Section ${course.section_name})`, bold: true, gap: 4 });
      lines.push({
        text: `  Assignments: ${course.assignments.marks} / ${course.assignments.max_marks}`,
        size: 9.5,
        gap: 3,
      });
      for (const exam of course.exams) {
        lines.push({
          text: `  ${exam.exam_type.replace('_', ' ')} (${exam.exam_date}): ${exam.marks} / ${exam.max_marks}`,
          size: 9.5,
          gap: 3,
        });
      }
      lines.push({
        text: `  Total: ${course.total_marks} / ${course.total_max_marks}${
          course.percentage === null ? '' : ` (${course.percentage}%)`
        }`,
        size: 9.5,
        gap: 8,
      });
    }

    lines.push({ text: 'Summary', bold: true, size: 12, gap: 8 });
    lines.push({
      text: sheet.summary
        ? `Recorded total: ${sheet.summary.total_marks} / ${sheet.summary.total_max_marks}. Percentage: ${
            sheet.summary.percentage === null ? '-' : `${sheet.summary.percentage}%`
          }.`
        : 'No recorded marks.',
      gap: 6,
    });
    if (sheet.pending_exams) {
      lines.push({
        text: `Examinations not yet published, and not included here: ${sheet.pending_exams}.`,
        size: 9,
        gap: 6,
      });
    }
    lines.push({
      text: 'Only published records are printed. No grade or pass/fail is calculated because no grading scheme is configured.',
      size: 8.5,
      gap: 4,
    });

    sendPdf(res, `result-sheet-${student.institutional_id}.pdf`, buildPdf('SmartLearn - Result sheet', lines));
  }),
);

/** An administrator, or the HOD of the student's department, may read a sheet. */
resultsRouter.get(
  '/student/:id',
  requireRole('admin', 'hod'),
  asyncHandler(async (req, res) => {
    const studentId = intParam(req.params.id);
    const target = await db.one<{ role: string; department_id: number | null }>(
      'SELECT role, department_id FROM users WHERE id = ?',
      [studentId],
    );
    if (!target) throw new HttpError(404, 'Student not found');
    if (target.role !== 'student') throw new HttpError(400, 'This account is not a student');
    if (
      req.user!.role === 'hod' &&
      Number(target.department_id ?? -1) !== Number(req.user!.department_id ?? -2)
    ) {
      throw new HttpError(403, 'This student is in another department');
    }
    const semesterId = Number(req.query.semester_id) || null;
    res.json(await buildResultSheet(studentId, semesterId));
  }),
);

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
