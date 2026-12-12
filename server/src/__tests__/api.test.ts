import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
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

let app: import('express').Express;
let db: typeof import('../db.js').db;
let closePool: typeof import('../db.js').closePool;
let hashPassword: typeof import('../auth.js').hashPassword;
let teacherToken = '';
let studentToken = '';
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
