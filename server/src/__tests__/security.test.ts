import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';

// Attacks that worked once. Each one has to keep failing.
const base = new URL(process.env.DATABASE_URL ?? 'postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn');
const admin = new URL(base);
admin.pathname = '/postgres';
const name = `smartlearn_security_${process.pid}_${Date.now()}`;
base.pathname = `/${name}`;
process.env.DATABASE_URL = base.toString();
process.env.JWT_SECRET = 'test-secret';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartlearn-security-'));

const PASSWORD = 'Passw0rd!';
type Send = (method: 'get' | 'post' | 'put' | 'patch', route: string, body?: object) => Promise<{ status: number; body: any; text: string }>;
let db: typeof import('../db.js').db;
let close: () => Promise<void>;
let http: any;
const ids: Record<string, number> = {};
const tokens: Record<string, string> = {};
const as = (who: string): Send => (method, route, body) => {
  const call = http[method](`/api${route}`).set('authorization', `Bearer ${tokens[who]}`);
  return body ? call.send(body) : call;
};
const signIn = (email: string, password: string) => http.post('/api/auth/login').send({ email, password });

async function sql(url: URL, text: string) {
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  await client.query(text);
  await client.end();
}

/** Small on the disk, large once it is unfolded. */
function heavyPdf(words: number): Buffer {
  const stream = zlib.deflateSync(Buffer.from(`BT /F1 1 Tf ${'(a) Tj '.repeat(words)}ET`));
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/Resources<</Font<</F1 5 0 R>>>>/MediaBox[0 0 9 9]/Contents 4 0 R>>endobj\n'),
    Buffer.from(`4 0 obj<</Length ${stream.length}/Filter/FlateDecode>>stream\n`),
    stream,
    Buffer.from('\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>'),
  ]);
}

before(async () => {
  await sql(admin, `CREATE DATABASE ${name}`);
  const module = await import('../db.js');
  db = module.db;
  close = module.closePool;
  const app = await (await import('../app.js')).createApp();
  http = (await import('supertest')).default(app);
  const { hashPassword } = await import('../auth.js');
  const hash = hashPassword(PASSWORD);
  const add = (table: string, row: Record<string, unknown>) =>
    db.insert(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));
  const department_id = await add('departments', { code: 'CSE', name: 'Computing' });
  const programme_id = await add('programmes', { code: 'B', name: 'B.Tech', department_id });
  const batch_id = await add('batches', { name: '26', programme_id, start_year: 2026, end_year: 2030 });
  const semester_id = await add('semesters', { number: 1, academic_year: '2026-27' });
  const section_id = await add('sections', { name: 'A', programme_id, batch_id, semester_id });
  const course_id = await add('courses', { code: 'CS1', title: 'Logic', department_id, semester_number: 1 });
  for (const [who, role] of [['student', 'student'], ['mate', 'student'], ['teacher', 'teacher']]) {
    ids[who] = await add('users', { full_name: who === 'student' ? '=1+2' : who, email: `${who}@s.edu`, institutional_id: who, password_hash: hash, role, department_id });
    if (role === 'student') await add('enrollments', { student_id: ids[who], course_id, section_id, semester_id });
  }
  await add('faculty_courses', { teacher_id: ids.teacher, course_id, section_id, semester_id });
  Object.assign(ids, { course_id, section_id, semester_id });
  ids.task = await add('assignments', { course_id, section_id, teacher_id: ids.teacher, title: 'Essay', due_at: new Date(Date.now() + 1e8).toISOString() });
  for (const who of ['student', 'mate', 'teacher']) tokens[who] = (await signIn(`${who}@s.edu`, PASSWORD)).body.token;
});

after(async () => {
  await close?.();
  await sql(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  fs.rmSync(process.env.UPLOAD_DIR!, { recursive: true, force: true });
});

describe('guessing passwords', () => {
  it('counts guesses that arrive at the same moment', async () => {
    const all = await Promise.all(Array.from({ length: 30 }, (_, at) => signIn('mate@s.edu', `guess ${at}`)));
    assert.equal(all.filter((res) => res.status === 401).length, 8);
    assert.equal(all.filter((res) => res.status === 429).length, 22);
    // The log is written just after the answer.
    let seen = 0;
    for (let at = 0; at < 50 && seen < 8; at += 1) {
      await new Promise((done) => setTimeout(done, 50));
      seen = (await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'login_failed' AND target_id = ?", [String(ids.mate)]))!.n;
    }
    assert.equal(seen, 8, 'an administrator can see it');
  });

  it('does not let one device lock out somebody else', async () => {
    const { beginAttempt, endAttempt, LIMITS } = await import('../services/loginGuard.js');
    const guess = (account: string, address: string, right = false) => {
      const wait = beginAttempt(account, address);
      if (!wait) endAttempt(account, address, right);
      return wait;
    };
    for (let at = 0; at < 100; at += 1) guess('victim', 'phone of the attacker');
    assert.equal(guess('victim', 'phone of the victim', true), 0);
    // Many devices together still meet a limit, and so does one device that tries many accounts.
    let checked = 0;
    for (let at = 0; at < 500; at += 1) if (!guess('target', `device ${at}`)) checked += 1;
    assert.equal(checked, LIMITS.account);
    checked = 0;
    for (let at = 0; at < 500; at += 1) if (!guess(`person ${at}`, 'one device')) checked += 1;
    assert.equal(checked, LIMITS.address);
    // A few hundred people signing in at the same moment from one address are no attack.
    for (let at = 0; at < 900; at += 1) assert.equal(beginAttempt(`class ${at}`, 'college'), 0);
    for (let at = 0; at < 900; at += 1) endAttempt(`class ${at}`, 'college', true);
    assert.equal(guess('one more', 'college'), 0);
  });

  it('answers others while a class signs in', async () => {
    let worst = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      worst = Math.max(worst, performance.now() - last);
      last = performance.now();
    }, 5);
    const all = await Promise.all(Array.from({ length: 40 }, () => signIn('student@s.edu', PASSWORD)));
    clearInterval(beat);
    assert.ok(all.filter((res) => res.status === 200).length >= 8);
    assert.ok(worst < 250, `the server stood still for ${Math.round(worst)} ms`);
  });

  it('checks a password also when the account does not exist', async () => {
    const time = async (email: string) => {
      const started = performance.now();
      await signIn(email, 'wrong');
      return performance.now() - started;
    };
    await time('nobody0@s.edu');
    const unknown = [await time('nobody1@s.edu'), await time('nobody2@s.edu'), await time('nobody3@s.edu')].sort((a, b) => a - b)[1];
    assert.ok(unknown > 20, `an answer after ${Math.round(unknown)} ms gives away that there is no account`);
  });

  it('limits guesses of the present password in an open session', async () => {
    const all = [];
    for (let at = 0; at < 10; at += 1) all.push((await as('teacher')('post', '/auth/change-password', { current_password: `g${at}`, new_password: 'attack attack' })).status);
    assert.deepEqual([all.filter((status) => status === 400).length, all.at(-1)], [8, 429]);
  });
});

describe('files', () => {
  const kept = () => fs.readdirSync(process.env.UPLOAD_DIR!).length;
  const send = (route: string, who: string, file: Buffer, title: string) => http.post(`/api${route}`).set('authorization', `Bearer ${tokens[who]}`).attach('file', file, title);

  it('keeps nothing of a refused upload, and one file for each hand-in', async () => {
    assert.equal((await send('/assignments/9999/submit', 'student', Buffer.from('text'), 'a.txt')).status, 404);
    assert.equal((await send('/resources', 'teacher', Buffer.from('text'), 'a.txt')).status, 400);
    await new Promise((done) => setTimeout(done, 100));
    assert.equal(kept(), 0);
    for (let at = 0; at < 3; at += 1) assert.ok((await send(`/assignments/${ids.task}/submit`, 'student', Buffer.from(`text ${at}`), 'a.txt')).status < 300);
    assert.equal(kept(), 1);
    assert.equal((await as('student')('post', `/assignments/${ids.task}/submit`, { note: ['a', { b: 1 }] })).status, 400);
  });

  it('says in plain words that a PDF is broken', async () => {
    const res = await http.post('/api/resources').set('authorization', `Bearer ${tokens.teacher}`).field('course_id', String(ids.course_id)).field('title', 'Notes').attach('file', Buffer.from('no pdf'), 'a.pdf');
    assert.deepEqual([res.status, res.body.error], [400, 'Could not read the file: it is damaged, locked with a password, or not a PDF']);
  });

  it('answers others while a heavy PDF is read', async () => {
    const id = (await send(`/assignments/${ids.task}/submit`, 'mate', heavyPdf(1_500_000), 'essay.pdf')).body.id;
    let worst = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      worst = Math.max(worst, performance.now() - last);
      last = performance.now();
    }, 20);
    const work = await as('teacher')('get', `/assignments/submissions/${id}/work`);
    clearInterval(beat);
    assert.equal(work.status, 200);
    assert.ok(worst < 600, `the server stood still for ${Math.round(worst)} ms`);
  });
});

describe('quizzes', () => {
  it('gives no hints while another attempt is left', async () => {
    const quiz = await db.insert("INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, start_at, end_at, is_published, max_attempts, result_visibility, total_marks) VALUES (?, ?, ?, ?, 'Q', now(), now() + interval '1 hour', TRUE, 2, 'immediate', 1)", [ids.course_id, ids.section_id, ids.semester_id, ids.teacher]);
    const question = await db.insert(`INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position) VALUES (?, 'true_false', 'True', '[]', '["true"]', 1, 1)`, [quiz]);
    const student = as('student');
    const take = async () => {
      const id = (await student('post', `/quizzes/${quiz}/attempts`, {})).body.attempt.id;
      await student('put', `/quiz-attempts/${id}`, { answers: [{ question_id: question, answer: ['true'] }] });
      await student('post', `/quiz-attempts/${id}/submit`, {});
      assert.equal((await student('put', `/quiz-attempts/${id}`, { answers: [{ question_id: question, answer: ['false'] }] })).status, 409);
      const [page, attempt] = [await student('get', `/quizzes/${quiz}`), await student('get', `/quiz-attempts/${id}`)];
      return [page.body.questions[0].correct_answers ?? null, page.body.saved_answers[0].awarded_marks ?? null, attempt.body.answers[0].is_correct];
    };
    assert.deepEqual(await take(), [null, null, null]);
    assert.deepEqual(await take(), [['true'], 1, true]);
  });
});

describe('strange input', () => {
  it('is refused, not a server error', async () => {
    const student = as('student');
    for (const route of ['/courses/99999999999', '/assignments/submissions/2147483648/file', '/search?q=a%00b', '/attendance/me/records?course_id=99999999999', '/practice/today?course_id=1.5']) {
      assert.equal((await student('get', route)).status, 400, route);
    }
    assert.equal((await student('patch', '/users/me', { address: 'a\0b' })).status, 400);
  });

  it('cannot become a formula in an exported table', async () => {
    const { text } = await as('teacher')('get', `/reports/course-report?course_id=${ids.course_id}`);
    assert.match(text, /student,'=1\+2,/);
  });
});

it('the security rules let the page load its own fonts, and nothing from elsewhere', async () => {
  const rules = String((await http.get('/api/health')).headers['content-security-policy']);
  // The build puts small fonts into the style sheet itself.
  assert.match(rules, /font-src 'self' data:/);
  assert.match(rules, /default-src 'self'/);
  assert.doesNotMatch(rules, /https?:|script-src|unsafe-eval|\*/);
});

it('nobody keeps the AI busy alone', async () => {
  const { withAi } = await import('../services/aiLimit.js');
  let free = () => {};
  const wait = new Promise<void>((done) => (free = done));
  const running = [withAi(1, () => wait), withAi(1, () => wait)];
  await assert.rejects(withAi(1, async () => 1), /still running/);
  assert.equal(await withAi(2, async () => 'served'), 'served');
  free();
  await Promise.all(running);
  for (let at = 0; at < 38; at += 1) await withAi(1, async () => 1);
  await assert.rejects(withAi(1, async () => 1), /few minutes/);
});
