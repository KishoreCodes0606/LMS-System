import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

const baseUrl = process.env.DATABASE_URL ?? 'postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn';
const adminUrl = new URL(baseUrl);
adminUrl.pathname = '/postgres';
const testDatabase = `smartlearn_test_${Date.now()}`;
const testUrl = new URL(baseUrl);
testUrl.pathname = `/${testDatabase}`;
process.env.DATABASE_URL = testUrl.toString();
process.env.JWT_SECRET = 'test-secret';
// Keep the tests away from the running AI service: this index is shared state and
// a test upload must not replace the demo documents.
process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
// Uploads go to a temporary folder so a test photo never becomes an orphan file in
// the real upload directory.
process.env.UPLOAD_DIR = path.join(os.tmpdir(), `smartlearn-test-uploads-${Date.now()}`);

let app: import('express').Express;
let db: typeof import('../db.js').db;
let closePool: typeof import('../db.js').closePool;
let hashPassword: typeof import('../auth.js').hashPassword;
let teacherToken = '';
let studentToken = '';
let adminToken = '';
let otherStudentId = 0;
let sessionId = 0;
let courseId = 0;
let sectionId = 0;

interface Fixtures {
  teacherId: number;
  studentId: number;
}

let fixtures: Fixtures;

before(async () => {
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${testDatabase}`);
  await admin.end();

  const dbModule = await import('../db.js');
  db = dbModule.db;
  closePool = dbModule.closePool;
  await dbModule.resetDatabase();
  const authModule = await import('../auth.js');
  hashPassword = authModule.hashPassword;
  const appModule = await import('../app.js');
  app = await appModule.createApp();

  const insert = (sql: string, ...params: Array<string | number | boolean | null>) =>
    db.insert(sql, params);

  const deptId = await insert('INSERT INTO departments (code, name) VALUES (?, ?)', 'CSE', 'Computer Science');
  const programmeId = await insert(
    'INSERT INTO programmes (code, name, department_id) VALUES (?, ?, ?)',
    'BTCS',
    'B.Tech CSE',
    deptId,
  );
  const batchId = await insert(
    'INSERT INTO batches (name, programme_id, start_year, end_year) VALUES (?, ?, ?, ?)',
    '2023-2027',
    programmeId,
    2023,
    2027,
  );
  const semesterId = await insert(
    'INSERT INTO semesters (number, academic_year, is_active) VALUES (7, ?, TRUE)',
    '2026-27',
  );
  sectionId = await insert(
    'INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)',
    'A',
    programmeId,
    batchId,
    semesterId,
  );
  const password = hashPassword('Passw0rd!');

  const teacherId = await insert(
    `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id)
     VALUES ('Teacher One', 'teacher@test.edu', 'T1', ?, 'teacher', ?)`,
    password,
    deptId,
  );
  const studentId = await insert(
    `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id, section_id, semester_id)
     VALUES ('Student One', 'student@test.edu', 'S1', ?, 'student', ?, ?, ?)`,
    password,
    deptId,
    sectionId,
    semesterId,
  );
  otherStudentId = await insert(
    `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id, section_id, semester_id)
     VALUES ('Student Two', 'student2@test.edu', 'S2', ?, 'student', ?, ?, ?)`,
    password,
    deptId,
    sectionId,
    semesterId,
  );
  await insert(
    `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id)
     VALUES ('Admin', 'admin@test.edu', 'A1', ?, 'admin', ?)`,
    password,
    deptId,
  );

  courseId = await insert(
    'INSERT INTO courses (code, title, department_id, semester_number) VALUES (?, ?, ?, ?)',
    'CS701',
    'Artificial Intelligence',
    deptId,
    7,
  );
  await insert(
    'INSERT INTO faculty_courses (teacher_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)',
    teacherId,
    courseId,
    sectionId,
    semesterId,
  );
  await insert(
    'INSERT INTO enrollments (student_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)',
    studentId,
    courseId,
    sectionId,
    semesterId,
  );
  sessionId = await insert(
    `INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, status)
     VALUES (?, ?, ?, '2026-11-20', '10:00', 'scheduled')`,
    courseId,
    sectionId,
    teacherId,
  );
  await insert(
    `INSERT INTO assignments (course_id, section_id, teacher_id, title, due_at, max_marks)
     VALUES (?, ?, ?, 'Test task', '2026-12-30T10:00:00.000Z', 20)`,
    courseId,
    sectionId,
    teacherId,
  );

  fixtures = { teacherId, studentId };

  const request = (await import('supertest')).default;
  const teacherLogin = await request(app).post('/api/auth/login').send({ email: 'teacher@test.edu', password: 'Passw0rd!' });
  teacherToken = teacherLogin.body.token;
  const studentLogin = await request(app).post('/api/auth/login').send({ email: 'student@test.edu', password: 'Passw0rd!' });
  studentToken = studentLogin.body.token;
  const adminLogin = await request(app).post('/api/auth/login').send({ email: 'admin@test.edu', password: 'Passw0rd!' });
  adminToken = adminLogin.body.token;
});

after(async () => {
  await closePool();
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${testDatabase} WITH (FORCE)`);
  await admin.end();
});

describe('authentication', () => {
  it('rejects a wrong password', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).post('/api/auth/login').send({ email: 'student@test.edu', password: 'wrong' });
    assert.equal(res.status, 401);
  });

  it('rejects protected endpoints without a token', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/courses');
    assert.equal(res.status, 401);
  });

  it('returns the session user', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/auth/me').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, 'student');
  });
});

describe('role-based access control', () => {
  it('blocks a student from the user directory', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/users').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 403);
  });

  it('blocks a student from the class roster', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .get(`/api/courses/${courseId}/roster`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 403);
  });

  it('shows the enrolment list to the course teacher but not to a student', async () => {
    const request = (await import('supertest')).default;
    const list = (token: string) =>
      request(app).get(`/api/enrollments?course_id=${courseId}`).set('authorization', `Bearer ${token}`);
    assert.equal((await list(studentToken)).status, 403);
    const staff = await list(teacherToken);
    assert.equal(staff.status, 200);
    assert.equal(staff.body.enrollments.length, 1);
  });

  it('lets the assigned teacher see the roster', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .get(`/api/courses/${courseId}/roster`)
      .set('authorization', `Bearer ${teacherToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.students.length, 1);
  });
});

describe('attendance rules', () => {
  it('saves attendance for enrolled students', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .put(`/api/sessions/${sessionId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ records: [{ student_id: fixtures.studentId, status: 'present' }] });
    assert.equal(res.status, 200);
    const row = await db.one<{ status: string }>('SELECT status FROM attendance WHERE session_id = ?', [sessionId]);
    assert.equal(row?.status, 'present');
    const session = await db.one<{ status: string }>('SELECT status FROM class_sessions WHERE id = ?', [sessionId]);
    assert.equal(session?.status, 'completed');
  });

  it('blocks attendance for a student who is not enrolled', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .put(`/api/sessions/${sessionId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ records: [{ student_id: otherStudentId, status: 'present' }] });
    assert.equal(res.status, 400);
  });

  it('blocks students from saving attendance', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .put(`/api/sessions/${sessionId}`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({ records: [{ student_id: fixtures.studentId, status: 'absent' }] });
    assert.equal(res.status, 403);
  });

  it('shows the student their own attendance percentage', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/attendance/me').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.courses[0].percent, 100);
  });
});

describe('resource visibility', () => {
  it('hides faculty-only material from students', async () => {
    const request = (await import('supertest')).default;
    const created = await request(app)
      .post('/api/resources')
      .set('authorization', `Bearer ${teacherToken}`)
      .field('course_id', String(courseId))
      .field('title', 'Internal marking guide')
      .field('audience', 'faculty')
      .field('text_content', 'This marking guide is for teachers only. '.repeat(8));
    assert.equal(created.status, 201);

    const list = await request(app)
      .get(`/api/resources?course_id=${courseId}`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(list.status, 200);
    assert.equal(
      list.body.resources.some((row: { id: number }) => row.id === created.body.id),
      false,
    );

    const detail = await request(app)
      .get(`/api/resources/${created.body.id}`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(detail.status, 403);
  });

  it('blocks a student from a course they are not enrolled in', async () => {
    const request = (await import('supertest')).default;
    const department = await db.one<{ department_id: number }>(
      "SELECT department_id FROM users WHERE role = 'teacher'",
    );
    const otherCourse = await db.insert(
      'INSERT INTO courses (code, title, department_id, semester_number) VALUES (?, ?, ?, 7)',
      ['CS799', 'Other course', department?.department_id ?? 1],
    );
    const res = await request(app)
      .get(`/api/resources?course_id=${otherCourse}`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 403);
  });
});

describe('attendance duplicates', () => {
  it('keeps one record when the same student is marked twice', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .put(`/api/sessions/${sessionId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ records: [{ student_id: fixtures.studentId, status: 'late' }] });
    assert.equal(res.status, 200);
    const row = await db.one<{ n: number; status: string }>(
      'SELECT COUNT(*) AS n, MAX(status) AS status FROM attendance WHERE session_id = ? AND student_id = ?',
      [sessionId, fixtures.studentId],
    );
    assert.equal(row?.n, 1);
    assert.equal(row?.status, 'late');
  });
});

describe('resource indexing', () => {
  it('does not store a file with no readable text', async () => {
    const request = (await import('supertest')).default;
    const before = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM resources');
    const res = await request(app)
      .post('/api/resources')
      .set('authorization', `Bearer ${teacherToken}`)
      .field('course_id', String(courseId))
      .field('title', 'Blank file')
      .attach('file', Buffer.from('   \n\t  '), 'blank.txt');
    assert.equal(res.status, 400);
    const total = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM resources');
    assert.equal(total?.n, before?.n);
  });
});

describe('assignment submission rules', () => {
  it('rejects an unsupported file type', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .post('/api/assignments/1/submit')
      .set('authorization', `Bearer ${studentToken}`)
      .attach('file', Buffer.from('binary'), 'answer.exe');
    assert.equal(res.status, 400);
  });

  it('marks a submission after the deadline as late', async () => {
    const request = (await import('supertest')).default;
    const created = await request(app)
      .post('/api/assignments')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        title: 'Past deadline task',
        due_at: '2020-01-01T00:00:00.000Z',
        max_marks: 10,
      });
    assert.equal(created.status, 201);
    const submit = await request(app)
      .post(`/api/assignments/${created.body.id}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .field('note', 'Submitted after the deadline');
    assert.equal(submit.status, 201);
    assert.equal(submit.body.status, 'late');
  });
});

describe('notifications', () => {
  it('notifies enrolled students when an assignment is published', async () => {
    const request = (await import('supertest')).default;
    const created = await request(app)
      .post('/api/assignments')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        title: 'Notify task',
        due_at: '2026-12-30T10:00:00.000Z',
        max_marks: 10,
      });
    assert.equal(created.status, 201);

    const res = await request(app).get('/api/notifications').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.ok(res.body.notifications.some((row: { title: string }) => row.title.includes('Notify task')));
    assert.ok(res.body.unread >= 1);
  });

  it('does not notify a student outside the class', async () => {
    const row = await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?', [
      otherStudentId,
    ]);
    assert.equal(row?.n, 0);
  });

  it('marks one notification as read and lowers the unread count', async () => {
    const request = (await import('supertest')).default;
    const before = await request(app).get('/api/notifications/summary').set('authorization', `Bearer ${studentToken}`);
    const list = await request(app).get('/api/notifications').set('authorization', `Bearer ${studentToken}`);
    const target = list.body.notifications.find((row: { read_at: string | null }) => !row.read_at);

    const res = await request(app)
      .post(`/api/notifications/${target.id}/read`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);

    const after = await request(app).get('/api/notifications/summary').set('authorization', `Bearer ${studentToken}`);
    assert.equal(after.body.unread, before.body.unread - 1);
  });

  it('does not let a user read another user\'s notification', async () => {
    const request = (await import('supertest')).default;
    const list = await request(app).get('/api/notifications').set('authorization', `Bearer ${studentToken}`);
    const mine = list.body.notifications[0];
    const res = await request(app)
      .post(`/api/notifications/${mine.id}/read`)
      .set('authorization', `Bearer ${teacherToken}`);
    assert.equal(res.status, 404);
  });
});

describe('exam marks and result sheet', () => {
  let examId = 0;

  it('lets the course teacher publish an examination with a maximum mark', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .post('/api/exams')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        exam_type: 'midterm',
        exam_date: '2026-11-01',
        start_time: '10:00',
        duration_minutes: 120,
        max_marks: 40,
        room: 'Hall 1',
      });
    assert.equal(res.status, 201);
    examId = res.body.id;
  });

  it('hides exam marks from the student until they are published', async () => {
    const request = (await import('supertest')).default;
    const save = await request(app)
      .put(`/api/exams/${examId}/results`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ records: [{ student_id: fixtures.studentId, marks: 32 }] });
    assert.equal(save.status, 200);

    const res = await request(app).get('/api/results/me').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.courses.length, 1);
    assert.equal(res.body.courses[0].exams.length, 0);
    assert.ok(res.body.pending_exams >= 1);
  });

  it('shows published examination marks and a percentage', async () => {
    const request = (await import('supertest')).default;
    const publish = await request(app)
      .put(`/api/exams/${examId}/results`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ records: [{ student_id: fixtures.studentId, marks: 32 }], publish: true });
    assert.equal(publish.status, 200);

    const res = await request(app).get('/api/results/me').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    const course = res.body.courses[0];
    assert.equal(course.exams.length, 1);
    assert.equal(course.exams[0].marks, 32);
    assert.equal(course.exams[0].max_marks, 40);
    assert.ok(course.percentage > 0);
    assert.equal(res.body.grading_configured, false);
  });

  it('rejects marks above the maximum', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .put(`/api/exams/${examId}/results`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ records: [{ student_id: fixtures.studentId, marks: 45 }] });
    assert.equal(res.status, 400);
  });

  it('blocks a student from reading or writing examination marks', async () => {
    const request = (await import('supertest')).default;
    const read = await request(app)
      .get(`/api/exams/${examId}/results`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(read.status, 403);
    const write = await request(app)
      .put(`/api/exams/${examId}/results`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({ records: [{ student_id: fixtures.studentId, marks: 40 }] });
    assert.equal(write.status, 403);
  });

  it('refuses a result sheet for a semester the student is not in', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .get('/api/results/me?semester_id=9999')
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 403);
  });
});

describe('learning insights', () => {
  it('returns the student own attendance and assignment totals', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/insights/me').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.attendance.eligible, 1);
    assert.equal(res.body.attendance.percent, 100);
    assert.equal(res.body.attendance.courses.length, 1);
    assert.ok(res.body.assignments.total >= 1);
    assert.ok(Array.isArray(res.body.recommendations));
    assert.ok(res.body.recommendations.length >= 1);
  });

  it('blocks staff from the student insight endpoint', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/insights/me').set('authorization', `Bearer ${teacherToken}`);
    assert.equal(res.status, 403);
  });
});

describe('student profile editing', () => {
  it('updates only the contact fields of the signed-in user', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .patch('/api/users/me')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ phone: '+91 98765 43210', address: '12 Park Street', role: 'admin', section_id: null });
    assert.equal(res.status, 200);

    const row = await db.one<{ phone: string; address: string; role: string; section_id: number }>(
      'SELECT phone, address, role, section_id FROM users WHERE id = ?',
      [fixtures.studentId],
    );
    assert.equal(row?.phone, '+91 98765 43210');
    assert.equal(row?.address, '12 Park Street');
    assert.equal(row?.role, 'student');
    assert.equal(row?.section_id, sectionId);
  });

  it('rejects an invalid phone number', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .patch('/api/users/me')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ phone: 'call me' });
    assert.equal(res.status, 400);
  });
});

describe("today's classes", () => {
  it('returns the class slot published for today', async (t) => {
    const dayOfWeek = new Date().getDay();
    if (dayOfWeek === 0) {
      t.skip('Sunday has no timetable rows');
      return;
    }
    const request = (await import('supertest')).default;
    const slot = await request(app)
      .post('/api/timetable')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        section_id: sectionId,
        course_id: courseId,
        teacher_id: fixtures.teacherId,
        semester_id: 1,
        day_of_week: dayOfWeek,
        start_time: '09:00',
        end_time: '10:00',
        room: 'CSE-201',
      });
    assert.equal(slot.status, 201);

    const res = await request(app).get('/api/dashboard').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    const found = res.body.today_classes.find((row: { code: string }) => row.code === 'CS701');
    assert.ok(found, 'today class is listed');
    assert.equal(found.room, 'CSE-201');
    assert.ok(found.teacher_name);

    const other = await request(app).get('/api/dashboard').set('authorization', `Bearer ${teacherToken}`);
    assert.equal(other.body.role, 'teacher');
  });
});

describe('assignment review', () => {
  it('rejects marks above the maximum', async () => {
    const request = (await import('supertest')).default;
    const submit = await request(app)
      .post('/api/assignments/1/submit')
      .set('authorization', `Bearer ${studentToken}`)
      .field('note', 'My answer');
    assert.equal(submit.status, 201);
    const res = await request(app)
      .post(`/api/assignments/submissions/${submit.body.id}/grade`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ marks: 30, feedback: 'Too high' });
    assert.equal(res.status, 400);
  });

  it('accepts a valid grade and marks the submission reviewed', async () => {
    const request = (await import('supertest')).default;
    const row = await db.one<{ id: number }>(
      'SELECT s.id FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE a.max_marks = 20 LIMIT 1',
    );
    const res = await request(app)
      .post(`/api/assignments/submissions/${row?.id}/grade`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ marks: 16, feedback: 'Good work' });
    assert.equal(res.status, 200);
    const graded = await db.one<{ status: string; marks: number }>(
      'SELECT status, marks FROM submissions WHERE id = ?',
      [row?.id],
    );
    assert.equal(graded?.status, 'reviewed');
    assert.equal(graded?.marks, 16);
  });
});

describe('admin controls', () => {
  it('lets any signed-in user read settings and only an admin change them', async () => {
    const request = (await import('supertest')).default;
    const read = await request(app).get('/api/settings').set('authorization', `Bearer ${studentToken}`);
    assert.equal(read.status, 200);
    assert.equal(typeof read.body.settings.institution_short, 'string');

    const denied = await request(app)
      .put('/api/settings')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ institution_short: 'Hacked' });
    assert.equal(denied.status, 403);

    const saved = await request(app)
      .put('/api/settings')
      .set('authorization', `Bearer ${adminToken}`)
      .send({ institution_short: 'BCET Test', default_exam_max_marks: 80 });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.settings.institution_short, 'BCET Test');
    assert.equal(saved.body.settings.default_exam_max_marks, 80);
  });

  it('hides an unpublished routine from students until it is published', async () => {
    const request = (await import('supertest')).default;
    const created = await request(app)
      .post('/api/exams')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        exam_type: 'internal',
        exam_date: '2027-03-15',
        start_time: '10:00',
        duration_minutes: 90,
        max_marks: 50,
        room: 'Hall A',
        instructions: 'Bring your ID card',
        is_published: false,
      });
    assert.equal(created.status, 201);

    const studentView = await request(app).get('/api/exams').set('authorization', `Bearer ${studentToken}`);
    assert.equal(studentView.status, 200);
    assert.equal(studentView.body.exams.filter((row: { id: number }) => row.id === created.body.id).length, 0);

    const published = await request(app)
      .put(`/api/exams/${created.body.id}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ is_published: true });
    assert.equal(published.status, 200);

    const afterPublish = await request(app).get('/api/exams').set('authorization', `Bearer ${studentToken}`);
    const visible = afterPublish.body.exams.find((row: { id: number }) => row.id === created.body.id);
    assert.ok(visible, 'published exam is visible to the student');
    assert.equal(visible.instructions, 'Bring your ID card');
  });

  it('rejects an examination that clashes with the same section and time', async () => {
    const request = (await import('supertest')).default;
    const first = await request(app)
      .post('/api/exams')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        exam_type: 'midterm',
        exam_date: '2027-04-10',
        start_time: '09:00',
        duration_minutes: 120,
        max_marks: 50,
        room: 'Hall B',
      });
    assert.equal(first.status, 201);

    const clash = await request(app)
      .post('/api/exams')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        exam_type: 'end_semester',
        exam_date: '2027-04-10',
        start_time: '10:00',
        duration_minutes: 120,
        max_marks: 100,
        room: 'Hall C',
      });
    assert.equal(clash.status, 409);
  });

  it('rejects a timetable slot that double-books a section', async () => {
    const request = (await import('supertest')).default;
    const semester = await db.one<{ id: number }>('SELECT id FROM semesters LIMIT 1');
    const payload = {
      section_id: sectionId,
      course_id: courseId,
      teacher_id: fixtures.teacherId,
      semester_id: semester?.id,
      day_of_week: 5,
      start_time: '11:00',
      end_time: '12:00',
      room: 'Room 101',
    };
    const created = await request(app)
      .post('/api/timetable')
      .set('authorization', `Bearer ${teacherToken}`)
      .send(payload);
    assert.equal(created.status, 201);

    const clash = await request(app)
      .post('/api/timetable')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ ...payload, start_time: '11:30', end_time: '12:30', room: 'Room 102' });
    assert.equal(clash.status, 409);
  });

  it('refuses to delete an academic record that is in use', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).delete(`/api/sections/${sectionId}`).set('authorization', `Bearer ${adminToken}`);
    assert.equal(res.status, 409);
  });

  it('lets an admin read a student result sheet but not a teacher', async () => {
    const request = (await import('supertest')).default;
    const adminView = await request(app)
      .get(`/api/results/student/${fixtures.studentId}`)
      .set('authorization', `Bearer ${adminToken}`);
    assert.equal(adminView.status, 200);
    assert.equal(adminView.body.student.full_name, 'Student One');

    const teacherView = await request(app)
      .get(`/api/results/student/${fixtures.studentId}`)
      .set('authorization', `Bearer ${teacherToken}`);
    assert.equal(teacherView.status, 403);
  });

  it('lets the author edit an announcement', async () => {
    const request = (await import('supertest')).default;
    const created = await request(app)
      .post('/api/announcements')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ title: 'Old title', body: 'Old body text', audience: 'students' });
    assert.equal(created.status, 201);

    const edited = await request(app)
      .put(`/api/announcements/${created.body.id}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ title: 'New title', body: 'New body text' });
    assert.equal(edited.status, 200);

    const list = await request(app).get('/api/announcements').set('authorization', `Bearer ${studentToken}`);
    const row = list.body.announcements.find((item: { id: number }) => item.id === created.body.id);
    assert.equal(row.title, 'New title');
  });
});

describe('quizzes', () => {
  let quizId = 0;
  let attemptId = 0;

  it('creates a quiz and rejects a publish with no questions', async () => {
    const request = (await import('supertest')).default;
    const created = await request(app)
      .post('/api/quizzes')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        title: 'Unit 1 quiz',
        description: 'Quick check',
        start_at: new Date(Date.now() - 3_600_000).toISOString(),
        end_at: new Date(Date.now() + 3_600_000).toISOString(),
        duration_minutes: 20,
        max_attempts: 1,
      });
    assert.equal(created.status, 201);
    quizId = created.body.id;

    const publish = await request(app)
      .put(`/api/quizzes/${quizId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ is_published: true });
    assert.equal(publish.status, 400);
  });

  it('adds a question and publishes the quiz', async () => {
    const request = (await import('supertest')).default;
    const question = await request(app)
      .post(`/api/quizzes/${quizId}/questions`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        type: 'mcq',
        prompt: 'What is 2 + 2?',
        options: [
          { key: 'a', text: '4' },
          { key: 'b', text: '5' },
        ],
        correct_answers: ['a'],
        marks: 2,
        negative_marks: 0.5,
      });
    assert.equal(question.status, 201);

    const publish = await request(app)
      .put(`/api/quizzes/${quizId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ is_published: true });
    assert.equal(publish.status, 200);

    const list = await request(app).get('/api/quizzes').set('authorization', `Bearer ${studentToken}`);
    assert.equal(list.status, 200);
    assert.ok(list.body.quizzes.some((quiz: { id: number }) => quiz.id === quizId));
  });

  it('never sends correct answers to a student before release', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get(`/api/quizzes/${quizId}`).set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.questions[0].correct_answers, undefined);
  });

  it('starts, saves and submits an attempt and grades it on the server', async () => {
    const request = (await import('supertest')).default;
    const started = await request(app)
      .post(`/api/quizzes/${quizId}/attempts`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({});
    assert.equal(started.status, 201);
    attemptId = started.body.attempt.id;
    assert.equal(started.body.attempt.status, 'in_progress');

    const quiz = await request(app).get(`/api/quizzes/${quizId}`).set('authorization', `Bearer ${studentToken}`);
    const questionId = quiz.body.questions[0].id;

    const saved = await request(app)
      .put(`/api/quiz-attempts/${attemptId}`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({ answers: [{ question_id: questionId, answer: ['a'] }] });
    assert.equal(saved.status, 200);

    const submitted = await request(app)
      .post(`/api/quiz-attempts/${attemptId}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({});
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.attempt.score, 2);
    assert.equal(submitted.body.attempt.status, 'evaluated');

    const again = await request(app)
      .post(`/api/quiz-attempts/${attemptId}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({});
    assert.equal(again.status, 200);
    assert.equal(again.body.duplicate, true);
  });

  it('enforces the attempt limit', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .post(`/api/quizzes/${quizId}/attempts`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({});
    assert.equal(res.status, 409);
  });

  it('does not let another student touch the attempt', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .put(`/api/quiz-attempts/${attemptId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ answers: [] });
    assert.equal(res.status, 403);
  });

  it('hides the score until the teacher releases results', async () => {
    const request = (await import('supertest')).default;
    const before = await request(app).get(`/api/quizzes/${quizId}`).set('authorization', `Bearer ${studentToken}`);
    assert.equal(before.body.attempt.score, null);

    const seen = await request(app)
      .get(`/api/quizzes/${quizId}/attempts`)
      .set('authorization', `Bearer ${teacherToken}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.stats.participants, 1);

    const released = await request(app)
      .put(`/api/quizzes/${quizId}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ results_released: true });
    assert.equal(released.status, 200);

    const after = await request(app).get(`/api/quizzes/${quizId}`).set('authorization', `Bearer ${studentToken}`);
    assert.equal(after.body.attempt.score, 2);
    assert.ok(Array.isArray(after.body.questions[0].correct_answers));
  });
});

describe('QR attendance', () => {
  let qrSessionId = 0;

  it('opens a QR session and revokes the previous token', async () => {
    const request = (await import('supertest')).default;
    const cls = await request(app)
      .post('/api/sessions')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ course_id: courseId, section_id: sectionId, session_date: '2026-12-20', start_time: '14:00', topic: 'QR test' });
    assert.equal(cls.status, 201);

    const first = await request(app)
      .post('/api/attendance-sessions')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ class_session_id: cls.body.id, duration_minutes: 10 });
    assert.equal(first.status, 201);
    qrSessionId = first.body.session.id;
    const oldToken = first.body.token;

    const refreshed = await request(app)
      .post(`/api/attendance-sessions/${qrSessionId}/token`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({});
    assert.equal(refreshed.status, 200);

    const stale = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ token: oldToken });
    assert.equal(stale.status, 409);

    const valid = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ token: refreshed.body.token });
    assert.equal(valid.status, 200);
  });

  it('rejects an invalid token and a duplicate check-in', async () => {
    const request = (await import('supertest')).default;
    const invalid = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ token: 'not-a-real-token-value' });
    assert.equal(invalid.status, 400);

    const token = await request(app)
      .post(`/api/attendance-sessions/${qrSessionId}/token`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({});
    const duplicate = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ token: token.body.token });
    assert.equal(duplicate.status, 409);
  });

  it('shows the check-in to the teacher and blocks students from monitoring', async () => {
    const request = (await import('supertest')).default;
    const monitor = await request(app)
      .get(`/api/attendance-sessions/${qrSessionId}`)
      .set('authorization', `Bearer ${teacherToken}`);
    assert.equal(monitor.status, 200);
    assert.equal(monitor.body.checked_in.length, 1);
    assert.equal(monitor.body.checked_in[0].verification_method, 'qr');

    const denied = await request(app)
      .get(`/api/attendance-sessions/${qrSessionId}`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(denied.status, 403);
  });

  it('closes the session and refuses later check-ins', async () => {
    const request = (await import('supertest')).default;
    const close = await request(app)
      .post(`/api/attendance-sessions/${qrSessionId}/close`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({});
    assert.equal(close.status, 200);
    const token = await request(app)
      .post(`/api/attendance-sessions/${qrSessionId}/token`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({});
    assert.equal(token.status, 409);
  });

  it('refuses an expired code, a closed session and a student outside the class', async () => {
    const request = (await import('supertest')).default;
    const cls = await request(app)
      .post('/api/sessions')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ course_id: courseId, section_id: sectionId, session_date: '2026-12-21', start_time: '15:00', topic: 'QR expiry' });
    assert.equal(cls.status, 201, JSON.stringify(cls.body));
    const opened = await request(app)
      .post('/api/attendance-sessions')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ class_session_id: cls.body.id, duration_minutes: 10 });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const qrId = opened.body.session.id;

    // The token lifetime is checked on the server against the stored expiry.
    await db.exec("UPDATE attendance_tokens SET expires_at = now() - interval '1 second' WHERE attendance_session_id = ?", [qrId]);
    const expired = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ token: opened.body.token });
    assert.equal(expired.status, 409);

    const fresh = await request(app)
      .post(`/api/attendance-sessions/${qrId}/token`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({});
    assert.equal(fresh.status, 200);

    // A token from the closed session above is revoked, so it cannot be reused.
    const otherStudent = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student2@test.edu', password: 'Passw0rd!' });
    const outsider = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${otherStudent.body.token}`)
      .send({ token: fresh.body.token });
    assert.equal(outsider.status, 403);

    const valid = await request(app)
      .post('/api/attendance/check-in')
      .set('authorization', `Bearer ${studentToken}`)
      .send({ token: fresh.body.token });
    assert.equal(valid.status, 200, JSON.stringify(valid.body));

    const records = await request(app)
      .get(`/api/attendance/me/records?course_id=${courseId}&limit=100`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(records.status, 200);
    assert.ok(
      records.body.records.some(
        (row: { session_date: string; verification_method: string }) =>
          String(row.session_date).startsWith('2026-12-21') && row.verification_method === 'qr',
      ),
      'the QR check-in must appear in the attendance records',
    );

    const closed = await request(app)
      .post(`/api/attendance-sessions/${qrId}/close`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({});
    assert.equal(closed.status, 200);

    const summary = await request(app).get('/api/attendance/me').set('authorization', `Bearer ${studentToken}`);
    const courseRow = summary.body.courses.find((row: { id: number }) => Number(row.id) === courseId);
    assert.ok(courseRow, 'the course summary must keep the enrolled course');
    assert.ok(Number(courseRow.eligible) >= 1, 'the closed QR session counts in the summary');
  });
});

describe('student workspace', () => {
  it('returns a calendar for the student and hides draft quizzes', async () => {
    const request = (await import('supertest')).default;
    const draft = await request(app)
      .post('/api/quizzes')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        title: 'Draft calendar quiz',
        start_at: new Date().toISOString(),
        end_at: new Date(Date.now() + 3_600_000).toISOString(),
        duration_minutes: 10,
      });
    assert.equal(draft.status, 201);

    const from = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const res = await request(app)
      .get(`/api/student/calendar?from=${from}&to=${to}`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.events));
    assert.ok(res.body.events.some((event: { type: string }) => event.type === 'class'));
    assert.equal(
      res.body.events.filter((event: { title: string }) => event.title.includes('Draft calendar quiz')).length,
      0,
      'a draft quiz must not appear',
    );
  });

  it('rejects calendar access for staff and an over-long range', async () => {
    const request = (await import('supertest')).default;
    const denied = await request(app).get('/api/student/calendar').set('authorization', `Bearer ${teacherToken}`);
    assert.equal(denied.status, 403);

    const tooLong = await request(app)
      .get('/api/student/calendar?from=2026-01-01&to=2026-12-31')
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(tooLong.status, 400);
  });

  it('shows only the signed-in student marks on the dashboard', async () => {
    const request = (await import('supertest')).default;
    // A second student in the same class gets a mark for the same examination.
    await db.exec(
      `INSERT INTO enrollments (student_id, course_id, section_id, semester_id)
       SELECT ?, course_id, section_id, semester_id FROM enrollments
        WHERE student_id = ? AND course_id = ? AND status = 'active'`,
      [otherStudentId, fixtures.studentId, courseId],
    );
    const examId = await db.insert(
      `INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, published_by, results_published)
       SELECT course_id, section_id, semester_id, 'midterm', '2027-12-31', '10:00', ?, TRUE FROM enrollments
        WHERE student_id = ? AND course_id = ? LIMIT 1`,
      [fixtures.teacherId, fixtures.studentId, courseId],
    );
    await db.exec(
      `INSERT INTO exam_results (exam_id, student_id, marks) VALUES (?, ?, ?), (?, ?, ?)`,
      [examId, fixtures.studentId, 21, examId, otherStudentId, 8.5],
    );

    const res = await request(app).get('/api/dashboard').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    const rows = (res.body.recent_results as Array<{ id: number; marks: number }>).filter(
      (row) => Number(row.id) === Number(examId),
    );
    assert.equal(rows.length, 1, `one result per examination, not one per student: ${JSON.stringify({ examId, recent: res.body.recent_results })}`);
    assert.equal(Number(rows[0].marks), 21);
  });

  it('adds quiz, result and notice widgets to the student dashboard', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app).get('/api/dashboard').set('authorization', `Bearer ${studentToken}`);
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.stats.upcoming_quizzes, 'number');
    assert.ok(Array.isArray(res.body.upcoming_quizzes));
    assert.ok(Array.isArray(res.body.recent_results));
    assert.ok(Array.isArray(res.body.announcements));
  });
});

describe('profile completion', () => {
  it('saves emergency contact and does not let the student set a registration number', async () => {
    const request = (await import('supertest')).default;
    const saved = await request(app)
      .patch('/api/users/me')
      .set('authorization', `Bearer ${studentToken}`)
      .send({
        emergency_contact_name: 'Guardian One',
        emergency_contact_relation: 'Parent',
        emergency_contact_phone: '+91 98765 43210',
        registration_number: 'HACKED-1',
      });
    assert.equal(saved.status, 200);

    const me = await request(app).get('/api/auth/me').set('authorization', `Bearer ${studentToken}`);
    assert.equal(me.body.user.emergency_contact_name, 'Guardian One');
    assert.equal(me.body.user.registration_number, null);
  });

  it('lets an admin set a unique registration number', async () => {
    const request = (await import('supertest')).default;
    const saved = await request(app)
      .patch(`/api/users/${fixtures.studentId}`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ registration_number: 'BCET-2026-001' });
    assert.equal(saved.status, 200);

    const clash = await request(app)
      .patch(`/api/users/${otherStudentId}`)
      .set('authorization', `Bearer ${adminToken}`)
      .send({ registration_number: 'BCET-2026-001' });
    assert.equal(clash.status, 409);
  });

  it('uploads a valid photo and rejects a non-image', async () => {
    const request = (await import('supertest')).default;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const uploaded = await request(app)
      .post('/api/users/me/photo')
      .set('authorization', `Bearer ${studentToken}`)
      .attach('photo', png, { filename: 'avatar.png', contentType: 'image/png' });
    assert.equal(uploaded.status, 200);

    const photo = await request(app).get('/api/users/me/photo').set('authorization', `Bearer ${studentToken}`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers['content-type'], 'image/png');

    const bad = await request(app)
      .post('/api/users/me/photo')
      .set('authorization', `Bearer ${studentToken}`)
      .attach('photo', Buffer.from('not an image'), { filename: 'fake.png', contentType: 'image/png' });
    assert.equal(bad.status, 400);
  });
});

describe('quiz review and attendance pages', () => {
  it('keeps a marked question and is not treated as answered', async () => {
    const request = (await import('supertest')).default;
    const quiz = await request(app)
      .post('/api/quizzes')
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        course_id: courseId,
        section_id: sectionId,
        title: 'Review flag quiz',
        start_at: new Date(Date.now() - 60_000).toISOString(),
        end_at: new Date(Date.now() + 3_600_000).toISOString(),
        duration_minutes: 15,
      });
    assert.equal(quiz.status, 201);
    const added = await request(app)
      .post(`/api/quizzes/${quiz.body.id}/questions`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({
        type: 'true_false',
        prompt: 'The sky is blue.',
        correct_answers: ['true'],
        marks: 1,
      });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    const published = await request(app)
      .put(`/api/quizzes/${quiz.body.id}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ is_published: true });
    assert.equal(published.status, 200, JSON.stringify(published.body));

    const started = await request(app)
      .post(`/api/quizzes/${quiz.body.id}/attempts`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({});
    assert.equal(started.status, 201, JSON.stringify(started.body));
    const attemptId = started.body.attempt.id;
    const detail = await request(app)
      .get(`/api/quizzes/${quiz.body.id}`)
      .set('authorization', `Bearer ${studentToken}`);
    const questionId = detail.body.questions[0].id;

    const marked = await request(app)
      .put(`/api/quiz-attempts/${attemptId}`)
      .set('authorization', `Bearer ${studentToken}`)
      .send({ answers: [], marked_question_ids: [questionId] });
    assert.equal(marked.status, 200);

    const after = await request(app).get(`/api/quizzes/${quiz.body.id}`).set('authorization', `Bearer ${studentToken}`);
    assert.deepEqual(after.body.marked_questions, [questionId]);
    const saved = after.body.saved_answers.find((row: { question_id: number }) => row.question_id === questionId);
    assert.deepEqual(saved?.answer ?? [], []);

    // An unpublished quiz is not a student-facing record, even after an attempt.
    await request(app)
      .put(`/api/quizzes/${quiz.body.id}`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ is_published: false });
    const list = await request(app).get('/api/quizzes').set('authorization', `Bearer ${studentToken}`);
    assert.equal(list.status, 200);
    assert.equal(
      list.body.quizzes.filter((row: { id: number }) => row.id === quiz.body.id).length,
      0,
      'an unpublished quiz must not be listed',
    );
    assert.equal(
      list.body.attempts.filter((row: { quiz_id: number }) => row.quiz_id === quiz.body.id).length,
      0,
      'an attempt on an unpublished quiz must not be listed',
    );
  });

  it('pages and filters attendance in the database', async () => {
    const request = (await import('supertest')).default;
    const first = await request(app)
      .get('/api/attendance/me/records?page=1&limit=1')
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(first.status, 200);
    assert.equal(first.body.limit, 1);
    assert.equal(first.body.records.length, 1);
    assert.ok(first.body.total >= 1);

    const filtered = await request(app)
      .get(`/api/attendance/me/records?status=absent&page=1&limit=20`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(filtered.status, 200);
    assert.ok(filtered.body.records.every((row: { status: string }) => row.status === 'absent'));

    const denied = await request(app)
      .get('/api/attendance/me/records')
      .set('authorization', `Bearer ${teacherToken}`);
    assert.equal(denied.status, 403);
  });

  it('serves result and attendance PDFs to the owner only', async () => {
    const request = (await import('supertest')).default;
    const result = await request(app).get('/api/results/me/pdf').set('authorization', `Bearer ${studentToken}`);
    assert.equal(result.status, 200);
    assert.equal(result.headers['content-type'], 'application/pdf');
    assert.ok(String(result.headers['content-disposition']).includes('attachment'));
    assert.equal(result.body.subarray(0, 5).toString('latin1'), '%PDF-');

    const attendance = await request(app).get('/api/attendance/me/pdf').set('authorization', `Bearer ${studentToken}`);
    assert.equal(attendance.status, 200);
    assert.equal(attendance.headers['content-type'], 'application/pdf');
    assert.equal(attendance.body.subarray(0, 5).toString('latin1'), '%PDF-');

    const denied = await request(app).get('/api/results/me/pdf').set('authorization', `Bearer ${teacherToken}`);
    assert.equal(denied.status, 403);
  });
});

describe('assignment detail rules', () => {
  it('rejects a file over the limit and a wrong file type', async () => {
    const request = (await import('supertest')).default;
    const tooBig = await request(app)
      .post('/api/assignments/1/submit')
      .set('authorization', `Bearer ${studentToken}`)
      .attach('file', Buffer.alloc(11 * 1024 * 1024, 1), 'big.pdf');
    assert.equal(tooBig.status, 400);
    assert.match(String(tooBig.body.error), /10 MB/);

    const wrongType = await request(app)
      .post('/api/assignments/1/submit')
      .set('authorization', `Bearer ${studentToken}`)
      .attach('file', Buffer.from('binary'), 'answer.exe');
    assert.equal(wrongType.status, 400);
  });

  it('updates one submission per student and locks it after review', async () => {
    const request = (await import('supertest')).default;
    // A fresh task, because an earlier test already reviews the seeded assignment.
    const assignmentId = await db.insert(
      `INSERT INTO assignments (course_id, section_id, teacher_id, title, due_at, max_marks)
       SELECT ?, section_id, ?, 'Resubmission task', '2027-06-30T10:00:00.000Z', 10
         FROM enrollments WHERE student_id = ? AND course_id = ? LIMIT 1`,
      [courseId, fixtures.teacherId, fixtures.studentId, courseId],
    );
    const first = await request(app)
      .post(`/api/assignments/${assignmentId}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .field('note', 'First answer');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const second = await request(app)
      .post(`/api/assignments/${assignmentId}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .field('note', 'Second answer');
    assert.equal(second.status, 200);
    assert.equal(second.body.id, first.body.id, 'a resubmission must update the same row');

    const rows = await db.all<{ id: number; note: string | null }>(
      'SELECT id, note FROM submissions WHERE assignment_id = ? AND student_id = ?',
      [assignmentId, fixtures.studentId],
    );
    assert.equal(rows.length, 1, 'one submission row per student and assignment');
    assert.equal(rows[0].note, 'Second answer');

    await db.exec("UPDATE submissions SET status = 'reviewed', marks = 8 WHERE id = ?", [first.body.id]);
    const locked = await request(app)
      .post(`/api/assignments/${assignmentId}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .field('note', 'Try again after review');
    assert.equal(locked.status, 409);
  });

  it('blocks another course and another student submission file', async () => {
    const request = (await import('supertest')).default;
    const otherCourseId = await db.insert(
      `INSERT INTO courses (code, title, department_id, semester_number)
       SELECT ?, 'Other course', department_id, 7 FROM courses WHERE id = ?`,
      [`QA-${Date.now() % 1000000}`, courseId],
    );
    const otherAssignmentId = await db.insert(
      `INSERT INTO assignments (course_id, section_id, teacher_id, title, due_at, max_marks)
       SELECT ?, section_id, ?, 'Other course task', '2026-12-30T10:00:00.000Z', 10
         FROM enrollments WHERE student_id = ? AND course_id = ? LIMIT 1`,
      [otherCourseId, fixtures.teacherId, fixtures.studentId, courseId],
    );
    const otherCourse = await request(app)
      .get(`/api/assignments/${otherAssignmentId}`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(otherCourse.status, 403);
    const otherSubmit = await request(app)
      .post(`/api/assignments/${otherAssignmentId}/submit`)
      .set('authorization', `Bearer ${studentToken}`)
      .field('note', 'Not my course');
    assert.equal(otherSubmit.status, 403);

    // A second student in the same class submits, then the first student asks for the file.
    await db.exec(
      `INSERT INTO enrollments (student_id, course_id, section_id, semester_id)
       SELECT ?, course_id, section_id, semester_id FROM enrollments
        WHERE student_id = ? AND course_id = ? ON CONFLICT DO NOTHING`,
      [otherStudentId, fixtures.studentId, courseId],
    );
    const otherLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'student2@test.edu', password: 'Passw0rd!' });
    const otherToken = otherLogin.body.token;
    const otherSubmission = await request(app)
      .post('/api/assignments/1/submit')
      .set('authorization', `Bearer ${otherToken}`)
      .attach('file', Buffer.from('hello'), 'answer.txt');
    assert.ok([200, 201].includes(otherSubmission.status), JSON.stringify(otherSubmission.body));
    const peerFile = await request(app)
      .get(`/api/assignments/submissions/${otherSubmission.body.id}/file`)
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(peerFile.status, 403, 'a student must not read another student file');

    const ownMissing = await request(app)
      .get('/api/assignments/submissions/999999/file')
      .set('authorization', `Bearer ${studentToken}`);
    assert.equal(ownMissing.status, 404);
  });
});

describe('course attendance figures', () => {
  it('counts only the classes marked for the student in that course', async () => {
    const request = (await import('supertest')).default;
    const base = await db.one<{ department_id: number; semester_id: number }>(
      `SELECT c.department_id, s.semester_id FROM courses c, sections s WHERE c.id = ? AND s.id = ?`,
      [courseId, sectionId],
    );
    const newCourse = (code: string) =>
      db.insert('INSERT INTO courses (code, title, department_id, semester_number) VALUES (?, ?, ?, 7)', [
        code,
        'Attendance figures',
        base!.department_id,
      ]);
    const course = await newCourse('ATT1');
    const otherCourse = await newCourse('ATT2');
    const otherSection = await db.insert(
      `INSERT INTO sections (name, programme_id, batch_id, semester_id)
       SELECT 'ATT-B', programme_id, batch_id, semester_id FROM sections WHERE id = ?`,
      [sectionId],
    );
    await db.insert('INSERT INTO enrollments (student_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)', [
      fixtures.studentId,
      course,
      sectionId,
      base!.semester_id,
    ]);
    const addClass = async (inCourse: number, inSection: number, date: string, status: string | null) => {
      const id = await db.insert(
        `INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, status)
         VALUES (?, ?, ?, ?, '08:00', 'completed')`,
        [inCourse, inSection, fixtures.teacherId, date],
      );
      if (status) {
        await db.insert('INSERT INTO attendance (session_id, student_id, status, marked_by) VALUES (?, ?, ?, ?)', [
          id,
          fixtures.studentId,
          status,
          fixtures.teacherId,
        ]);
      }
    };
    await addClass(course, sectionId, '2026-10-01', 'present');
    await addClass(course, sectionId, '2026-10-02', 'absent');
    // Neither the other section's class nor another course may change the figures.
    await addClass(course, otherSection, '2026-10-03', null);
    await addClass(otherCourse, sectionId, '2026-10-04', 'present');

    const roster = await request(app)
      .get(`/api/courses/${course}/roster`)
      .set('authorization', `Bearer ${adminToken}`);
    assert.equal(roster.status, 200);
    assert.equal(roster.body.students[0].attended, 1);
    assert.equal(roster.body.students[0].marked, 2);
    assert.equal(roster.body.students[0].percent, 50);

    const csv = await request(app)
      .get(`/api/reports/attendancereport?course_id=${course}`)
      .set('authorization', `Bearer ${adminToken}`);
    assert.equal(csv.status, 200);
    const [header, line] = csv.text.trim().split(/\r?\n/).map((row) => row.replace(/"/g, '').split(','));
    const cell = (name: string) => Number(line[header.indexOf(name)]);
    assert.equal(cell('sessions_marked'), 2);
    assert.equal(cell('present'), 1);
    assert.equal(cell('absent'), 1);
    assert.equal(cell('percent'), 50);
  });
});

describe('department and draft scope', () => {
  let hodToken = '';
  let foreignCourse = 0;
  let foreignDraft = 0;
  let ownDraft = 0;

  before(async () => {
    const request = (await import('supertest')).default;
    const department = await db.insert('INSERT INTO departments (code, name) VALUES (?, ?)', ['ECE', 'Electronics']);
    foreignCourse = await db.insert(
      'INSERT INTO courses (code, title, department_id, semester_number) VALUES (?, ?, ?, 7)',
      ['EC701', 'Signals', department],
    );
    await db.exec(
      `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id)
       SELECT 'Hod One', 'hod@test.edu', 'H1', ?, 'hod', department_id FROM courses WHERE id = ?`,
      [hashPassword('Passw0rd!'), courseId],
    );
    const login = await request(app).post('/api/auth/login').send({ email: 'hod@test.edu', password: 'Passw0rd!' });
    hodToken = login.body.token;
    const draft = (course: number) =>
      db.insert(
        `INSERT INTO ai_quizzes (course_id, created_by, title, questions_json) VALUES (?, ?, 'Draft', '[]')`,
        [course, fixtures.teacherId],
      );
    ownDraft = await draft(courseId);
    foreignDraft = await draft(foreignCourse);
  });

  it('shows AI quiz drafts only to staff, inside their own courses', async () => {
    const request = (await import('supertest')).default;
    const list = (token: string, query = '') =>
      request(app).get(`/api/ai/quizzes${query}`).set('authorization', `Bearer ${token}`);
    assert.equal((await list(studentToken)).status, 403);
    assert.equal((await list(studentToken, `?course_id=${courseId}`)).status, 403);
    for (const [token, seesForeign] of [[teacherToken, false], [hodToken, false], [adminToken, true]] as const) {
      const res = await list(token);
      assert.equal(res.status, 200);
      const ids = res.body.quizzes.map((quiz: { id: number }) => quiz.id);
      assert.equal(ids.includes(ownDraft), true);
      assert.equal(ids.includes(foreignDraft), seesForeign);
    }
  });

  it('limits an HOD to courses of their own department', async () => {
    const request = (await import('supertest')).default;
    const get = (path: string) => request(app).get(`/api${path}`).set('authorization', `Bearer ${hodToken}`);
    for (const path of [
      (id: number) => `/courses/${id}/roster`,
      (id: number) => `/sessions?course_id=${id}`,
      (id: number) => `/enrollments?course_id=${id}`,
      (id: number) => `/attendance/class-history?course_id=${id}`,
      (id: number) => `/attendance-sessions?course_id=${id}`,
      (id: number) => `/reports/attendancereport?course_id=${id}`,
      (id: number) => `/reports/course-report?course_id=${id}`,
    ]) {
      assert.equal((await get(path(courseId))).status, 200, path(courseId));
      assert.equal((await get(path(foreignCourse))).status, 403, path(foreignCourse));
    }
  });

  it('limits an HOD to quizzes and assignments of their own department', async () => {
    const request = (await import('supertest')).default;
    const get = (path: string) => request(app).get(`/api${path}`).set('authorization', `Bearer ${hodToken}`);
    const addQuiz = (course: number) =>
      db.insert(
        `INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, start_at, end_at)
         SELECT ?, id, semester_id, ?, 'Scope quiz', now(), now() + interval '1 day' FROM sections WHERE id = ?`,
        [course, fixtures.teacherId, sectionId],
      );
    assert.equal((await get(`/quizzes/${await addQuiz(courseId)}`)).status, 200);
    assert.equal((await get(`/quizzes/${await addQuiz(foreignCourse)}`)).status, 403);

    await db.insert(
      `INSERT INTO assignments (course_id, section_id, teacher_id, title, due_at)
       VALUES (?, ?, ?, 'Foreign task', now())`,
      [foreignCourse, sectionId, fixtures.teacherId],
    );
    const list = await get('/assignments');
    const courses = list.body.assignments.map((row: { course_id: number }) => row.course_id);
    assert.equal(courses.includes(courseId), true);
    assert.equal(courses.includes(foreignCourse), false);
  });

  it('stops an HOD changing or removing timetable slots of another department', async () => {
    const request = (await import('supertest')).default;
    const semester = await db.one<{ semester_id: number }>('SELECT semester_id FROM sections WHERE id = ?', [sectionId]);
    const slot = {
      section_id: sectionId,
      course_id: foreignCourse,
      teacher_id: fixtures.teacherId,
      semester_id: semester!.semester_id,
      day_of_week: 6,
      start_time: '18:00',
      end_time: '19:00',
      room: 'SCOPE-1',
    };
    const addSlot = (course: number) =>
      db.insert(
        `INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room)
         VALUES (?, ?, ?, ?, 6, '18:00', '19:00', 'SCOPE-1')`,
        [sectionId, course, fixtures.teacherId, slot.semester_id],
      );
    const foreign = await addSlot(foreignCourse);
    const auth = `Bearer ${hodToken}`;
    // Moving the slot to an own course must not get around the check.
    const moved = await request(app)
      .put(`/api/timetable/${foreign}`)
      .set('authorization', auth)
      .send({ ...slot, course_id: courseId });
    assert.equal(moved.status, 403);
    assert.equal((await request(app).delete(`/api/timetable/${foreign}`).set('authorization', auth)).status, 403);
    assert.ok(await db.one('SELECT id FROM timetable WHERE id = ?', [foreign]));

    const own = await addSlot(courseId);
    assert.equal((await request(app).delete(`/api/timetable/${own}`).set('authorization', auth)).status, 200);
  });
});

describe('graded work notification', () => {
  it('links to the assignment, not to the submission number', async () => {
    const request = (await import('supertest')).default;
    const assignmentId = await db.insert(
      `INSERT INTO assignments (course_id, section_id, teacher_id, title, due_at, max_marks)
       VALUES (?, ?, ?, 'Link task', now() + interval '1 day', 10)`,
      [courseId, sectionId, fixtures.teacherId],
    );
    // A distinct id, so a mixed-up link cannot pass by coincidence.
    const submissionId = assignmentId + 1000;
    await db.exec('INSERT INTO submissions (id, assignment_id, student_id) VALUES (?, ?, ?)', [
      submissionId,
      assignmentId,
      fixtures.studentId,
    ]);
    const graded = await request(app)
      .post(`/api/assignments/submissions/${submissionId}/grade`)
      .set('authorization', `Bearer ${teacherToken}`)
      .send({ marks: 7 });
    assert.equal(graded.status, 200);
    const row = await db.one<{ link: string }>('SELECT link FROM notifications WHERE user_id = ? AND dedupe_key = ?', [
      fixtures.studentId,
      `submission-graded-${submissionId}`,
    ]);
    assert.equal(row?.link, `/assignments/${assignmentId}`);
  });
});
