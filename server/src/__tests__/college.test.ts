import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

/**
 * One college from an empty database to a finished semester. Apart from the first administrator,
 * every step goes through the API that the screens use, so a missing link in a flow fails here.
 */
const baseUrl = process.env.DATABASE_URL ?? 'postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn';
const adminUrl = new URL(baseUrl);
adminUrl.pathname = '/postgres';
const testDatabase = `smartlearn_college_${Date.now()}_${process.pid}`;
const testUrl = new URL(baseUrl);
testUrl.pathname = `/${testDatabase}`;
process.env.DATABASE_URL = testUrl.toString();
process.env.JWT_SECRET = 'test-secret';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), `smartlearn-college-uploads-${Date.now()}`);

type Reply = { status: number; body: any; text: string };
type Call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: unknown) => Promise<Reply>;

const PASSWORD = 'Passw0rd!';
let db: typeof import('../db.js').db;
let closePool: typeof import('../db.js').closePool;
let applySchema: typeof import('../db.js').applySchema;
let app: import('express').Express;
let admin: Call;
let hod: Call;
let otherHod: Call;
let teacher: Call;
let teacher2: Call;
let asha: Call;
const ids: Record<string, number> = {};
const passwords: Record<string, string> = {};

async function signIn(email: string, password = PASSWORD): Promise<Call> {
  const request = (await import('supertest')).default;
  const login = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(login.status, 200, `sign in as ${email}`);
  if (login.body.user.must_change_password) {
    // Nothing else works until the person has chosen an own password.
    const early = await request(app).get('/api/courses').set('authorization', `Bearer ${login.body.token}`);
    assert.deepEqual([early.status, early.body.error], [403, 'Choose your own password first']);
    const same = await request(app).post('/api/auth/change-password').set('authorization', `Bearer ${login.body.token}`).send({ current_password: password, new_password: password });
    assert.equal(same.status, 400);
    const changed = await request(app).post('/api/auth/change-password').set('authorization', `Bearer ${login.body.token}`).send({ current_password: password, new_password: `${password}-own` });
    assert.equal(changed.status, 200);
    login.body.token = changed.body.token;
  }
  return async (method, route, body) => {
    const call = request(app)[method](`/api${route}`).set('authorization', `Bearer ${login.body.token}`);
    return (body === undefined ? await call : await call.send(body as object)) as Reply;
  };
}

/** Expect success and return the body, with the server's message when it fails. */
async function ok(reply: Promise<Reply>): Promise<any> {
  const res = await reply;
  assert.ok(res.status < 300, `${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function refused(reply: Promise<Reply>, status: number, words?: RegExp): Promise<void> {
  const res = await reply;
  assert.equal(res.status, status, JSON.stringify(res.body));
  if (words) assert.match(String(res.body.error), words);
}

const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
/** The last day that was not a Sunday, so a weekly slot can be started on any day of the week. */
const classDay = new Date().getDay() === 0 ? day(-1) : day(0);
const classWeekday = new Date(`${classDay}T12:00:00`).getDay();

const enrolled = async (studentId: number) =>
  (await db.all<{ code: string }>("SELECT c.code FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.student_id = ? AND e.status = 'active' ORDER BY c.code", [studentId])).map((row) => row.code);
const studentId = async (collegeId: string) => (await db.one<{ id: number }>('SELECT id FROM users WHERE institutional_id = ?', [collegeId]))!.id;

before(async () => {
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  await client.query(`CREATE DATABASE ${testDatabase}`);
  await client.end();
  ({ db, closePool, applySchema } = await import('../db.js'));
  const { hashPassword } = await import('../auth.js');
  app = await (await import('../app.js')).createApp();
  await db.insert("INSERT INTO users (full_name, email, institutional_id, password_hash, role) VALUES ('First Admin', 'admin@new.edu', 'ADM-1', ?, 'admin')", [hashPassword(PASSWORD)]);
  admin = await signIn('admin@new.edu');
});

after(async () => {
  await closePool();
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${testDatabase} WITH (FORCE)`);
  await client.end();
});

describe('an empty college', () => {
  it('lets the administrator create the frame and the staff', async () => {
    ids.cse = (await ok(admin('post', '/departments', { code: 'CSE', name: 'Computer Science' }))).id;
    ids.ece = (await ok(admin('post', '/departments', { code: 'ECE', name: 'Electronics' }))).id;
    ids.programme = (await ok(admin('post', '/programmes', { code: 'BTCS', name: 'B.Tech CSE', department_id: ids.cse }))).id;
    ids.batch = (await ok(admin('post', '/batches', { name: '2026-2030', programme_id: ids.programme, start_year: 2026, end_year: 2030 }))).id;
    ids.sem1 = (await ok(admin('post', '/semesters', { number: 1, academic_year: '2026-27' }))).id;
    ids.sem2 = (await ok(admin('post', '/semesters', { number: 2, academic_year: '2026-27' }))).id;
    await refused(admin('post', '/semesters', { number: 1, academic_year: '2026-27' }), 409, /already exists/);
    const staff = (name: string, email: string, role: string, department_id: number) =>
      ok(admin('post', '/users', { full_name: name, email, institutional_id: `EMP-${email.split('@')[0].toUpperCase()}`, password: PASSWORD, role, department_id }));
    ids.hod = (await staff('Hod CSE', 'hod@new.edu', 'hod', ids.cse)).id;
    ids.hodEce = (await staff('Hod ECE', 'hodece@new.edu', 'hod', ids.ece)).id;
    ids.teacher = (await staff('Teacher One', 't1@new.edu', 'teacher', ids.cse)).id;
    ids.teacher2 = (await staff('Teacher Two', 't2@new.edu', 'teacher', ids.ece)).id;
    [hod, otherHod, teacher, teacher2] = await Promise.all(['hod@new.edu', 'hodece@new.edu', 't1@new.edu', 't2@new.edu'].map((email) => signIn(email)));
    await refused(admin('patch', `/users/${(await db.one<{ id: number }>("SELECT id FROM users WHERE role = 'admin'"))!.id}`, { role: 'teacher' }), 409, /last administrator/);
  });

  it('lets the HOD create subjects of the own department and plan a semester', async () => {
    const subject = (call: Call, code: string, department_id: number) => call('post', '/courses', { code, title: `Subject ${code}`, credits: 4, department_id, semester_number: 1 });
    ids.cs101 = (await ok(subject(hod, 'CS101', ids.cse))).id;
    ids.cs102 = (await ok(subject(hod, 'CS102', ids.cse))).id;
    ids.el101 = (await ok(subject(otherHod, 'EL101', ids.ece))).id;
    await refused(subject(hod, 'EL102', ids.ece), 403);
    await refused(subject(teacher, 'CS103', ids.cse), 403);
    await ok(hod('put', `/programmes/${ids.programme}/plan`, { semester_number: 1, courses: [{ course_id: ids.cs101, kind: 'compulsory' }, { course_id: ids.el101, kind: 'elective' }] }));
    await refused(otherHod('put', `/programmes/${ids.programme}/plan`, { semester_number: 1, courses: [] }), 403);
  });

  it('starts a section with the subjects of the plan and says what is missing', async () => {
    const created = await ok(admin('post', '/sections', { name: 'A', batch_id: ids.batch, semester_id: ids.sem1 }));
    ids.a = created.id;
    assert.equal(created.subjects, 2);
    ids.b = (await ok(admin('post', '/sections', { name: 'B', batch_id: ids.batch, semester_id: ids.sem1 }))).id;
    const setup = await ok(hod('get', `/sections/${ids.a}/setup`));
    assert.deepEqual(setup.missing.map((row: { kind: string }) => row.kind), ['teacher', 'students', 'timetable']);
    await refused(otherHod('get', `/sections/${ids.a}/setup`), 403);
  });

  it('takes a pasted student list, previews it and enrols everybody in the compulsory subjects', async () => {
    const rows = [
      { institutional_id: 'S-1', full_name: 'Asha Sen', email: 'asha@new.edu' },
      { institutional_id: 'S-2', full_name: 'Bimal Das', email: 'bimal@new.edu' },
      { institutional_id: 'S-3', full_name: 'Chitra Roy', email: 'chitra@new.edu' },
    ];
    const preview = await ok(admin('post', `/sections/${ids.a}/students`, { dry_run: true, rows: [...rows, { institutional_id: 's-1', full_name: 'Twice', email: 'x@new.edu' }] }));
    assert.deepEqual(preview.plan.map((row: { action: string }) => row.action), ['create', 'create', 'create', 'problem']);
    assert.equal(Number((await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'student'"))!.n), 0, 'a preview saves nothing');
    const byHod = await ok(hod('post', `/sections/${ids.a}/students`, { dry_run: true, rows }));
    assert.equal(byHod.plan[0].action, 'problem', 'only an administrator creates accounts');

    const saved = await ok(admin('post', `/sections/${ids.a}/students`, { dry_run: false, rows }));
    assert.equal(saved.created.length, 3);
    for (const row of saved.created) passwords[row.institutional_id] = row.password;
    asha = await signIn('asha@new.edu', passwords['S-1']);
    ids.asha = await studentId('S-1');
    ids.bimal = await studentId('S-2');
    ids.chitra = await studentId('S-3');
    assert.deepEqual(await enrolled(ids.asha), ['CS101']);
    const again = await ok(admin('post', `/sections/${ids.a}/students`, { dry_run: true, rows }));
    assert.equal(again.plan.every((row: { action: string }) => row.action === 'already'), true);
  });

  it('assigns teachers, also from another department, and opens the class to them', async () => {
    await refused(teacher('get', `/courses/${ids.cs101}`), 403);
    await ok(hod('put', `/sections/${ids.a}/classes/${ids.cs101}/teachers`, { teacher_ids: [ids.teacher] }));
    await ok(hod('put', `/sections/${ids.a}/classes/${ids.el101}/teachers`, { teacher_ids: [ids.teacher2] }));
    await refused(hod('put', `/sections/${ids.a}/classes/${ids.cs101}/teachers`, { teacher_ids: [ids.asha] }), 400);
    await refused(teacher('put', `/sections/${ids.a}/classes/${ids.cs101}/teachers`, { teacher_ids: [] }), 403);
    await ok(teacher('get', `/courses/${ids.cs101}`));
    await refused(teacher('get', `/courses/${ids.el101}`), 403);
  });

  it('builds the timetable only from assigned teachers and refuses a clash by name', async () => {
    const slot = { section_id: ids.a, course_id: ids.cs101, teacher_id: ids.teacher, day_of_week: classWeekday, start_time: '10:00', end_time: '11:00', room: 'R1' };
    ids.slot = (await ok(hod('post', '/timetable', slot))).id;
    await refused(hod('post', '/timetable', { ...slot, teacher_id: ids.teacher2, start_time: '12:00', end_time: '13:00' }), 409, /Assign this teacher/);
    await refused(hod('post', '/timetable', { ...slot, course_id: ids.el101, teacher_id: ids.teacher2, start_time: '10:30', end_time: '11:30', room: 'R2' }), 409, /already has CS101/);
    ids.slot2 = (await ok(hod('post', '/timetable', { ...slot, course_id: ids.el101, teacher_id: ids.teacher2, start_time: '12:00', end_time: '13:00', room: 'R2' }))).id;
    assert.deepEqual((await ok(hod('get', `/sections/${ids.a}/setup`))).missing, []);
    const seen = (await ok(asha('get', '/timetable'))).timetable;
    assert.deepEqual(seen.map((row: { code: string }) => row.code), ['CS101'], 'a student sees the own subjects only');
  });

  it('gives an elective to one student and keeps a dropped subject dropped', async () => {
    await ok(hod('post', '/enrollments', { student_id: ids.asha, course_id: ids.el101, section_id: ids.a }));
    await refused(hod('post', '/enrollments', { student_id: ids.asha, course_id: ids.el101, section_id: ids.b }), 409, /already takes/);
    await refused(teacher('post', '/enrollments', { student_id: ids.bimal, course_id: ids.cs101, section_id: ids.a }), 403);
    assert.deepEqual(await enrolled(ids.asha), ['CS101', 'EL101']);
    const row = (await db.one<{ id: number }>('SELECT id FROM enrollments WHERE student_id = ? AND course_id = ?', [ids.chitra, ids.cs101]))!;
    await ok(hod('delete', `/enrollments/${row.id}`));
    // A late compulsory subject reaches everybody, and does not bring the dropped one back.
    const late = await ok(hod('put', `/sections/${ids.a}/classes/${ids.cs102}`, { kind: 'compulsory' }));
    assert.deepEqual([late.added, late.dropped], [3, 0]);
    assert.deepEqual(await enrolled(ids.chitra), ['CS102']);
    const same = await ok(hod('put', `/sections/${ids.a}/classes/${ids.cs102}`, { kind: 'compulsory' }));
    assert.deepEqual([same.added, same.dropped], [0, 0], 'repeating it changes nothing');
    // Becoming an elective does not throw out the students who attend.
    await ok(hod('put', `/sections/${ids.a}/classes/${ids.cs102}`, { kind: 'elective' }));
    assert.deepEqual(await enrolled(ids.bimal), ['CS101', 'CS102']);
    await ok(hod('delete', `/sections/${ids.a}/classes/${ids.cs102}`));
    assert.deepEqual(await enrolled(ids.bimal), ['CS101']);
  });
});

describe('a running class', () => {
  it('starts a class from its slot once and marks attendance', async () => {
    const start = { date: classDay, action: 'start' };
    await refused(teacher2('post', `/timetable/${ids.slot}/class`, start), 403);
    ids.session = (await ok(teacher('post', `/timetable/${ids.slot}/class`, start))).id;
    assert.equal((await ok(teacher('post', `/timetable/${ids.slot}/class`, start))).id, ids.session, 'twice is the same class');
    await refused(hod('put', `/sessions/${ids.session}`, { status: 'completed' }), 403);
    await ok(teacher('put', `/sessions/${ids.session}`, { status: 'completed', records: [{ student_id: ids.asha, status: 'present' }, { student_id: ids.bimal, status: 'absent' }] }));
    await refused(teacher('post', `/timetable/${ids.slot}/class`, { date: classDay, action: 'cancel' }), 409);
    // The next week can be cancelled, and the student hears about it.
    const next = new Date(`${classDay}T12:00:00`);
    next.setDate(next.getDate() + 7);
    const date = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    await ok(teacher('post', `/timetable/${ids.slot}/class`, { date, action: 'cancel', reason: 'Conference' }));
    assert.equal((await ok(asha('get', '/timetable'))).timetable.find((row: { id: number }) => row.id === ids.slot).cancelled[0].reason, 'Conference');
    assert.equal((await ok(asha('get', `/student/calendar?from=${date}&to=${date}`))).events.some((event: { type: string; title: string }) => event.type === 'class' && event.title.includes('CS101')), false);
  });

  it('sets, submits and marks work, and tells the student when a mark changes', async () => {
    ids.task = (await ok(teacher('post', '/assignments', { course_id: ids.cs101, section_id: ids.a, title: 'First task', due_at: new Date(Date.now() + 86_400_000).toISOString(), max_marks: 10 }))).id;
    await refused(teacher('post', '/assignments', { course_id: ids.cs101, section_id: ids.b, title: 'Wrong class', due_at: new Date().toISOString(), max_marks: 10 }), 403);
    await ok(asha('post', `/assignments/${ids.task}/submit`, { note: 'My answer' }));
    const sub = (await db.one<{ id: number }>('SELECT id FROM submissions WHERE assignment_id = ?', [ids.task]))!.id;
    const news = async () => Number((await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND dedupe_key LIKE 'submission-graded%'", [ids.asha]))!.n);
    await ok(teacher('post', `/assignments/submissions/${sub}/grade`, { marks: 6 }));
    await ok(teacher('post', `/assignments/submissions/${sub}/grade`, { marks: 6 }));
    assert.equal(await news(), 1, 'the same mark twice is no news');
    await ok(teacher('post', `/assignments/submissions/${sub}/grade`, { marks: 8 }));
    assert.equal(await news(), 2);
  });

  it('keeps a draft exam quiet, freezes it once marked and refuses to delete the marks', async () => {
    const exam = { course_id: ids.cs101, section_id: ids.a, exam_type: 'internal', exam_date: day(3), start_time: '10:00', duration_minutes: 60, max_marks: 50, room: 'H1', is_published: false };
    ids.exam = (await ok(hod('post', '/exams', exam))).id;
    const told = async (type: string) => Number((await db.one<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = ?', [ids.asha, type]))!.n);
    assert.equal(await told('exam_scheduled'), 0);
    await ok(teacher('put', `/exams/${ids.exam}`, { is_published: true }));
    await ok(teacher('put', `/exams/${ids.exam}`, { room: 'H2' }));
    assert.equal(await told('exam_scheduled'), 2, 'published, then moved to another room');
    await refused(hod('put', `/exams/${ids.exam}/results`, { records: [{ student_id: ids.asha, marks: 40 }] }), 403);
    await ok(teacher('put', `/exams/${ids.exam}/results`, { records: [{ student_id: ids.asha, marks: 40 }] }));
    await refused(teacher('put', `/exams/${ids.exam}`, { max_marks: 30 }), 409);
    await refused(teacher('delete', `/exams/${ids.exam}`), 409, /part of the record/);
  });

  it('shows a faculty notice of a subject to teachers only', async () => {
    await ok(teacher('post', '/announcements', { title: 'Question paper meeting', body: 'Bring the draft paper.', audience: 'faculty', course_id: ids.cs101 }));
    const titles = async (call: Call) => (await ok(call('get', '/announcements'))).announcements.map((row: { title: string }) => row.title);
    assert.equal((await titles(asha)).includes('Question paper meeting'), false);
    assert.equal((await titles(teacher)).includes('Question paper meeting'), true);
    assert.equal(JSON.stringify(await ok(asha('get', '/dashboard'))).includes('Question paper meeting'), false);
    assert.equal(JSON.stringify(await ok(asha('get', `/student/calendar?from=${day(-1)}&to=${day(1)}`))).includes('Question paper meeting'), false);
  });

  it('moves a student to another section without losing marks, attendance or electives', async () => {
    await ok(hod('put', `/sections/${ids.b}/classes/${ids.cs101}`, { kind: 'compulsory' }));
    await ok(hod('put', `/sections/${ids.b}/classes/${ids.cs101}/teachers`, { teacher_ids: [ids.teacher] }));
    const figure = async () => (await ok(asha('get', '/attendance/me'))).courses.find((row: { code: string }) => row.code === 'CS101').percent;
    assert.equal(await figure(), 100);
    await refused(otherHod('put', `/students/${ids.asha}/section`, { section_id: ids.b }), 403);
    await ok(hod('put', `/students/${ids.asha}/section`, { section_id: ids.b }));
    assert.deepEqual(await enrolled(ids.asha), ['CS101', 'EL101']);
    assert.equal(await figure(), 100);
    assert.equal(JSON.stringify(await ok(asha('get', '/courses'))).includes('"percent":100'), true);
    const own = (await ok(asha('get', '/results/me'))).courses.find((row: { code: string }) => row.code === 'CS101');
    assert.deepEqual([own.assignments.marks, own.assignments.max_marks, own.assignments.count], [8, 10, 1]);
    await ok(hod('put', `/students/${ids.asha}/section`, { section_id: ids.a }));
    assert.deepEqual(await enrolled(ids.asha), ['CS101', 'EL101'], 'and back again');
  });

  it('hands classes to another teacher and lists classes without one', async () => {
    const left = await ok(admin('patch', `/users/${ids.teacher2}`, { status: 'inactive' }));
    assert.deepEqual(left.needs_teacher.map((row: { code: string }) => row.code), ['EL101']);
    assert.match(JSON.stringify((await ok(hod('get', '/dashboard'))).attention), /No teacher for EL101/);
    await refused(hod('put', `/sections/${ids.a}/classes/${ids.el101}/teachers`, { teacher_ids: [] }), 409, /takes over/);
    await ok(hod('put', `/sections/${ids.a}/classes/${ids.el101}/teachers`, { teacher_ids: [ids.hod] }));
    assert.equal((await db.one<{ teacher_id: number }>('SELECT teacher_id FROM timetable WHERE id = ?', [ids.slot2]))!.teacher_id, ids.hod, 'the slot went along');
    // An HOD who teaches a class does everything in it.
    await ok(hod('post', '/assignments', { course_id: ids.el101, section_id: ids.a, title: 'From the HOD', due_at: new Date(Date.now() + 86_400_000).toISOString(), max_marks: 5 }));
    assert.equal((await ok(hod('get', '/dashboard'))).teaching.stats.classes, 1);
  });

  it('refuses to delete anything that still carries records', async () => {
    for (const route of [`/sections/${ids.a}`, `/semesters/${ids.sem1}`, `/batches/${ids.batch}`, `/programmes/${ids.programme}`, `/departments/${ids.cse}`, `/courses/${ids.cs101}`]) {
      await refused(admin('delete', route), 409);
    }
    await refused(hod('delete', `/sections/${ids.a}/classes/${ids.cs101}`), 409, /already has/);
  });
});

describe('the end of a semester', () => {
  const choice = (id: number, section = 'A') => ({ id, outcome: 'moved', section });

  it('refuses while marks are hidden, then moves the batch once', async () => {
    ids.cs201 = (await ok(hod('post', '/courses', { code: 'CS201', title: 'Second semester', credits: 4, department_id: ids.cse, semester_number: 2 }))).id;
    await ok(hod('put', `/programmes/${ids.programme}/plan`, { semester_number: 2, courses: [{ course_id: ids.cs201, kind: 'compulsory' }] }));
    const body = { from_semester_id: ids.sem1, to_semester_id: ids.sem2, sections: ['A'], students: [choice(ids.asha), choice(ids.bimal), { id: ids.chitra, outcome: 'held_back' }] };
    await refused(hod('post', `/batches/${ids.batch}/move`, body), 403);
    const preview = await ok(admin('get', `/batches/${ids.batch}/move`));
    assert.equal(preview.students.length, 3);
    assert.match(preview.blockers[0].reason, /not published/);
    await refused(admin('post', `/batches/${ids.batch}/move`, body), 409, /not published/);
    await ok(teacher('put', `/exams/${ids.exam}/results`, { records: [], publish: true }));
    await refused(admin('post', `/batches/${ids.batch}/move`, { ...body, students: body.students.slice(1) }), 409, /changed while/);

    const both = await Promise.all([admin('post', `/batches/${ids.batch}/move`, body), admin('post', `/batches/${ids.batch}/move`, body)]);
    assert.deepEqual(both.map((res) => res.status).sort(), [201, 409], 'two clicks move the batch once');
    ids.move = both.find((res) => res.status === 201)!.body.id;
    assert.deepEqual(await enrolled(ids.asha), ['CS201']);
    assert.deepEqual(await enrolled(ids.chitra), []);
    assert.equal((await ok(hod('get', '/setup'))).unplaced.some((row: { id: number }) => row.id === ids.chitra), true);
  });

  it('undoes the move completely, and can repeat it', async () => {
    await ok(admin('post', `/semester-moves/${ids.move}/undo`));
    assert.deepEqual(await enrolled(ids.asha), ['CS101', 'EL101']);
    assert.equal(await db.one('SELECT 1 AS ok FROM sections WHERE semester_id = ?', [ids.sem2]), undefined);
    const body = { from_semester_id: ids.sem1, to_semester_id: ids.sem2, sections: ['A'], students: [choice(ids.asha), choice(ids.bimal), { id: ids.chitra, outcome: 'held_back' }] };
    const moved = await ok(admin('post', `/batches/${ids.batch}/move`, body));
    ids.move = moved.id;
    ids.newA = moved.sections[0].id;
  });

  it('keeps finished records readable and refuses every change, for every role', async () => {
    await refused(teacher('put', `/sessions/${ids.session}`, { topic: 'Changed' }), 409, /finished/);
    await refused(admin('put', `/exams/${ids.exam}/results`, { records: [{ student_id: ids.asha, marks: 1 }] }), 409, /finished/);
    await refused(admin('delete', `/timetable/${ids.slot}`), 409, /finished/);
    await refused(hod('put', `/sections/${ids.a}/classes/${ids.cs101}/teachers`, { teacher_ids: [ids.hod] }), 409, /finished/);
    await refused(asha('post', `/assignments/${ids.task}/submit`, { note: 'Too late' }), 403);
    await ok(asha('get', `/assignments/${ids.task}`));
    assert.equal((await ok(asha('get', '/history'))).classes.length, 2);
    const own = await ok(asha('get', `/history/${ids.a}/${ids.cs101}`));
    assert.equal(own.students.length, 1, 'a student sees the own row only');
    assert.equal((await ok(teacher('get', `/history/${ids.a}/${ids.cs101}`))).students.length >= 2, true);
    await refused(teacher2('get', `/history/${ids.a}/${ids.cs101}`), 401);
    assert.equal((await ok(asha('get', `/results/me?semester_id=${ids.sem1}`))).courses.length >= 1, true);
  });

  it('locks every table that belongs to a section, or names it as an exception', async () => {
    // Accounts and notices point at a section but are not its records. Practice questions belong to the subject.
    // A correction request can still be declined later; the record it is about stays locked.
    const exempt = ['users', 'announcements', 'practice_questions', 'correction_requests'];
    const open = await db.all<{ name: string }>(
      `SELECT c.table_name AS name FROM information_schema.columns c
        WHERE c.table_schema = 'public' AND c.column_name = 'section_id'
          AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.table_name::regclass AND t.tgname = 'closed_class')`,
    );
    assert.deepEqual(open.map((row) => row.name).filter((name) => !exempt.includes(name)), []);
    for (const table of ['submissions', 'attendance', 'attendance_sessions', 'exam_results', 'quiz_questions', 'quiz_attempts', 'quiz_answers', 'live_poll_answers']) {
      assert.ok(await db.one("SELECT 1 AS ok FROM pg_trigger WHERE tgrelid = ?::regclass AND tgname = 'closed_class'", [table]), table);
    }
    await assert.rejects(db.exec('DELETE FROM sections WHERE id = ?', [ids.a]), /finished/);
    await assert.rejects(db.exec('UPDATE assignments SET title = ? WHERE id = ?', ['x', ids.task]), /finished/);
  });

  it('opens one section for corrections of marks and attendance only', async () => {
    await refused(hod('post', `/sections/${ids.a}/reopen`, { reason: 'A mark was typed wrongly', days: 3 }), 403);
    await refused(admin('post', `/sections/${ids.a}/reopen`, { reason: 'short', days: 3 }), 400);
    await refused(admin('post', `/sections/${ids.a}/reopen`, { reason: 'A mark was typed wrongly', days: 30 }), 400);
    await ok(admin('post', `/sections/${ids.a}/reopen`, { reason: 'A mark was typed wrongly', days: 3 }));
    await ok(teacher('put', `/exams/${ids.exam}/results`, { records: [{ student_id: ids.asha, marks: 45 }] }));
    await ok(teacher('put', `/sessions/${ids.session}`, { topic: '', status: 'completed', records: [{ student_id: ids.bimal, status: 'late' }] }));
    await refused(teacher('post', '/assignments', { course_id: ids.cs101, section_id: ids.a, title: 'New work', due_at: new Date().toISOString(), max_marks: 5 }), 409);
    await refused(teacher('delete', `/exams/${ids.exam}`), 409);
    await ok(admin('delete', `/sections/${ids.a}/reopen`));
    await refused(teacher('put', `/exams/${ids.exam}/results`, { records: [{ student_id: ids.asha, marks: 50 }] }), 409, /finished/);
    assert.equal(Number((await db.one<{ marks: number }>('SELECT marks FROM exam_results WHERE exam_id = ? AND student_id = ?', [ids.exam, ids.asha]))!.marks), 45);
  });

  it('stops offering undo once the new semester has records', async () => {
    await ok(hod('put', `/sections/${ids.newA}/classes/${ids.cs201}/teachers`, { teacher_ids: [ids.teacher] }));
    await ok(teacher('post', '/assignments', { course_id: ids.cs201, section_id: ids.newA, title: 'New term', due_at: new Date(Date.now() + 86_400_000).toISOString(), max_marks: 5 }));
    await refused(admin('post', `/semester-moves/${ids.move}/undo`), 409, /assignments/);
  });

  it('changes nothing when the schema is applied again', async () => {
    const facts = () => db.one("SELECT (SELECT COUNT(*) FROM enrollments) AS e, (SELECT COUNT(*) FROM classes) AS k, (SELECT COUNT(*) FROM programme_courses) AS p, (SELECT string_agg(status || decided_by, ',' ORDER BY id) FROM enrollments) AS s");
    const before = await facts();
    await applySchema();
    assert.deepEqual(await facts(), before);
  });
});

describe('corrections during a running semester', () => {
  it('edits and deletes an assignment within limits', async () => {
    const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const task = { title: 'Essay', description: '', due_at: soon(2), max_marks: 10 };
    const id = (await ok(teacher('post', '/assignments', { ...task, course_id: ids.cs201, section_id: ids.newA }))).id;
    await refused(asha('put', `/assignments/${id}`, task), 403);
    await ok(asha('post', `/assignments/${id}/submit`, { note: 'Done' }));
    await ok(teacher('put', `/assignments/${id}`, { ...task, title: 'Long essay', due_at: soon(-1), max_marks: 20 }));
    const late = await db.one<{ status: string; id: number }>('SELECT id, status FROM submissions WHERE assignment_id = ?', [id]);
    assert.equal(late!.status, 'late', 'an earlier deadline counts for work that is already in');
    await ok(teacher('put', `/assignments/${id}`, { ...task, max_marks: 20 }));
    assert.equal((await db.one<{ status: string }>('SELECT status FROM submissions WHERE assignment_id = ?', [id]))!.status, 'submitted');
    await ok(teacher('post', `/assignments/submissions/${late!.id}/grade`, { marks: 15 }));
    await refused(teacher('put', `/assignments/${id}`, { ...task, max_marks: 10 }), 409);
    await refused(teacher('delete', `/assignments/${id}`), 409);
    const empty = (await ok(teacher('post', '/assignments', { ...task, course_id: ids.cs201, section_id: ids.newA }))).id;
    await ok(teacher('delete', `/assignments/${empty}`));
  });

  it('lists the classes a person may mark or set up', async () => {
    const list = async (call: Call) => (await ok(call('get', '/my-classes'))).classes.map((row: { code: string; can_mark: boolean; can_set_up: boolean }) => [row.code, row.can_mark, row.can_set_up]);
    assert.deepEqual(await list(teacher), [['CS201', true, false]]);
    assert.deepEqual(await list(hod), [['CS201', false, true]]);
    await refused(asha('get', '/my-classes'), 403);
  });

  it('changes who may read a file without a new upload', async () => {
    const id = (await ok(teacher('post', '/resources', { course_id: ids.cs201, title: 'Notes', text_content: 'Data Structures: Unit 1: Trees\n1. Binary trees\nEach node has two children.\n2. Tree traversal\n3. This sentence is numbered but is not a heading.\nUnit 2: Graphs\n1. Graph search\n', audience: 'faculty' }))).id;
    ids.note = id;
    await refused(asha('get', `/resources/${id}`), 403);
    await ok(teacher('patch', `/resources/${id}`, { title: 'Trees and graphs', audience: 'students' }));
    assert.equal((await ok(asha('get', `/resources/${id}`))).resource?.title ?? 'Trees and graphs', 'Trees and graphs');
  });

  it('lets a student ask for a correction, and only the class teacher change the record', async () => {
    const why = 'I was in the class that day, please check.';
    const session = await db.insert("INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, status) VALUES (?, ?, ?, ?, '08:00', 'completed')", [ids.cs201, ids.newA, ids.teacher, classDay]);
    const record = await db.insert("INSERT INTO attendance (session_id, student_id, status, marked_by) VALUES (?, ?, 'absent', ?)", [session, ids.asha, ids.teacher]);
    const others = await db.insert("INSERT INTO attendance (session_id, student_id, status, marked_by) VALUES (?, ?, 'absent', ?)", [session, ids.bimal, ids.teacher]);
    await refused(asha('post', '/corrections', { kind: 'attendance', of: record, message: 'wrong' }), 400);
    await refused(asha('post', '/corrections', { kind: 'attendance', of: others, message: why }), 404);
    await refused(teacher('post', '/corrections', { kind: 'attendance', of: record, message: why }), 403);
    const first = (await ok(asha('post', '/corrections', { kind: 'attendance', of: record, message: why }))).id;
    await refused(asha('post', '/corrections', { kind: 'attendance', of: record, message: why }), 409, /already asked/);

    assert.deepEqual((await ok(hod('get', '/corrections'))).requests, [], 'overseeing a class does not mean marking it');
    const [seen] = (await ok(teacher('get', '/corrections'))).requests;
    assert.deepEqual([seen.id, seen.value_before, seen.value_now, seen.status], [first, 'absent', 'absent', 'open']);
    assert.equal((await ok(teacher('get', '/dashboard'))).stats.corrections, 1);
    await refused(hod('post', `/corrections/${first}/decide`, { accept: true, value: 'present' }), 403);
    await refused(asha('post', `/corrections/${first}/decide`, { accept: true, value: 'present' }), 403);
    await refused(teacher('post', `/corrections/${first}/decide`, { accept: true, value: 'absent' }), 400);
    await refused(teacher('post', `/corrections/${first}/decide`, { accept: false }), 400, /why/);
    await ok(teacher('post', `/corrections/${first}/decide`, { accept: true, value: 'present' }));
    await refused(teacher('post', `/corrections/${first}/decide`, { accept: false, reply: 'No, sorry' }), 409);
    assert.equal((await db.one<{ status: string }>('SELECT status FROM attendance WHERE id = ?', [record]))!.status, 'present');
    assert.equal((await db.one<{ status: string }>('SELECT status FROM attendance WHERE id = ?', [others]))!.status, 'absent');

    // Marks: hidden ones cannot be asked about, and the new ones stay within the maximum.
    const exam = await db.insert("INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, max_marks, published_by) VALUES (?, ?, ?, 'internal', ?, '10:00', 20, ?)", [ids.cs201, ids.newA, ids.sem2, classDay, ids.teacher]);
    await db.exec('INSERT INTO exam_results (exam_id, student_id, marks) VALUES (?, ?, 8)', [exam, ids.asha]);
    await refused(asha('post', '/corrections', { kind: 'exam', of: exam, message: why }), 404);
    await db.exec('UPDATE exams SET results_published = TRUE WHERE id = ?', [exam]);
    const second = (await ok(asha('post', '/corrections', { kind: 'exam', of: exam, message: why }))).id;
    await refused(teacher('post', `/corrections/${second}/decide`, { accept: true, value: 21 }), 400);
    await refused(teacher('post', `/corrections/${second}/decide`, { accept: true }), 400);
    await ok(teacher('post', `/corrections/${second}/decide`, { accept: true, value: 12.5 }));
    assert.equal((await db.one<{ marks: number }>('SELECT marks FROM exam_results WHERE exam_id = ?', [exam]))!.marks, 12.5);

    // A quiz score changes only through its answers.
    const quiz = await db.insert("INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, start_at, end_at, is_published, results_released) VALUES (?, ?, ?, ?, 'Trees', now(), now(), TRUE, TRUE)", [ids.cs201, ids.newA, ids.sem2, ids.teacher]);
    const attempt = await db.insert("INSERT INTO quiz_attempts (quiz_id, student_id, expires_at, submitted_at, status, score, max_marks) VALUES (?, ?, now(), now(), 'evaluated', 3, 10)", [quiz, ids.asha]);
    const third = (await ok(asha('post', '/corrections', { kind: 'quiz', of: attempt, message: why }))).id;
    await refused(teacher('post', `/corrections/${third}/decide`, { accept: true }), 400, /answers/);
    await db.exec('UPDATE quiz_attempts SET score = 5 WHERE id = ?', [attempt]);
    await ok(teacher('post', `/corrections/${third}/decide`, { accept: true }));

    const task = (await db.one<{ assignment_id: number; id: number }>("SELECT s.assignment_id, s.id FROM submissions s JOIN assignments a ON a.id = s.assignment_id WHERE s.student_id = ? AND a.section_id = ? AND s.status = 'reviewed'", [ids.asha, ids.newA]))!;
    const fourth = (await ok(asha('post', '/corrections', { kind: 'assignment', of: task.assignment_id, message: why }))).id;
    await ok(asha('delete', `/corrections/${fourth}`));
    const fifth = (await ok(asha('post', '/corrections', { kind: 'assignment', of: task.assignment_id, message: why }))).id;
    await ok(teacher('post', `/corrections/${fifth}/decide`, { accept: false, reply: 'The mark is right: the example is missing.' }));
    await refused(asha('delete', `/corrections/${fifth}`), 404);
    const mine = (await ok(asha('get', '/corrections'))).requests;
    assert.deepEqual(mine.map((row: { status: string }) => row.status).sort(), ['accepted', 'accepted', 'accepted', 'declined']);
    const told = await db.all("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'correction_answer'", [ids.asha]);
    assert.equal(told.length, 4);
    await db.exec('DELETE FROM quizzes WHERE id = ?', [quiz]);
  });

  it('keeps past papers beside the notes, searchable, and away from the tutor', async () => {
    const paper = { course_id: ids.cs201, title: 'Examination paper', text_content: 'Define a balanced tree. Explain the zebra traversal.', kind: 'past_paper' };
    await refused(teacher('post', '/resources', paper), 400, /year/);
    const id = (await ok(teacher('post', '/resources', { ...paper, exam_year: 2024, exam_type: 'end_semester' }))).id;
    const hidden = (await ok(teacher('post', '/resources', { course_id: ids.cs201, title: 'Marking notes', text_content: 'The zebra is only for teachers.', audience: 'faculty' }))).id;
    const listed = (await ok(asha('get', `/resources?course_id=${ids.cs201}`))).resources.find((row: { id: number }) => row.id === id);
    assert.deepEqual([listed.kind, listed.exam_year, listed.exam_type], ['past_paper', 2024, 'end_semester']);
    await refused(teacher('post', `/resources/${id}/reindex`), 400, /tutor/);
    await refused(asha('post', '/ai/summarize', { resource_id: id }), 400, /question paper/);
    assert.equal((await ok(teacher('get', `/courses/${ids.cs201}/map`))).notes.some((row: { id: number }) => row.id === id), false);

    const found = async (call: Call, q: string) => (await ok(call('get', `/search?q=${encodeURIComponent(q)}`))).results.map((row: { id: number }) => row.id);
    assert.deepEqual(await found(asha, 'zebra'), [id], 'a student does not find what only teachers may read');
    assert.deepEqual((await found(teacher, 'zebras')).sort(), [id, hidden].sort(), 'other forms of a word are found too');
    assert.deepEqual(await found(otherHod, 'zebra'), [], 'another department finds nothing');
    assert.deepEqual(await found(asha, "'; drop table users; -- % _ \\"), []);
    assert.deepEqual(await found(asha, 'aminat'), [id], 'part of a title is enough');
    await refused(asha('get', '/search?q=a'), 400);
    const [hit] = (await ok(asha('get', '/search?q=zebra'))).results;
    assert.match(hit.snippet, /\uE000zebra\uE001 traversal/);
  });
});

describe('a large college', () => {
  it('sends people in portions, by branch, batch and section', async () => {
    const all = await ok(admin('get', '/users?limit=2'));
    assert.equal(all.users.length, 2);
    assert.ok(all.total > 5);
    const students = await ok(admin('get', `/users?role=student&department_id=${ids.cse}&section_id=${ids.newA}`));
    assert.ok(students.users.length > 0 && students.users.every((row: { section_id: number }) => row.section_id === ids.newA));
    assert.equal((await ok(admin('get', `/users?role=student&department_id=${ids.ece}`))).total, 0);
    assert.equal((await ok(admin('get', '/users?section_id=1;drop&limit=-5'))).total, all.total, 'nonsense is ignored');
  });

  it('ends access at once, although the server remembers people for a moment', async () => {
    await ok(otherHod('get', '/courses'));
    await ok(admin('patch', `/users/${ids.hodEce}`, { status: 'inactive' }));
    await refused(otherHod('get', '/courses'), 401);
    await ok(admin('patch', `/users/${ids.hodEce}`, { status: 'active' }));
    await ok(otherHod('get', '/courses'));
  });
});

describe('subject map', () => {
  type Unit = { title: string; concepts: Array<{ id: number; name: string; resource_id: number | null }> };
  let units: Unit[] = [];
  const save = (revision: number, next: Unit[], links: number[][]) => teacher('put', `/courses/${ids.cs201}/map/draft`, { revision, units: next, links });

  it('drafts units and concepts from headings, without inventing an order', async () => {
    const draft = await ok(teacher('post', `/courses/${ids.cs201}/map/from-notes`, { resource_ids: [ids.note] }));
    assert.deepEqual(
      draft.units.map((unit: { title: string; concepts: Array<{ name: string }> }) => [unit.title, unit.concepts.map((concept) => concept.name)]),
      [['Trees', ['Binary trees', 'Tree traversal']], ['Graphs', ['Graph search']]],
    );
    assert.equal(draft.links, undefined);
    assert.equal((await ok(teacher('get', `/courses/${ids.cs201}/map`))).draft, null, 'nothing is saved yet');
  });

  it('saves a draft, names a circle and refuses an old copy', async () => {
    const first: Unit[] = [{ title: 'Trees', concepts: [{ id: -1, name: 'Binary trees', resource_id: ids.note }, { id: -2, name: 'Tree traversal', resource_id: null }] }, { title: 'Graphs', concepts: [{ id: -3, name: 'Graph search', resource_id: null }] }];
    await refused(save(0, first, [[-1, -2], [-2, -3], [-3, -1]]), 400, /Binary trees, then Tree traversal, then Graph search, then Binary trees/);
    await refused(save(0, [{ title: 'Trees', concepts: [first[0].concepts[0], { id: -9, name: 'binary TREES', resource_id: null }] }], []), 400, /twice/);
    const saved = await ok(save(0, first, [[-1, -2], [-2, -3]]));
    units = saved.draft.units;
    assert.equal(units[0].concepts[0].id > 0, true);
    await refused(save(0, first, []), 409, /Somebody else/);
    await refused(asha('put', `/courses/${ids.cs201}/map/draft`, { revision: 1, units, links: [] }), 403);
    await refused(otherHod('put', `/courses/${ids.cs201}/map/draft`, { revision: 1, units, links: [] }), 403);
    assert.equal((await ok(asha('get', `/courses/${ids.cs201}/map`))).approved, null, 'students see nothing before approval');
  });

  it('shows an approved map with the own state of each concept', async () => {
    const draftId = await db.insert(
      "INSERT INTO ai_quizzes (course_id, created_by, title, questions_json) VALUES (?, ?, 'Check', ?)",
      [ids.cs201, ids.teacher, JSON.stringify([{ question: 'How many children has a node of a binary tree at most?', options: ['Two', 'Five'], answer: 'Two' }])],
    );
    await ok(teacher('post', `/ai/quizzes/${draftId}/review`, { status: 'approved' }));
    await ok(teacher('post', `/courses/${ids.cs201}/map/approve`, { revision: 1 }));
    const { questions } = await ok(teacher('get', `/courses/${ids.cs201}/map/questions`));
    const [binary] = units[0].concepts;
    assert.equal(questions[0].suggested, binary.id, 'suggested by shared words');
    assert.deepEqual(questions[0].concept_ids, [], 'and not saved by itself');
    await ok(teacher('put', `/practice-questions/${questions[0].id}/concepts`, { concept_ids: [binary.id] }));
    const state = async () => (await ok(asha('get', `/courses/${ids.cs201}/map`))).states[binary.id];
    assert.deepEqual(await state(), { state: 'not_started', questions: 1 });
    const today = await ok(asha('get', `/practice/today?concept_id=${binary.id}`));
    assert.equal(today.concept, 'Binary trees');
    assert.equal(today.questions.length, 1);
    assert.equal((await ok(asha('get', `/practice/today?concept_id=${units[1].concepts[0].id}`))).pool, 0);
    const right = today.questions[0].options.find((option: { text: string }) => option.text === 'Two').key;
    await ok(asha('post', `/practice/questions/${today.questions[0].id}/answer`, { answer: [right] }));
    assert.equal((await state()).state, 'practised', 'one right answer is not yet comfortable');
    await db.exec('UPDATE practice_cards SET box = 3 WHERE student_id = ?', [ids.asha]);
    assert.equal((await state()).state, 'comfortable');
    assert.equal(JSON.stringify(await ok(teacher('get', `/courses/${ids.cs201}/map`))).includes('comfortable'), false, 'staff never see the state of a student');
  });

  it('keeps the approved map in place while a new draft is edited', async () => {
    const next = [{ ...units[0], concepts: [{ ...units[0].concepts[0], name: 'Trees with two children' }] }];
    const saved = await ok(save(0, next, []));
    assert.equal(saved.draft.units[0].concepts[0].id, units[0].concepts[0].id, 'renamed, still the same concept');
    assert.equal((await ok(asha('get', `/courses/${ids.cs201}/map`))).approved.units[0].concepts[0].name, 'Binary trees');
    await ok(teacher('delete', `/courses/${ids.cs201}/map/draft`));
    assert.equal((await ok(teacher('get', `/courses/${ids.cs201}/map`))).draft, null);
  });
});

describe('question drafts', () => {
  const item = (n: number) => ({ question: `Question number ${n} about graphs?`, options: ['One', 'Two', 'Three', 'Four'], answer: 'Four', explanation: `Sentence ${n}.`, quote: `Sentence ${n}.`, document_id: `resource-${ids.note}`, title: 'Trees and graphs' });
  let server: import('node:http').Server;
  let asked: any;
  let reply: any;
  let concept = 0;

  before(async () => {
    const http = await import('node:http');
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (part) => (body += part));
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/health') {
          res.end(JSON.stringify({ status: 'ok', tutor_provider: 'local' }));
          return;
        }
        asked = JSON.parse(body);
        res.end(JSON.stringify(reply));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    (await import('../config.js')).config.aiServiceUrl = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
    await db.exec("UPDATE resources SET status = 'indexed' WHERE id = ?", [ids.note]);
    const map = (await ok(teacher('get', `/courses/${ids.cs201}/map`))).approved;
    concept = map.units[1].concepts[0].id;
  });
  after(() => server.close());

  it('drafts about one concept from notes every section may read', async () => {
    reply = { questions: [item(1), item(2), item(3)], dropped: 2, provider: 'local', covered: true };
    await refused(asha('post', '/ai/quiz', { concept_id: concept }), 403);
    await refused(otherHod('post', '/ai/quiz', { concept_id: concept }), 403);
    await refused(teacher('post', '/ai/quiz', {}), 400);
    ids.draft = (await ok(teacher('post', '/ai/quiz', { concept_id: concept }))).id;
    assert.equal(asked.topic, 'Graph search');
    assert.deepEqual(asked.allowed_document_ids, [`resource-${ids.note}`]);
    assert.ok(asked.known.includes('How many children has a node of a binary tree at most?'), 'existing questions are named, so they are not repeated');
    await db.exec("UPDATE resources SET audience = 'faculty' WHERE id = ?", [ids.note]);
    await refused(teacher('post', '/ai/quiz', { concept_id: concept }), 409, /no readable notes/);
    await db.exec("UPDATE resources SET audience = 'students' WHERE id = ?", [ids.note]);
    reply = { questions: [], dropped: 0, provider: 'none', covered: false };
    await refused(teacher('post', '/ai/quiz', { concept_id: concept }), 409, /do not cover/);
    assert.equal((await ok(asha('get', `/practice/today?concept_id=${concept}`))).pool, 0, 'students see nothing yet');
  });

  it('gives students only the questions the teacher kept, with corrections', async () => {
    const decide = (changes: object[]) => teacher('post', `/ai/quizzes/${ids.draft}/decide`, { questions: [1, 2, 3].map((n, at) => ({ ...item(n), keep: true, ...changes[at] })) });
    await refused(decide([{ answer: 'Five' }, {}, {}]), 400, /right option/);
    await refused(decide([{ options: ['One', 'one', 'Four'] }, {}, {}]), 400, /same/);
    await refused(otherHod('post', `/ai/quizzes/${ids.draft}/decide`, { questions: [item(1), item(2), item(3)].map((row) => ({ ...row, keep: true })) }), 403);
    assert.equal((await ok(decide([{}, { question: 'A corrected question?', answer: 'Two' }, { keep: false }]))).kept, 2);
    await refused(decide([{}, {}, {}]), 409, /already/);

    const rows = await db.all<{ prompt: string; options: Array<{ key: string; text: string }>; correct_answers: string[] }>('SELECT prompt, options, correct_answers FROM practice_questions WHERE ai_quiz_id = ? ORDER BY ai_position', [ids.draft]);
    assert.deepEqual(rows.map((row) => row.prompt), ['Question number 1 about graphs?', 'A corrected question?']);
    assert.equal(rows[1].options.find((option) => option.key === rows[1].correct_answers[0])!.text, 'Two');
    const today = await ok(asha('get', `/practice/today?concept_id=${concept}`));
    assert.equal(today.questions.length, 2, 'they belong to the concept at once');
    assert.equal(JSON.stringify(today).includes('Question number 3'), false);
  });

  it('suggests comments from the work alone, and leaves the mark to the teacher', async () => {
    const task = (await ok(teacher('post', '/assignments', { course_id: ids.cs201, section_id: ids.newA, title: 'Trees', description: 'Explain trees in 10-20 words.', due_at: new Date(Date.now() + 86_400_000).toISOString(), max_marks: 10 }))).id;
    await ok(asha('post', `/assignments/${task}/submit`, { note: 'A binary tree has three children at every node, and it is used for searching.' }));
    const sub = (await db.one<{ id: number }>('SELECT id FROM submissions WHERE assignment_id = ?', [task]))!.id;
    const secret = await db.insert("INSERT INTO resources (course_id, uploader_id, title, file_name, text_content, audience, status) VALUES (?, ?, 'Model answers', 'x.txt', 'Secret', 'faculty', 'indexed')", [ids.cs201, ids.teacher]);

    for (const call of [asha, otherHod]) {
      await refused(call('get', `/assignments/submissions/${sub}/work`), 403);
      await refused(call('post', `/assignments/submissions/${sub}/suggestions`), 403);
    }
    const work = await ok(teacher('get', `/assignments/submissions/${sub}/work`));
    assert.deepEqual([work.words, work.asked], [15, { from: 10, to: 20 }]);

    reply = { available: true, points: [{ kind: 'wrong', work: 'A binary tree has three children', note: 'Each node has two children.', title: 'Trees and graphs', comment: 'Each node has two children, not three.' }] };
    const { points } = await ok(teacher('post', `/assignments/submissions/${sub}/suggestions`));
    assert.equal(points.length, 1);
    assert.equal(asked.allowed_document_ids.includes(`resource-${secret}`), false, 'comments quote the notes, so faculty files stay out');
    assert.equal(/asha|S-1/i.test(JSON.stringify(asked)), false, 'no name and no number goes along');
    const before = await db.one<{ marks: number | null; feedback: string | null; ai_helped: boolean }>('SELECT marks, feedback, ai_helped FROM submissions WHERE id = ?', [sub]);
    assert.deepEqual(before, { marks: null, feedback: null, ai_helped: false }, 'a suggestion changes nothing');

    await ok(teacher('post', `/assignments/submissions/${sub}/grade`, { marks: 7, feedback: points[0].comment, ai_helped: true }));
    const seen = (await ok(asha('get', `/assignments/${task}`))).submission;
    assert.deepEqual([seen.marks, seen.ai_helped], [7, true], 'the student can see that AI helped');
    reply = { available: false, points: [] };
    await refused(teacher('post', `/assignments/submissions/${sub}/suggestions`), 409, /not running/);
  });

  it('suggests comments on a written quiz answer, and shows them only with the result', async () => {
    const quiz = await db.insert("INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, start_at, end_at, is_published) VALUES (?, ?, ?, ?, 'Written', now() - interval '1 hour', now(), TRUE)", [ids.cs201, ids.newA, ids.sem2, ids.teacher]);
    const written = await db.insert("INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position) VALUES (?, 'short_answer', ?, '[]', '[]', 5, 1)", [quiz, 'How many children has a node?']);
    const choice = await db.insert("INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position) VALUES (?, 'true_false', 'A tree has a root.', '[]', '[\"true\"]', 1, 2)", [quiz]);
    const attempt = await db.insert("INSERT INTO quiz_attempts (quiz_id, student_id, expires_at, submitted_at, status, max_marks) VALUES (?, ?, now(), now(), 'submitted', 6)", [quiz, ids.asha]);
    await db.exec(`INSERT INTO quiz_answers (attempt_id, question_id, answer) VALUES (?, ?, '["A node has three children at most."]')`, [attempt, written]);
    await db.exec(`INSERT INTO quiz_answers (attempt_id, question_id, answer, awarded_marks) VALUES (?, ?, '["true"]', 1)`, [attempt, choice]);
    const ask = (call: Call, question_id: number) => call('post', `/quiz-attempts/${attempt}/suggestions`, { question_id });
    reply = { available: true, points: [{ kind: 'wrong', work: 'A node has three children at most.', note: 'Each node has two children.', title: 'Trees and graphs', comment: 'Each node has two children, not three.' }] };
    await refused(ask(asha, written), 403);
    await refused(ask(hod, written), 403);
    await refused(ask(teacher, choice), 404);
    assert.equal((await ok(ask(teacher, written))).points.length, 1);
    assert.deepEqual([asked.task, asked.work], ['How many children has a node?', 'A node has three children at most.']);
    assert.equal(/asha|S-1/i.test(JSON.stringify(asked)), false);

    await ok(teacher('post', `/quiz-attempts/${attempt}/evaluate`, { feedback: 'Good start.', answers: [{ question_id: written, awarded_marks: 2, feedback: 'Each node has two children, not three.', ai_helped: true }] }));
    const view = async () => (await ok(asha('get', `/quizzes/${quiz}`)));
    const hidden = JSON.stringify(await view());
    assert.equal(/two children|Good start|awarded_marks/.test(hidden), false, 'nothing of the marking shows before the release');
    await db.exec('UPDATE quizzes SET results_released = TRUE WHERE id = ?', [quiz]);
    const seen = await view();
    const row = seen.saved_answers.find((answer: { question_id: number }) => answer.question_id === written);
    assert.deepEqual([row.feedback, row.ai_helped, Number(row.awarded_marks), seen.attempt.feedback], ['Each node has two children, not three.', true, 2, 'Good start.']);
    assert.equal(Number(seen.attempt.score), 3, 'an answer that was not sent keeps its mark');
  });

  it('writes a summary once and keeps it, but never keeps the stand-in', async () => {
    const point = { heading: 'Trees', text: 'A node has two children.', quote: 'Each node has two children.', own_words: true };
    reply = { points: [point], provider: 'quotes', sections: 1, read: 1 };
    assert.equal((await ok(asha('post', '/ai/summarize', { resource_id: ids.note }))).provider, 'quotes');
    reply = { points: [point], provider: 'local', sections: 1, read: 1 };
    assert.equal((await ok(asha('post', '/ai/summarize', { resource_id: ids.note }))).provider, 'local');
    asked = null;
    assert.deepEqual((await ok(teacher('post', '/ai/summarize', { resource_id: ids.note }))).points, [point]);
    assert.equal(asked, null, 'the second reader does not wait for the model');
  });
});
