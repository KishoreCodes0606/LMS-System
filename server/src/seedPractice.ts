import { db } from './db.js';
import { backfillPractice } from './services/practice.js';

/** Made-up classmates, so class charts and registers look like a real class. */
export const EXTRA_STUDENTS = [
  'Aditi Sen', 'Bikram Pal', 'Chandni Mitra', 'Debjit Nandi', 'Esha Dutta', 'Farhan Ali', 'Gopal Mahato', 'Ishita Bose', 'Jayanta Kar', 'Kavya Iyer',
  'Laboni Saha', 'Manish Tiwari', 'Nandini Pal', 'Om Prakash', 'Pallavi Ghosh', 'Ritwik Basu', 'Shreya Naskar', 'Tanmay Dey', 'Upasana Rao', 'Vikram Singh',
];

type Item = [question: string, right: string, wrong: [string, string, string], explanation: string];

/** Written from the seeded notes. None repeats a question of the open quiz: that would hide it. */
const APPROVED: Record<string, { title: string; items: Item[] }> = {
  CS701: {
    title: 'Transformers, checked questions',
    items: [
      ['Why are attention scores divided by the square root of the key dimension?', 'To keep gradients stable when the dimension grows', ['To make the output sum to zero', 'To remove the need for softmax', 'To shorten the input sequence'], 'Large dot products push softmax into flat regions. Scaling keeps its gradients useful.'],
      ['What did the Transformer replace with self-attention?', 'Recurrence', ['Embeddings', 'Backpropagation', 'Tokenisation'], 'Without recurrence, every position can be processed in parallel.'],
      ['How does attention cost grow with sequence length?', 'With the square of the length', ['It stays constant', 'With the logarithm of the length', 'In a straight line'], 'Every token attends to every other token, so the work grows quadratically.'],
      ['What does a decoder block add that an encoder block does not have?', 'Masked self-attention and cross-attention', ['Layer normalisation', 'A feed-forward network', 'Residual connections'], 'Both blocks share the other parts. Masking and attention over the encoder output are the additions.'],
      ['In retrieval-augmented generation, what is placed in the prompt?', 'The chunks most similar to the question', ['The whole document library', 'The model weights', 'The previous student answers'], 'The retriever finds similar chunks, and the generator answers from them.'],
      ['What does RAG do about unsupported claims?', 'It reduces them but does not remove them', ['It removes them completely', 'It has no effect on them', 'It increases them'], 'That is why source checks and teacher review are still needed.'],
    ],
  },
  CS702: {
    title: 'Supervised learning, checked questions',
    items: [
      ['When is accuracy a misleading metric?', 'When the classes are imbalanced', ['When the model is linear', 'When the data has no missing values', 'When cross-validation is used'], 'A model that always predicts the larger class can still score high.'],
      ['Precision is true positives divided by what?', 'All predicted positives', ['All actual positives', 'All predictions', 'All true negatives'], 'Recall divides by the actual positives instead.'],
      ['What does high variance in a model mean?', 'It memorises noise in the training data', ['It is too simple for the data', 'It has too few parameters', 'It ignores the training data'], 'That is overfitting. Regularisation and more data reduce it.'],
      ['How often should held-out test data be used to report a result?', 'Once', ['After every epoch', 'Once per fold', 'Until the score is good'], 'Reusing the test set leaks information and gives optimistic results.'],
      ['How do random forests reduce variance?', 'By averaging many trees', ['By growing one very deep tree', 'By removing the labels', 'By lowering the learning rate'], 'Single trees are unstable. Averaging many of them is steadier.'],
    ],
  },
  CS703: {
    title: 'Cloud models, checked questions',
    items: [
      ['In IaaS, who manages the operating system?', 'The customer', ['The cloud provider', 'The hypervisor vendor', 'Nobody'], 'The provider supplies machines, storage and networks. The system on top is the customer’s job.'],
      ['Why do containers start faster than virtual machines?', 'They share the host kernel', ['They have no dependencies', 'They run without memory', 'They skip the network'], 'A virtual machine boots a full operating system. A container does not.'],
      ['What does horizontal scaling do?', 'Adds more machines', ['Adds memory to one machine', 'Moves data to a private cloud', 'Reduces the number of users'], 'Adding resources to one machine is vertical scaling.'],
      ['Under shared responsibility, who secures user identities and configuration?', 'The customer', ['The cloud provider', 'The internet provider', 'The auditor'], 'The provider secures the platform beneath them.'],
    ],
  },
  CS704: {
    title: 'Web security, checked questions',
    items: [
      ['Where must access checks be enforced?', 'On the server, for every request', ['By hiding buttons', 'In the browser role value', 'Only on the sign-in page'], 'Anything in the browser can be changed by the user.'],
      ['What is the main defence against SQL injection?', 'Parameterised queries', ['Longer passwords', 'Compressed responses', 'More server memory'], 'The database then never treats user text as part of the command.'],
      ['How should passwords be stored?', 'As slow salted hashes', ['As plain text in a private table', 'Encoded as Base64', 'As fast unsalted hashes'], 'bcrypt and Argon2 are made for this. A slow hash makes guessing expensive.'],
      ['Where should uploaded files be kept?', 'Outside the web root, behind an authorised endpoint', ['In a public images folder', 'In the browser cache', 'Inside the source code'], 'A file in the web root can be opened by anyone who knows its address.'],
    ],
  },
};

/** Practice, class questions and focus time for a first look at each feature. */
export async function seedPractice(ids: {
  courses: Record<string, number>;
  resources: Record<string, number>;
  sectionA: number;
  semester: number;
  teacher: number;
  teachers: Record<number, number>;
  arjun: number;
  classA: number[];
}): Promise<void> {
  for (const [code, set] of Object.entries(APPROVED)) {
    const course = ids.courses[code];
    await db.insert(
      `INSERT INTO ai_quizzes (course_id, resource_id, created_by, title, questions_json, status, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, ?, ?, 'approved', ?, now() - interval '9 days')`,
      [
        course,
        ids.resources[code],
        ids.teachers[course],
        set.title,
        JSON.stringify(set.items.map(([question, answer, wrong, explanation]) => ({ question, options: [...wrong, answer], answer, explanation }))),
        ids.teachers[course],
      ],
    );
  }
  // One draft waits, so approving it can be shown live.
  await db.insert(
    "INSERT INTO ai_quizzes (course_id, resource_id, created_by, title, questions_json, status) VALUES (?, ?, ?, ?, ?, 'draft')",
    [
      ids.courses.CS701,
      ids.resources.CS701,
      ids.teacher,
      'Attention, new questions to check',
      JSON.stringify([
        { question: 'What does multi-head attention run?', options: ['One attention operation, repeated', 'A decision tree for each token', 'Only the feed-forward network', 'Several attention operations with different projections'], answer: 'Several attention operations with different projections', explanation: 'Their results are concatenated and projected again.' },
        { question: 'Why does attention need positional encodings?', options: ['It cannot read numbers', 'It uses too much memory', 'It only works on images', 'By itself it ignores token order'], answer: 'By itself it ignores token order', explanation: 'The encodings carry the order into the vectors.' },
      ]),
    ],
  );

  // A finished quiz in which the demo student missed one question.
  const quiz = await db.insert(
    `INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, start_at, end_at, duration_minutes, total_marks, result_visibility, is_published, results_released)
     VALUES (?, ?, ?, ?, 'Unit 2 check: search', now() - interval '12 days', now() - interval '10 days', 10, 4, 'immediate', TRUE, TRUE)`,
    [ids.courses.CS701, ids.sectionA, ids.semester, ids.teacher],
  );
  const questions = [
    ['Which search explores all nodes at one depth before going deeper?', [['a', 'Breadth-first search'], ['b', 'Depth-first search'], ['c', 'Greedy best-first search']]],
    ['When is A* guaranteed to find the cheapest path?', [['a', 'When its heuristic never overestimates'], ['b', 'When the graph is a tree'], ['c', 'Always']]],
  ] as const;
  const questionIds: number[] = [];
  for (const [position, [prompt, options]] of questions.entries()) {
    questionIds.push(
      await db.insert(
        `INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position) VALUES (?, 'mcq', ?, ?::jsonb, '["a"]', 2, ?)`,
        [quiz, prompt, JSON.stringify(options.map(([key, text]) => ({ key, text }))), position],
      ),
    );
  }
  for (const [index, student] of ids.classA.entries()) {
    if (index % 9 === 8) continue;
    const given = ['a', student === ids.arjun || index % 3 === 1 ? 'c' : 'a'];
    const right = given.filter((key) => key === 'a').length;
    const attempt = await db.insert(
      `INSERT INTO quiz_attempts (quiz_id, student_id, attempt_no, started_at, expires_at, submitted_at, status, score, max_marks)
       VALUES (?, ?, 1, now() - interval '11 days', now() - interval '11 days' + interval '10 minutes', now() - interval '11 days' + interval '6 minutes', 'evaluated', ?, 4)`,
      [quiz, student, right * 2],
    );
    for (const [at, key] of given.entries()) {
      await db.exec('INSERT INTO quiz_answers (attempt_id, question_id, answer, awarded_marks, is_correct) VALUES (?, ?, ?::jsonb, ?, ?)', [attempt, questionIds[at], JSON.stringify([key]), key === 'a' ? 2 : 0, key === 'a']);
    }
  }
  await backfillPractice();

  const pool = await db.all<{ id: number; prompt: string; options: Array<{ key: string; text: string }>; correct_answers: string[] }>(
    'SELECT id, prompt, options, correct_answers FROM practice_questions',
  );
  const find = (start: string) => pool.find((row) => row.prompt.startsWith(start))!;

  // [question, days since it was answered, right, days until it returns, box]
  const history: Array<[string, number, boolean, number, number]> = [
    ['When is accuracy', 1, false, 0, 1],
    ['Why do containers', 3, true, 0, 2],
    ['Where must access', 2, true, 1, 2],
    ['What did the Transformer', 1, true, 2, 2],
    ['Precision is', 5, true, 2, 3],
    ['How does attention cost', 3, true, 4, 3],
    ['What is the main defence', 2, true, 5, 3],
    ['How do random forests', 1, true, 6, 3],
    ['In IaaS', 8, true, 6, 4],
  ];
  for (const [start, daysAgo, correct, returns, box] of history) {
    const question = find(start);
    const given = correct ? question.correct_answers : [question.options.find((option) => !question.correct_answers.includes(option.key))!.key];
    await db.exec(
      `INSERT INTO practice_cards (student_id, question_id, box, due_on, last_correct, last_reviewed_at)
       VALUES (?, ?, ?, (now() AT TIME ZONE 'Asia/Kolkata')::date + ?::int, ?, now() - make_interval(days => ?::int))`,
      [ids.arjun, question.id, box, returns, correct, daysAgo],
    );
    await db.exec(
      'INSERT INTO practice_reviews (student_id, question_id, answer, is_correct, was_due, reviewed_at) VALUES (?, ?, ?::jsonb, ?, TRUE, now() - make_interval(days => ?::int))',
      [ids.arjun, question.id, JSON.stringify(given), correct, daysAgo],
    );
  }

  // Two class questions from last week.
  for (const [start, daysAgo, missEvery] of [['What does a decoder', 7, 3], ['What does RAG do', 5, 5]] as const) {
    const question = find(start);
    const poll = await db.insert(
      `INSERT INTO live_polls (course_id, section_id, teacher_id, practice_question_id, prompt, options, correct_key, status, opened_at, closes_at, closed_at, revealed_at)
       SELECT ?, ?, ?, ?, ?, ?::jsonb, ?, 'closed', t, t + interval '60 minutes', t + interval '2 minutes', t + interval '3 minutes'
         FROM (SELECT now() - make_interval(days => ?::int) AS t) x`,
      [ids.courses.CS701, ids.sectionA, ids.teacher, question.id, question.prompt, JSON.stringify(question.options), question.correct_answers[0], daysAgo],
    );
    const wrong = question.options.filter((option) => !question.correct_answers.includes(option.key));
    for (const [index, student] of ids.classA.entries()) {
      if (index % 8 === 7) continue;
      const key = index % missEvery === 1 ? wrong[index % wrong.length].key : question.correct_answers[0];
      await db.exec(
        'INSERT INTO live_poll_answers (poll_id, student_id, option_key, answered_at) VALUES (?, ?, ?, now() - make_interval(days => ?::int))',
        [poll, student, key, daysAgo],
      );
    }
  }

  for (const [daysAgo, minutes, course] of [[6, 25, 'CS701'], [5, 50, 'CS702'], [3, 25, 'CS704'], [3, 15, 'CS703'], [2, 40, 'CS702'], [1, 25, 'CS701']] as const) {
    await db.exec(
      `INSERT INTO focus_sessions (student_id, course_id, task_title, planned_minutes, active_seconds, started_at, last_seen_at, ended_at)
       SELECT ?, c.id, c.title, ?, ?, t, t + make_interval(mins => ?::int), t + make_interval(mins => ?::int)
         FROM courses c, (SELECT now() - make_interval(days => ?::int, hours => 1) AS t) x WHERE c.code = ?`,
      [ids.arjun, minutes, minutes * 60, minutes, minutes, daysAgo, course],
    );
  }

  // Sat last week and not released yet, so the planner has something to plan with.
  await db.insert(
    `INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, duration_minutes, max_marks, room, published_by, results_published)
     VALUES (?, ?, ?, 'practical', to_char(now() - interval '4 days', 'YYYY-MM-DD'), '10:00', 90, 30, 'CSE Lab 2', ?, FALSE)`,
    [ids.courses.CS702, ids.sectionA, ids.semester, ids.teacher],
  );
}
