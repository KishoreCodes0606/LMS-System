import { db, transaction } from './db.js';
import { headingsOf, suggestConcept, type MapLink } from './services/courseMap.js';
import { placeStudent, syncEnrolments } from './services/enrolment.js';

interface Ids {
  admin: number;
  hod: number;
  teachers: { barun: number; swarup: number; rita: number };
  cse: number;
  programme: number;
  batch: number;
  juniorBatch: number;
  semesters: number[];
  sections: number[];
  courses: Record<string, number>;
  passwordHash: string;
}

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

/** The programme plan, what each running section takes, and a younger batch that is still being set up. */
export async function seedStructure(ids: Ids): Promise<void> {
  const more = [
    ['CS601', 'Operating Systems', 'Processes, memory, files and concurrency.', 4, 6],
    ['CS602', 'Computer Networks', 'Layers, addressing, routing and transport.', 4, 6],
    ['CS502', 'Theory of Computation', 'Automata, grammars and what a computer cannot do.', 4, 5],
    ['CS503', 'Software Engineering', 'Requirements, design, testing and teamwork.', 3, 5],
    ['CS504', 'Web Technologies', 'Browsers, servers and the languages between them.', 3, 5],
  ] as const;
  for (const [code, title, description, credits, semester] of more) {
    ids.courses[code] = await db.insert('INSERT INTO courses (code, title, description, credits, department_id, semester_number) VALUES (?, ?, ?, ?, ?, ?)', [code, title, description, credits, ids.cse, semester]);
  }
  const plan: Array<[string, number, string]> = [
    ['CS501', 5, 'compulsory'], ['CS502', 5, 'compulsory'], ['CS503', 5, 'compulsory'], ['CS504', 5, 'elective'],
    ['CS601', 6, 'compulsory'], ['CS602', 6, 'compulsory'],
    ['CS701', 7, 'compulsory'], ['CS702', 7, 'compulsory'], ['CS703', 7, 'compulsory'], ['CS704', 7, 'compulsory'],
  ];
  for (const [code, semester, kind] of plan) {
    await db.exec('INSERT INTO programme_courses (programme_id, course_id, semester_number, kind) VALUES (?, ?, ?, ?)', [ids.programme, ids.courses[code], semester, kind]);
    if (semester === 7) for (const section of ids.sections) await db.exec('INSERT INTO classes (section_id, course_id, kind) VALUES (?, ?, ?)', [section, ids.courses[code], kind]);
  }
  await db.exec("UPDATE enrollments SET decided_by = 'rule'");

  // Semester 5 of the next batch. One subject has no teacher yet, and the HOD teaches another.
  const semester = ids.semesters[5];
  const section = await db.insert("INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES ('A', ?, ?, ?)", [ids.programme, ids.juniorBatch, semester]);
  for (const code of ['CS501', 'CS502', 'CS503', 'CS504']) await db.exec('INSERT INTO classes (section_id, course_id, kind) VALUES (?, ?, ?)', [section, ids.courses[code], code === 'CS504' ? 'elective' : 'compulsory']);
  const names = ['Ritika Paul', 'Debojit Saha', 'Moumita Kundu', 'Kabir Haldar', 'Tanisha Bose', 'Sourav Dutta', 'Ananya Pal', 'Imran Khan'];
  for (const [index, name] of names.entries()) {
    const student = await db.insert("INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id) VALUES (?, ?, ?, ?, 'student', ?)", [
      name,
      `${name.toLowerCase().replace(' ', '.')}@smartlearn.edu`,
      `1250012430${index + 1}`,
      ids.passwordHash,
      ids.cse,
    ]);
    // The last one has an account but no section yet.
    if (index < names.length - 1) await transaction((tx) => placeStudent(tx, student, section));
    if (index < 3) await db.exec("INSERT INTO enrollments (student_id, course_id, section_id, semester_id, decided_by) VALUES (?, ?, ?, ?, 'person')", [student, ids.courses.CS504, section, semester]);
  }
  const week: Array<[string, number, number, string, string, string]> = [
    ['CS501', ids.hod, 1, '15:30', '16:30', 'CSE-101'],
    ['CS501', ids.hod, 3, '15:30', '16:30', 'CSE-101'],
    ['CS502', ids.teachers.rita, 2, '14:15', '15:15', 'CSE-101'],
    ['CS504', ids.teachers.swarup, 4, '14:15', '15:15', 'CSE-Lab 2'],
  ];
  for (const [code, teacher] of [['CS501', ids.hod], ['CS502', ids.teachers.rita], ['CS504', ids.teachers.swarup]] as const) {
    await db.exec('INSERT INTO faculty_courses (teacher_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)', [teacher, ids.courses[code], section, semester]);
  }
  for (const [code, teacher, weekday, from, to, room] of week) {
    await db.exec('INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [section, ids.courses[code], teacher, semester, weekday, from, to, room]);
  }
}

/** Last semester of the older batch: taught, marked, finished and locked. */
export async function seedFinishedSemester(ids: Ids): Promise<void> {
  const semester = ids.semesters[6];
  const old: number[] = [];
  const move = await db.insert(`INSERT INTO semester_moves (batch_id, from_semester_id, to_semester_id, moved_by, moved_at) VALUES (?, ?, ?, ?, now() - interval '55 days')`, [ids.batch, semester, ids.semesters[7], ids.admin]);
  for (const [index, current] of ids.sections.entries()) {
    const section = await db.insert('INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)', ['AB'[index], ids.programme, ids.batch, semester]);
    old.push(section);
    const students = (await db.all<{ id: number }>("SELECT id FROM users WHERE section_id = ? AND role = 'student' ORDER BY id", [current])).map((row) => row.id);
    for (const student of students) await db.exec("INSERT INTO semester_move_students (move_id, student_id, outcome, from_section_id, to_section_id) VALUES (?, ?, 'moved', ?, ?)", [move, student, section, current]);
    await db.exec('UPDATE sections SET opened_by_move_id = ? WHERE id = ?', [move, current]);
    for (const [at, [code, teacher]] of ([['CS601', ids.teachers.swarup], ['CS602', ids.teachers.rita]] as const).entries()) {
      const course = ids.courses[code];
      const key = [course, section];
      await db.exec("INSERT INTO classes (course_id, section_id, kind) VALUES (?, ?, 'compulsory')", key);
      await db.exec('INSERT INTO faculty_courses (course_id, section_id, teacher_id, semester_id) VALUES (?, ?, ?, ?)', [...key, teacher, semester]);
      await db.exec(`INSERT INTO enrollments (student_id, course_id, section_id, semester_id, status, decided_by) SELECT unnest(?::int[]), ?, ?, ?, 'completed', 'rule'`, [students, ...key, semester]);
      for (let week = 0; week < 8; week += 1) {
        const session = await db.insert("INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic, status) VALUES (?, ?, ?, ?, '10:00', ?, 'completed')", [...key, teacher, day(150 - week * 7 - at), `Week ${week + 1}`]);
        await db.exec(
          `INSERT INTO attendance (session_id, student_id, status, marked_by)
           SELECT ?, s.id, CASE WHEN (s.place + ?) % 9 = 0 THEN 'absent' WHEN (s.place + ?) % 11 = 0 THEN 'late' ELSE 'present' END, ? FROM unnest(?::int[]) WITH ORDINALITY AS s(id, place)`,
          [session, week + at, week, teacher, students],
        );
      }
      const task = await db.insert("INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks) VALUES (?, ?, ?, ?, '', now() - interval '110 days', 20)", [...key, teacher, at ? 'Trace a packet through four layers' : 'Compare two page replacement rules']);
      await db.exec(
        `INSERT INTO submissions (assignment_id, student_id, note, submitted_at, status, marks, graded_by, graded_at)
         SELECT ?, s.id, 'Handed in on paper', now() - interval '111 days', 'reviewed', 12 + (s.place * 5 + ?) % 8, ?, now() - interval '105 days' FROM unnest(?::int[]) WITH ORDINALITY AS s(id, place)`,
        [task, at, teacher, students],
      );
      const exam = await db.insert("INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, duration_minutes, max_marks, room, published_by, results_published) VALUES (?, ?, ?, 'end_semester', ?, '10:00', 180, 100, 'Exam Hall 1', ?, TRUE)", [...key, semester, day(70 - at * 2), teacher]);
      await db.exec(
        'INSERT INTO exam_results (exam_id, student_id, marks, graded_by, graded_at, updated_at) SELECT ?, s.id, 48 + (s.place * 13 + ?) % 45, ?, now(), now() FROM unnest(?::int[]) WITH ORDINALITY AS s(id, place)',
        [exam, at * 7, teacher, students],
      );
    }
  }
  // Last of all, because nothing can be written afterwards.
  await db.exec("UPDATE sections SET closed_at = now() - interval '55 days' WHERE id = ANY(?::int[])", [old]);
  for (const section of ids.sections) await transaction((tx) => syncEnrolments(tx, section));
}

/** A published map of Artificial Intelligence from the headings of its notes, with the order a teacher would add. */
export async function seedCourseMap(course: number, teacher: number): Promise<void> {
  const notes = await db.all<{ id: number; title: string; text_content: string }>("SELECT id, title, text_content FROM resources WHERE course_id = ? AND audience <> 'faculty' AND kind = 'notes' ORDER BY id", [course]);
  const seen = new Set<string>();
  const units = [];
  for (const note of notes) {
    for (const unit of headingsOf(note.title, note.text_content)) {
      const concepts = [];
      for (const name of unit.concepts) {
        if (seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        concepts.push({ id: await db.insert('INSERT INTO concepts (course_id, name) VALUES (?, ?)', [course, name]), name, resource_id: note.id });
      }
      if (concepts.length) units.push({ title: unit.title, concepts });
    }
  }
  const concepts = units.flatMap((unit) => unit.concepts);
  // The notes are one long unit. The teacher split it where the models begin.
  const split = [
    { title: 'How a transformer works', concepts: concepts.slice(0, 4) },
    { title: 'Models built from it', concepts: concepts.slice(4) },
  ];
  const find = (part: string) => concepts.find((concept) => concept.name.toLowerCase().includes(part))?.id;
  const links = [
    ['tokenisation', 'dot-product'], ['dot-product', 'architecture'], ['dot-product', 'why attention'], ['architecture', 'encoder-only'], ['encoder-only', 'limitations'], ['encoder-only', 'retrieval'],
  ].flatMap(([first, then]): MapLink[] => {
    const a = find(first);
    const b = find(then);
    return a && b && a !== b ? [[a, b]] : [];
  });
  await db.exec("INSERT INTO course_maps (course_id, version, status, units, links, edited_by, approved_by, approved_at) VALUES (?, 1, 'approved', ?::jsonb, ?::jsonb, ?, ?, now())", [course, JSON.stringify(split), JSON.stringify(links), teacher, teacher]);
  for (const question of await db.all<{ id: number; prompt: string; options: Array<{ text: string }> }>('SELECT id, prompt, options FROM practice_questions WHERE course_id = ?', [course])) {
    const concept = suggestConcept(`${question.prompt} ${question.options.map((option) => option.text).join(' ')}`, concepts);
    if (concept) await db.exec('INSERT INTO question_concepts (question_id, concept_id, tagged_by) VALUES (?, ?, ?)', [question.id, concept, teacher]);
  }
}

/** Invented papers of earlier years, and two students of section A who say that a record is wrong. */
export async function seedPapersAndCorrections(courses: { ai: number; ml: number }, teacher: number): Promise<void> {
  const year = new Date().getFullYear();
  const papers: Array<[number, string, number, string, string]> = [
    [courses.ai, 'Artificial Intelligence, end semester', year - 1, 'end_semester', 'Time: 3 hours. Full marks: 70\n\nGroup A (answer all, 2 marks each)\n1. What is a token?\n2. Why are positional encodings needed?\n3. Name the three vectors of self-attention.\n4. What does the softmax function do in attention?\n5. Give one use of an encoder-only model.\n\nGroup B (answer any four, 15 marks each)\n6. Explain scaled dot-product attention. Why are the scores divided by the square root of the key size?\n7. Compare encoder-only, decoder-only and encoder-decoder models with one use of each.\n8. Draw the architecture of a transformer block and explain each part.\n9. What is retrieval-augmented generation? How does it reduce unsupported claims?\n10. Discuss the limits of attention for long documents.'],
    [courses.ai, 'Artificial Intelligence, midterm', year - 2, 'midterm', 'Time: 90 minutes. Full marks: 30\n\n1. Explain tokenisation and embeddings with an example. (10)\n2. What is multi-head attention, and why is one head not enough? (10)\n3. Masked self-attention is used in the decoder. Explain why. (10)'],
    [courses.ml, 'Machine Learning, end semester', year - 1, 'end_semester', 'Time: 3 hours. Full marks: 70\n\n1. Compare classification and regression with one example of each. (10)\n2. Explain bias and variance. How do you see them in training and validation error? (15)\n3. A test finds 40 of 50 ill people and wrongly marks 10 healthy people. Compute precision, recall and F1. (15)\n4. What is k-fold cross-validation and when is it useful? (15)\n5. How can test data leak into training? Give two ways to prevent it. (15)'],
  ];
  for (const [course, title, exam_year, exam_type, text] of papers) {
    await db.insert(
      "INSERT INTO resources (course_id, uploader_id, title, description, file_name, mime_type, size_bytes, text_content, audience, kind, exam_year, exam_type) VALUES (?, ?, ?, '', ?, 'text/plain', ?, ?, 'students', 'past_paper', ?, ?)",
      [course, teacher, title, `${title.toLowerCase().replace(/[^a-z]+/g, '-')}-${exam_year}.txt`, Buffer.byteLength(text), text, exam_year, exam_type],
    );
  }
  const absent = await db.all<{ id: number; student_id: number; section_id: number; session_date: string }>(
    `SELECT DISTINCT ON (a.student_id) a.id, a.student_id, cs.section_id, cs.session_date FROM attendance a JOIN class_sessions cs ON cs.id = a.session_id
       JOIN sections s ON s.id = cs.section_id AND s.closed_at IS NULL JOIN users u ON u.id = a.student_id
      WHERE cs.course_id = ? AND a.status = 'absent' AND s.name = 'A' AND u.email <> 'student@smartlearn.edu' ORDER BY a.student_id, cs.session_date DESC LIMIT 2`,
    [courses.ai],
  );
  const said = ['I was in class that day. I sat in the last row and answered the question about softmax.', 'I came ten minutes late because of the bus, but I was there until the end.'];
  for (const [at, row] of absent.entries()) {
    const label = `Attendance on ${new Date(`${row.session_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    await db.exec("INSERT INTO correction_requests (student_id, kind, record_id, course_id, section_id, label, value_before, message) VALUES (?, 'attendance', ?, ?, ?, ?, 'absent', ?)", [row.student_id, row.id, courses.ai, row.section_id, label, said[at]]);
  }
  if (!absent.length) return;

  // A short written quiz that is over and waits for the teacher. Two answers hold a real mistake.
  const section = absent[0].section_id;
  const semester = (await db.one<{ semester_id: number }>('SELECT semester_id FROM sections WHERE id = ?', [section]))!.semester_id;
  const quiz = await db.insert(
    "INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, description, total_marks, start_at, end_at, duration_minutes, is_published) VALUES (?, ?, ?, ?, 'Unit 3: explain in your own words', 'Two short written answers.', 10, now() - interval '4 days', now() - interval '3 days', 20, TRUE)",
    [courses.ai, section, semester, teacher],
  );
  const prompts = ['Why does a transformer need positional encodings?', 'What happens to the cost of attention when a text gets longer?'];
  const questions: number[] = [];
  for (const [at, prompt] of prompts.entries()) {
    questions.push(await db.insert("INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position) VALUES (?, 'short_answer', ?, '[]', '[]', 5, ?)", [quiz, prompt, at + 1]));
  }
  const written = [
    ['Attention by itself does not know the order of the tokens, so the encodings tell the model where each token stands.', 'The cost grows linearly, so a text of double length costs only twice as much.'],
    ['They make the model smaller and faster to train.', 'It grows with the square of the length, so long documents have to be cut into parts.'],
    ['Because the order of words matters and attention does not see it.', ''],
  ];
  const students = await db.all<{ student_id: number }>("SELECT e.student_id FROM enrollments e JOIN users u ON u.id = e.student_id WHERE e.course_id = ? AND e.section_id = ? AND e.status = 'active' AND u.email <> 'student@smartlearn.edu' ORDER BY e.student_id LIMIT 3", [courses.ai, section]);
  for (const [at, { student_id }] of students.entries()) {
    const attempt = await db.insert("INSERT INTO quiz_attempts (quiz_id, student_id, started_at, expires_at, submitted_at, status, max_marks) VALUES (?, ?, now() - interval '80 hours', now() - interval '79 hours', now() - interval '79 hours', 'submitted', 10)", [quiz, student_id]);
    for (const [place, text] of written[at].entries()) {
      if (text) await db.exec('INSERT INTO quiz_answers (attempt_id, question_id, answer) VALUES (?, ?, ?::jsonb)', [attempt, questions[place], JSON.stringify([text])]);
    }
  }
}
