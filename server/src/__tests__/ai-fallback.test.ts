import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const baseUrl = process.env.DATABASE_URL ?? 'postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn';
const adminUrl = new URL(baseUrl);
adminUrl.pathname = '/postgres';
const testDatabase = `smartlearn_ai_test_${Date.now()}`;
const testUrl = new URL(baseUrl);
testUrl.pathname = `/${testDatabase}`;
process.env.DATABASE_URL = testUrl.toString();
process.env.JWT_SECRET = 'test-secret';
// An unused loopback port makes every AI call fail at once.
process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';

let app: import('express').Express;
let db: typeof import('../db.js').db;
let closePool: typeof import('../db.js').closePool;
let token = '';
let courseId = 0;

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
  const appModule = await import('../app.js');
  app = await appModule.createApp();

  const deptId = await db.insert('INSERT INTO departments (code, name) VALUES (?, ?)', ['CSE', 'Computer Science']);
  const programmeId = await db.insert(
    'INSERT INTO programmes (code, name, department_id) VALUES (?, ?, ?)',
    ['BTCS', 'B.Tech CSE', deptId],
  );
  const batchId = await db.insert(
    'INSERT INTO batches (name, programme_id, start_year, end_year) VALUES (?, ?, 2023, 2027)',
    ['2023-2027', programmeId],
  );
  const semesterId = await db.insert(
    'INSERT INTO semesters (number, academic_year, is_active) VALUES (7, ?, TRUE)',
    ['2026-27'],
  );
  const sectionId = await db.insert(
    'INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)',
    ['A', programmeId, batchId, semesterId],
  );
  const studentId = await db.insert(
    `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id)
     VALUES ('Student One', 'student@test.edu', 'S1', ?, 'student', ?)`,
    [authModule.hashPassword('Passw0rd!'), deptId],
  );
  courseId = await db.insert(
    'INSERT INTO courses (code, title, department_id, semester_number) VALUES (?, ?, ?, 7)',
    ['CS701', 'Artificial Intelligence', deptId],
  );
  await db.insert(
    'INSERT INTO enrollments (student_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)',
    [studentId, courseId, sectionId, semesterId],
  );
  await db.insert(
    `INSERT INTO resources (course_id, uploader_id, title, file_name, mime_type, size_bytes,
       text_content, audience, status)
     VALUES (?, ?, 'Indexed notes', 'notes.txt', 'text/plain', 100, ?, 'students', 'indexed')`,
    [courseId, studentId, 'Neural networks learn weights from data. '.repeat(20)],
  );

  const request = (await import('supertest')).default;
  const login = await request(app).post('/api/auth/login').send({ email: 'student@test.edu', password: 'Passw0rd!' });
  token = login.body.token;
});

after(async () => {
  await closePool();
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${testDatabase} WITH (FORCE)`);
  await admin.end();
});

describe('AI provider failure', () => {
  it('returns a clear error when the AI service is unavailable', async () => {
    const request = (await import('supertest')).default;
    const res = await request(app)
      .post('/api/ai/tutor')
      .set('authorization', `Bearer ${token}`)
      .send({ course_id: courseId, question: 'What is a neural network?' });
    assert.equal(res.status, 503);
    assert.match(res.body.error, /not available/i);
  });

  it('keeps core academic features working', async () => {
    const request = (await import('supertest')).default;
    const courses = await request(app).get('/api/courses').set('authorization', `Bearer ${token}`);
    assert.equal(courses.status, 200);
    assert.equal(courses.body.courses.length, 1);
    const dashboard = await request(app).get('/api/dashboard').set('authorization', `Bearer ${token}`);
    assert.equal(dashboard.status, 200);
  });
});
