// Times every reading request of every role, one after the other, on the college of college.sql.
//   node scripts/load/pages.mjs [address] [show everything slower than, in ms]
import fs from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:4199';
const slow = Number(process.argv[3] ?? 50);
const token = async (email) => (await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Passw0rd!' }) })).json()).token;
const people = { 'last-year student': 's4-1', 'first-year student': 's1-1', teacher: 't1-1', hod: 'hod1', admin: 'admin' };
const get = async (key, path) => {
  const started = performance.now();
  const res = await fetch(`${base}/api${path}`, { headers: { authorization: `Bearer ${key}` } });
  const text = await res.text();
  return { ms: performance.now() - started, status: res.status, kb: Math.round(text.length / 1024), text };
};
const routes = [...fs.readFileSync(new URL('../../docs/API.md', import.meta.url), 'utf8').split('## AI service')[0].matchAll(/^\| `GET ([^`]+)`/gm)].map((match) => match[1]).filter((path) => !/pdf|photo|download|file$|health/.test(path));
const rows = [];
for (const [who, name] of Object.entries(people)) {
  const key = await token(`${name}@college.test`);
  const json = async (path) => JSON.parse((await get(key, path)).text);
  const courses = (await json('/courses')).courses ?? [];
  const course = courses[0]?.id ?? 1;
  const mine = who === 'admin' || who === 'hod' || who === 'teacher' ? (await json('/my-classes')).classes?.find((row) => row.teaches) ?? (await json('/my-classes')).classes?.[0] : null;
  const c = mine?.course_id ?? course;
  const section = mine?.section_id ?? 1;
  const first = async (path, list) => (await json(path))[list]?.[0]?.id ?? 1;
  const ids = { courses: c, sections: section, resources: await first(`/resources?course_id=${c}`, 'resources'), assignments: await first('/assignments', 'assignments'), quizzes: await first('/quizzes', 'quizzes'), exams: await first('/exams', 'exams'), sessions: mine ? await first(`/sessions?course_id=${c}`, 'sessions') : 1, programmes: 1, batches: 4, students: 1, 'results/student': 200, history: section };
  for (const route of routes) {
    const kind = Object.keys(ids).filter((name_) => route.startsWith(`/${name_}/`)).sort((a, b) => b.length - a.length)[0];
    const plain = route.replace(/:courseId/, String(c)).replace(/:\w+/, String(ids[kind] ?? 1));
    // Pages ask for a whole list as well as for one class.
    for (const path of route === '/search' ? [`${plain}?q=idea`] : [`${plain}?course_id=${c}&section_id=${section}`, plain]) {
      const runs = [await get(key, path), await get(key, path), await get(key, path)];
      const { status, kb } = runs[0];
      if (status >= 400 && status < 500) continue;
      rows.push({ who, route: path, status, kb, first: Math.round(runs[0].ms), ms: Math.round(runs.map((run) => run.ms).sort((a, b) => a - b)[1]) });
    }
  }
}
rows.sort((a, b) => b.ms - a.ms);
console.log(`${rows.length} requests answered, ${rows.filter((row) => row.ms > slow || row.kb > 200).length} slower than ${slow} ms or larger than 200 KB`);
for (const row of rows) if (row.ms > slow || row.first > 4 * slow || row.kb > 200 || row.status >= 500) console.log(`${String(row.ms).padStart(6)} ms  first ${String(row.first).padStart(6)}  ${String(row.kb).padStart(6)} KB  ${row.status}  ${row.who.padEnd(19)} ${row.route}`);
