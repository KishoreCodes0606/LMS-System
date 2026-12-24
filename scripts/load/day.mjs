// A day of the whole college of college.sql, pressed into about four minutes. Only for a throwaway database.
//   node scripts/load/day.mjs [address] [students]
import http from 'node:http';
import { setMaxListeners } from 'node:events';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4199');
const N = Number(process.argv[3] ?? 4000);
const SIGN_IN = 90_000;
const CHECK_IN = 40_000;
const agent = new http.Agent({ keepAlive: true, maxSockets: 1500 });
setMaxListeners(0);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let phase = 'prepare';
const seen = new Map();
const failed = new Map();
const perSecond = new Map();

function send(name, method, path, token, body) {
  const started = performance.now();
  const data = body === undefined ? undefined : JSON.stringify(body);
  const key = `${phase} | ${name}`;
  return new Promise((done) => {
    const finish = (status, text) => {
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push(performance.now() - started);
      const second = `${phase} ${Math.floor(performance.now() / 1000)}`;
      perSecond.set(second, (perSecond.get(second) ?? 0) + 1);
      if (status >= 400 || !status) failed.set(`${key} | ${status} ${text.slice(0, 110)}`, (failed.get(`${key} | ${status} ${text.slice(0, 110)}`) ?? 0) + 1);
      let parsed = {};
      try { parsed = JSON.parse(text); } catch { /* no body */ }
      done({ status, body: parsed });
    };
    const req = http.request({ host: base.hostname, port: base.port, method, path: `/api${path}`, agent, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let text = '';
      res.on('data', (part) => (text += part));
      res.on('end', () => finish(res.statusCode, text));
    });
    req.on('error', (error) => finish(0, error.message));
    req.end(data);
  });
}

const students = Array.from({ length: N }, (_, at) => ({ email: `s${1 + (at % 20)}-${1 + Math.floor(at / 20)}@college.test`, batch: 1 + (at % 20), name: String.fromCharCode(65 + ((1 + Math.floor(at / 20)) % 3)) }));
const admin = (await send('admin', 'POST', '/auth/login', null, { email: 'admin@college.test', password: 'Passw0rd!' })).body.token;
const sections = (await send('admin', 'GET', '/catalog', admin)).body.sections.filter((row) => !row.closed_at);
const classes = (await send('admin', 'GET', '/my-classes', admin)).body.classes;
for (const me of students) me.section = sections.find((row) => row.batch_id === me.batch && row.name === me.name).id;
const classOf = (section) => classes.find((row) => row.section_id === section);

phase = `1 everybody signs in within ${SIGN_IN / 1000} s and keeps the first page open`;
let open = true;
const pages = [];
await Promise.all(students.map(async (me) => {
  await sleep(Math.random() * SIGN_IN);
  me.token = (await send('sign in', 'POST', '/auth/login', null, { email: me.email, password: 'Passw0rd!' })).body.token;
  await send('/auth/me', 'GET', '/auth/me', me.token);
  await Promise.all(['/settings', '/dashboard', '/notifications/summary', '/practice/today'].map((path) => send(path, 'GET', path, me.token)));
  pages.push((async () => { while (open) { await send('/polls/live', 'GET', '/polls/live', me.token); await sleep(Number(process.env.POLL ?? 15_000)); } })());
}));

phase = 'prepare';
const day = new Date(Date.now() - 864e5 * (400 + Math.floor(Math.random() * 3000))).toISOString().slice(0, 10);
for (const section of sections) {
  const { course_id } = classOf(section.id);
  const lesson = (await send('admin', 'POST', '/sessions', admin, { course_id, section_id: section.id, session_date: day, start_time: '09:00' })).body.id;
  section.qr = (await send('admin', 'POST', '/attendance-sessions', admin, { class_session_id: lesson, duration_minutes: 30 })).body;
}
phase = `2 all ${sections.length} sections check in within ${CHECK_IN / 1000} s, first pages still open`;
let checking = true;
const teachers = sections.map(async (section) => { while (checking) { await send('teacher screen', 'GET', `/attendance-sessions/${section.qr.session.id}`, admin); await sleep(5000); } });
await Promise.all(students.map(async (me) => {
  await sleep(Math.random() * CHECK_IN);
  await send('check in', 'POST', '/attendance/check-in', me.token, { token: sections.find((row) => row.id === me.section).qr.token });
  await send('/attendance/me', 'GET', '/attendance/me', me.token);
}));
checking = false;
await Promise.all(teachers);
let present = 0;
phase = 'prepare';
for (const section of sections) present += (await send('admin', 'GET', `/attendance-sessions/${section.qr.session.id}`, admin)).body.checked_in.length;

// Second-year sections of every branch: one quarter of the college.
const year = sections.filter((row) => row.semester_number === 3);
for (const section of year) {
  const { course_id } = classOf(section.id);
  section.quiz = (await send('admin', 'POST', '/quizzes', admin, { course_id, section_id: section.id, title: `Day ${Date.now()}`, start_at: new Date(Date.now() - 1000).toISOString(), end_at: new Date(Date.now() + 36e5).toISOString(), duration_minutes: 20 })).body.id;
  for (let at = 0; at < 10; at += 1) await send('admin', 'POST', `/quizzes/${section.quiz}/questions`, admin, { type: 'mcq', prompt: `Q ${section.quiz}.${at}?`, options: ['a', 'b', 'c', 'd'].map((key) => ({ key, text: key })), correct_answers: ['c'], marks: 1 });
  await send('admin', 'PUT', `/quizzes/${section.quiz}`, admin, { is_published: true });
}
const takers = students.filter((me) => year.some((row) => row.id === me.section));
const quizOf = (me) => sections.find((row) => row.id === me.section).quiz;
phase = `3 ${takers.length} students of one year start a quiz within 15 s and answer, first pages still open`;
await Promise.all(takers.map(async (me) => {
  await sleep(Math.random() * 15_000);
  const quiz = quizOf(me);
  await send('/quizzes', 'GET', '/quizzes', me.token);
  await send('open', 'GET', `/quizzes/${quiz}`, me.token);
  me.attempt = (await send('start', 'POST', `/quizzes/${quiz}/attempts`, me.token, {})).body.attempt?.id;
  const questions = (await send('questions', 'GET', `/quizzes/${quiz}`, me.token)).body.questions ?? [];
  const answers = [];
  for (const { id } of questions) {
    await sleep(1500 + Math.random() * 2500);
    answers.push({ question_id: id, answer: ['c'] });
    await send('save', 'PUT', `/quiz-attempts/${me.attempt}`, me.token, { answers, marked_question_ids: [] });
  }
}));
phase = `4 time is up: ${takers.length} hand in within 1 s, first pages still open`;
await Promise.all(takers.map(async (me) => {
  await sleep(Math.random() * 1000);
  await send('hand in', 'POST', `/quiz-attempts/${me.attempt}/submit`, me.token, {});
  await send('result', 'GET', `/quizzes/${quizOf(me)}`, me.token);
}));
open = false;
phase = 'prepare';
let full = 0;
for (const section of year) full += (await send('admin', 'GET', `/quizzes/${section.quiz}/attempts`, admin)).body.attempts.filter((row) => Number(row.score) === 10).length;

console.log(`\n# ${N} students`);
let last = '';
for (const [key, times] of [...seen].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const [part, name] = key.split(' | ');
  if (part === 'prepare') continue;
  if (part !== last) {
    const rates = [...perSecond].filter(([second]) => second.startsWith(part)).map(([, count]) => count).sort((a, b) => b - a);
    console.log(`${part}\n   busiest second: ${rates[0]} requests`);
  }
  last = part;
  times.sort((a, b) => a - b);
  const at = (share) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * share))]);
  console.log(`   ${name.padEnd(24)} ${String(times.length).padStart(6)} requests   half ${String(at(0.5)).padStart(6)} ms   95% ${String(at(0.95)).padStart(6)} ms   longest ${String(Math.round(times.at(-1))).padStart(6)} ms`);
}
console.log(`Nothing lost: ${present} of ${N} present, ${full} of ${takers.length} quizzes with all 10 answers`);
console.log(failed.size ? 'Failed:' : 'No request failed');
for (const [what, times] of [...failed].slice(0, 12)) console.log(`   ${times} x ${what}`);
process.exit(0);
