import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, closePool, resetDatabase } from './db.js';
import { hashPassword } from './auth.js';
import { seedCourseMap, seedFinishedSemester, seedStructure, seedPapersAndCorrections } from './seedCollege.js';
import { EXTRA_STUDENTS, seedPractice } from './seedPractice.js';

const PASSWORD = 'Passw0rd!';
const notes: Array<{ title: string; courseId: number; fileName: string; text: string; audience: string }> = [];

async function id(sql: string, ...params: Array<string | number | boolean | null>): Promise<number> {
  return db.insert(sql, params);
}

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function daysAhead(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

const AI_NOTES = `Artificial Intelligence — Unit 3: Transformer Models and Attention

The Transformer architecture was introduced by Vaswani et al. in 2017 in the paper
"Attention Is All You Need". It replaced recurrence with self-attention, which lets
every position in a sequence attend to every other position in parallel.

1. Tokenisation and embeddings
Text is split into tokens. Each token is mapped to a dense vector. Positional
encodings are added so the model knows the order of tokens, because attention by
itself is order-independent.

2. Scaled dot-product attention
Each token produces three vectors: query (Q), key (K) and value (V). Attention is
computed as softmax(QK^T / sqrt(d_k)) V. The scaling factor keeps gradients stable
when the key dimension grows. Multi-head attention runs several attention operations
with different learned projections, then concatenates and projects the results.

3. Architecture
An encoder block contains multi-head self-attention, a feed-forward network, residual
connections and layer normalisation. A decoder block adds masked self-attention and
cross-attention over the encoder output. The original paper used six encoder and six
decoder layers.

4. Why attention matters
Self-attention has a shorter path between distant tokens than recurrent networks, so
long-range dependencies are easier to learn. It also parallelises well on GPUs, which
made training on very large corpora practical.

5. Encoder-only, decoder-only and encoder-decoder models
Encoder-only models (BERT family) suit classification and retrieval tasks. Decoder-only
models (GPT family) generate text token by token. Encoder-decoder models suit
translation and summarisation.

6. Limitations
Attention cost grows with the square of the sequence length, so long documents need
chunking or efficient attention variants. Transformers can also produce fluent but
incorrect text. Research systems therefore combine generation with retrieval and
human review.

7. Retrieval-augmented generation
RAG pairs a retriever with a generator. Approved documents are split into chunks,
embedded, and stored in a vector index. At query time the most similar chunks are
retrieved and placed in the prompt. The answer can then cite the source passages.
RAG reduces unsupported claims but does not remove them, so access filtering,
source-grounded prompts and teacher review remain necessary.`;

const ML_NOTES = `Machine Learning — Unit 2: Supervised Learning Fundamentals

Supervised learning trains a model from labelled examples (x, y) to predict y for new
inputs x. Classification predicts discrete labels; regression predicts continuous
values.

1. Training, validation and test splits
Data is split into training, validation and test sets. The model is fitted on training
data, tuned with validation data, and reported once on held-out test data. Leakage
occurs when test information reaches training and produces optimistic results.

2. Bias and variance
High bias (underfitting) means the model is too simple for the data. High variance
(overfitting) means the model memorises training noise. Regularisation, more data and
simpler models reduce variance; richer features and larger models reduce bias.

3. Common algorithms
Linear and logistic regression are strong baselines. Decision trees are interpretable
but unstable. Random forests average many trees to reduce variance. Gradient boosting
builds trees sequentially to correct earlier errors. Support vector machines find
maximum-margin boundaries. K-nearest neighbours predicts from nearby examples.

4. Evaluation metrics
Accuracy is misleading on imbalanced data. Precision is true positives divided by
predicted positives. Recall is true positives divided by actual positives. F1 is the
harmonic mean of precision and recall. For regression, mean absolute error and root
mean squared error are common. A confusion matrix shows every outcome class.

5. Cross-validation
K-fold cross-validation trains K models on K-1 folds and validates on the remaining
fold, then averages the scores. It gives a more stable estimate on small datasets.

6. Responsible use
Models can encode bias in the training data. Teams should document datasets, monitor
performance across groups, and keep humans accountable for high-stakes decisions.
An AI-generated draft answer or quiz is advisory and must be checked by a teacher.`;

const CLOUD_NOTES = `Cloud Computing — Unit 1: Service and Deployment Models

Cloud computing delivers computing resources over a network on demand. The US NIST
definition lists five characteristics: on-demand self-service, broad network access,
resource pooling, rapid elasticity, and measured service.

1. Service models
IaaS provides virtual machines, storage and networks; the customer manages the
operating system and application. PaaS provides a managed runtime, so the customer
deploys code without managing servers. SaaS delivers a complete application such as
webmail or a learning management system.

2. Deployment models
Public cloud is shared infrastructure owned by a provider. Private cloud is dedicated
to one organisation. Hybrid cloud connects private and public environments. Community
cloud is shared by organisations with common requirements.

3. Virtualisation and containers
Hypervisors run multiple virtual machines on one physical host. Containers share the
host kernel and package an application with its dependencies, so they start faster and
use less memory. Kubernetes orchestrates containers across a cluster.

4. Availability and scaling
Vertical scaling adds resources to one machine. Horizontal scaling adds more machines.
Load balancers spread traffic. Multi-zone deployments survive data-centre failures.
Service level agreements define uptime and support commitments.

5. Cost management
Providers bill for compute time, storage and network egress. Reserved instances and
autoscaling reduce cost. Monitoring and budgets prevent unexpected spending.

6. Security
Shared responsibility means the provider secures the platform while the customer
secures data, identities and configuration. Encryption in transit and at rest, least
privilege and audit logging are baseline controls.`;

const SECURITY_NOTES = `Cyber Security — Unit 4: Web Application Security

Web applications must protect authentication, authorisation, data and availability.
The OWASP Top 10 lists the most critical risks.

1. Broken access control
Users must not act outside their permissions. Enforce checks on the server for every
request. Do not rely on hidden buttons or client-side role values. Verify object
ownership, for example that a student may read only their own marks.

2. Authentication failures
Store passwords with a slow salted hash such as bcrypt or Argon2. Limit login attempts,
use short-lived sessions or tokens, and support password reset safely.

3. Injection
Use parameterised queries. Validate and normalise input on the server. Never build SQL
by joining user strings.

4. Insecure design and misconfiguration
Model threats early. Disable debug output in production, set secure headers, and remove
default accounts.

5. Vulnerable components
Track dependency versions and apply security updates.

6. Logging and monitoring
Record security-relevant events such as logins, role changes, grade edits and exports.
Keep audit logs free of passwords and unnecessary personal data.

7. File uploads
Check extension and content type, limit size, store files outside the web root, and
serve downloads through an authorised endpoint.

For SmartLearn, server-side role checks, scoped queries and audit logs are mandatory
because the platform stores academic records.`;

/** Work that waits for a mark. Each piece has something right, something wrong and something left out. */
const UNMARKED_WORK = [
  'In self-attention every token makes three vectors: a query, a key and a value. The query of one token is compared with the keys of all tokens, and softmax turns the scores into weights. The scaling factor makes the gradients larger when the key dimension grows. In the sentence "the cat sat", the word "sat" gets most of its meaning from "cat". Attention knows the order of the words by itself.',
  'Self-attention lets every word look at every other word at the same time. Each token gives a query, a key and a value. The scores are divided by a scaling factor so the gradients stay stable. Multi-head attention runs one attention operation again and again with the same projection. The values are then added up with the weights.',
  'Attention compares queries with keys and uses the result to mix the values. Positional encodings are added because attention does not see the order of tokens. Several heads work next to each other with different projections and their results are joined. I drew an example with the sentence "the bank of the river" in my notebook.',
];

function writeResourceFile(name: string, text: string): string {
  const stored = `seed-${name}.txt`;
  fs.writeFileSync(path.join(config.uploadDir, stored), text, 'utf8');
  return stored;
}

async function run(): Promise<void> {
  console.log('Resetting database...');
  await resetDatabase();

  // ---- Departments --------------------------------------------------------
  const cse = await id('INSERT INTO departments (code, name) VALUES (?, ?)', 'CSE', 'Computer Science & Engineering');
  const ece = await id('INSERT INTO departments (code, name) VALUES (?, ?)', 'ECE', 'Electronics & Communication Engineering');
  const mech = await id('INSERT INTO departments (code, name) VALUES (?, ?)', 'ME', 'Mechanical Engineering');

  // ---- Programmes / batches / semesters ------------------------------------
  const btcse = await id(
    'INSERT INTO programmes (code, name, department_id, duration_years) VALUES (?, ?, ?, ?)',
    'BTCS',
    'B.Tech in Computer Science & Engineering',
    cse,
    4,
  );
  await id(
    'INSERT INTO programmes (code, name, department_id, duration_years) VALUES (?, ?, ?, ?)',
    'BTEC',
    'B.Tech in Electronics & Communication Engineering',
    ece,
    4,
  );
  await id(
    'INSERT INTO programmes (code, name, department_id, duration_years) VALUES (?, ?, ?, ?)',
    'BTME',
    'B.Tech in Mechanical Engineering',
    mech,
    4,
  );

  const batch23 = await id(
    'INSERT INTO batches (name, programme_id, start_year, end_year) VALUES (?, ?, ?, ?)',
    '2023-2027',
    btcse,
    2023,
    2027,
  );
  const juniorBatch = await id(
    'INSERT INTO batches (name, programme_id, start_year, end_year) VALUES (?, ?, ?, ?)',
    '2024-2028',
    btcse,
    2024,
    2028,
  );

  const semesterIds: number[] = [];
  for (let n = 1; n <= 8; n += 1) {
    // Semesters 5 and 7 run this year. Semester 6 is the one that ended before.
    semesterIds[n] = await id('INSERT INTO semesters (number, academic_year) VALUES (?, ?)', n, n === 6 ? '2025-26' : '2026-27');
  }
  const currentSemester = semesterIds[7];

  const sectionA = await id(
    'INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)',
    'A',
    btcse,
    batch23,
    currentSemester,
  );
  const sectionB = await id(
    'INSERT INTO sections (name, programme_id, batch_id, semester_id) VALUES (?, ?, ?, ?)',
    'B',
    btcse,
    batch23,
    currentSemester,
  );

  // ---- Users ---------------------------------------------------------------
  const passwordHash = hashPassword(PASSWORD);
  const insertUser = (
    fullName: string,
    email: string,
    institutionalId: string,
    role: string,
    departmentId: number | null,
    programmeId: number | null,
    batchId: number | null,
    semesterId: number | null,
    sectionId: number | null,
  ) =>
    id(
      `INSERT INTO users (full_name, email, institutional_id, password_hash, role, department_id,
         programme_id, batch_id, semester_id, section_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      fullName,
      email,
      institutionalId,
      passwordHash,
      role,
      departmentId,
      programmeId,
      batchId,
      semesterId,
      sectionId,
    );

  const admin = await insertUser('Dr. Anil Banerjee', 'admin@smartlearn.edu', 'ADM-001', 'admin', cse, null, null, null, null);
  const hodCse = await insertUser('Dr. Sujata Roy', 'hod.cse@smartlearn.edu', 'HOD-CSE-01', 'hod', cse, null, null, null, null);
  const teacherBarun = await insertUser('Mr. Barun Maity', 'teacher@smartlearn.edu', 'FAC-CSE-011', 'teacher', cse, null, null, null, null);
  const teacherSwarup = await insertUser('Mr. Swarup K. Hazra Choudhury', 'swarup.hazra@smartlearn.edu', 'FAC-CSE-012', 'teacher', cse, null, null, null, null);
  const teacherRita = await insertUser('Ms. Rita Sen', 'rita.sen@smartlearn.edu', 'FAC-CSE-013', 'teacher', cse, null, null, null, null);

  const students: Array<{ id: number; name: string; section: number; roll: string }> = [];
  const studentSeed = [
    ['Arjun Roy', 'student@smartlearn.edu', '12500123015', sectionA],
    ['Suman Kumari', 'suman.kumari@smartlearn.edu', '12500123173', sectionA],
    ['Anand Raj', 'anand.raj@smartlearn.edu', '12500123022', sectionA],
    ['Priya Das', 'priya.das@smartlearn.edu', '12500123031', sectionA],
    ['Rahul Mandal', 'rahul.mandal@smartlearn.edu', '12500123044', sectionB],
    ['Sneha Ghosh', 'sneha.ghosh@smartlearn.edu', '12500123057', sectionB],
    ['Amit Gorai', 'amit.gorai@smartlearn.edu', '12500123068', sectionB],
    ['Neha Sharma', 'neha.sharma@smartlearn.edu', '12500123079', sectionB],
    ...EXTRA_STUDENTS.map((name, index) => [name, `${name.toLowerCase().replace(' ', '.')}@smartlearn.edu`, `125001232${String(index + 1).padStart(2, '0')}`, sectionA] as const),
  ] as const;
  for (const [fullName, email, roll, sectionId] of studentSeed) {
    const sid = await insertUser(fullName, email, roll, 'student', cse, btcse, batch23, currentSemester, sectionId);
    students.push({ id: sid, name: fullName, section: sectionId, roll });
  }

  // ---- Courses -------------------------------------------------------------
  const courseDefs = [
    ['CS701', 'Artificial Intelligence', 'Search, knowledge representation, reasoning and modern transformer-based AI.', 4, cse, 7],
    ['CS702', 'Machine Learning', 'Supervised and unsupervised learning, model evaluation and responsible use.', 4, cse, 7],
    ['CS703', 'Cloud Computing', 'Cloud service models, virtualisation, containers and cost management.', 3, cse, 7],
    ['CS704', 'Cyber Security', 'Web application security, access control, cryptography basics and auditing.', 3, cse, 7],
    ['CS501', 'Database Management Systems', 'Relational modelling, SQL, transactions and indexing.', 4, cse, 5],
    ['EC401', 'Signals and Systems', 'Continuous and discrete signal analysis for electronics.', 4, ece, 4],
  ] as const;
  const courseIds: Record<string, number> = {};
  for (const [code, title, description, credits, dept, sem] of courseDefs) {
    courseIds[code] = await id(
      'INSERT INTO courses (code, title, description, credits, department_id, semester_number) VALUES (?, ?, ?, ?, ?, ?)',
      code,
      title,
      description,
      credits,
      dept,
      sem,
    );
  }

  // ---- Faculty assignments -------------------------------------------------
  const facultyAssignments: Array<[number, number]> = [
    [teacherBarun, courseIds['CS701']],
    [teacherBarun, courseIds['CS702']],
    [teacherSwarup, courseIds['CS703']],
    [teacherRita, courseIds['CS704']],
  ];
  for (const [teacherId, courseId] of facultyAssignments) {
    for (const sectionId of [sectionA, sectionB]) {
      await id(
        'INSERT INTO faculty_courses (teacher_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)',
        teacherId,
        courseId,
        sectionId,
        currentSemester,
      );
    }
  }

  // ---- Enrolments ----------------------------------------------------------
  const enrolledCourses = [courseIds['CS701'], courseIds['CS702'], courseIds['CS703'], courseIds['CS704']];
  for (const student of students) {
    for (const courseId of enrolledCourses) {
      await id(
        'INSERT INTO enrollments (student_id, course_id, section_id, semester_id) VALUES (?, ?, ?, ?)',
        student.id,
        courseId,
        student.section,
        currentSemester,
      );
    }
  }

  const college = {
    admin,
    hod: hodCse,
    teachers: { barun: teacherBarun, swarup: teacherSwarup, rita: teacherRita },
    cse,
    programme: btcse,
    batch: batch23,
    juniorBatch,
    semesters: semesterIds,
    sections: [sectionA, sectionB],
    courses: courseIds,
    passwordHash,
  };
  await seedStructure(college);
  await seedFinishedSemester(college);

  // ---- Timetable -----------------------------------------------------------
  const slots = [
    ['09:00', '10:00'],
    ['10:00', '11:00'],
    ['11:15', '12:15'],
    ['13:15', '14:15'],
    ['14:15', '15:15'],
  ] as const;
  const teachersByCourse: Record<number, number> = {
    [courseIds['CS701']]: teacherBarun,
    [courseIds['CS702']]: teacherBarun,
    [courseIds['CS703']]: teacherSwarup,
    [courseIds['CS704']]: teacherRita,
  };
  // Both sections share teachers, so section B runs one slot later in its own rooms.
  const slotFor = (sectionId: number, index: number) => slots[index + (sectionId === sectionB ? 1 : 0)];
  const floorFor = (sectionId: number) => (sectionId === sectionB ? 300 : 200);
  for (const sectionId of [sectionA, sectionB]) {
    for (const [index, courseId] of enrolledCourses.entries()) {
      await id(
        'INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        sectionId,
        courseId,
        teachersByCourse[courseId],
        currentSemester,
        index === 3 ? 5 : index + 1,
        slotFor(sectionId, index)[0],
        slotFor(sectionId, index)[1],
        `CSE-${floorFor(sectionId) + 1 + index}`,
      );
    }
  }

  // A second Monday class, so a day with more than one class is represented.
  for (const sectionId of [sectionA, sectionB]) {
    await id(
      'INSERT INTO timetable (section_id, course_id, teacher_id, semester_id, day_of_week, start_time, end_time, room) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      sectionId,
      courseIds['CS702'],
      teacherBarun,
      currentSemester,
      1,
      slotFor(sectionId, 2)[0],
      slotFor(sectionId, 2)[1],
      `CSE-${floorFor(sectionId) + 2}`,
    );
  }

  // ---- Class sessions and attendance --------------------------------------
  let attendanceCount = 0;
  for (const sectionId of [sectionA, sectionB]) {
    const sectionStudents = students.filter((s) => s.section === sectionId);
    for (const [courseIndex, courseId] of enrolledCourses.entries()) {
      const teacherId = teachersByCourse[courseId];
      for (let week = 6; week >= 1; week -= 1) {
        const sessionId = await id(
          'INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
          courseId,
          sectionId,
          teacherId,
          daysAgo(week * 7 - courseIndex),
          slotFor(sectionId, courseIndex)[0],
          `Week ${7 - week}: lecture and problem solving`,
          'completed',
        );
        for (const [studentIndex, student] of sectionStudents.entries()) {
          const score = (studentIndex + week * 3 + courseIndex) % 10;
          const status = score === 0 ? 'absent' : score === 4 ? 'late' : score === 9 ? 'excused' : 'present';
          await id(
            'INSERT INTO attendance (session_id, student_id, status, marked_by) VALUES (?, ?, ?, ?)',
            sessionId,
            student.id,
            status,
            teacherId,
          );
          attendanceCount += 1;
        }
      }
      // One scheduled session in the future so the teacher can mark attendance.
      await id(
        'INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
        courseId,
        sectionId,
        teacherId,
        daysAhead(2 + courseIndex),
        slots[courseIndex][0],
        'Upcoming lecture',
        'scheduled',
      );
    }
  }

  // ---- Resources -----------------------------------------------------------
  notes.push(
    { title: 'Transformer Models and Attention', courseId: courseIds['CS701'], fileName: 'transformer-attention-notes.txt', text: AI_NOTES, audience: 'students' },
    { title: 'RAG pipeline and source grounding', courseId: courseIds['CS701'], fileName: 'rag-pipeline-notes.txt', text: AI_NOTES.split('7. Retrieval-augmented generation')[1] ? `7. Retrieval-augmented generation${AI_NOTES.split('7. Retrieval-augmented generation')[1]}` : AI_NOTES, audience: 'students' },
    { title: 'Supervised learning fundamentals', courseId: courseIds['CS702'], fileName: 'supervised-learning-notes.txt', text: ML_NOTES, audience: 'students' },
    { title: 'Cloud service and deployment models', courseId: courseIds['CS703'], fileName: 'cloud-models-notes.txt', text: CLOUD_NOTES, audience: 'students' },
    { title: 'Web application security checklist', courseId: courseIds['CS704'], fileName: 'web-security-notes.txt', text: SECURITY_NOTES, audience: 'all' },
  );
  const uploaderByCourse: Record<number, number> = {
    [courseIds['CS701']]: teacherBarun,
    [courseIds['CS702']]: teacherBarun,
    [courseIds['CS703']]: teacherSwarup,
    [courseIds['CS704']]: teacherRita,
  };
  const resourceIds: number[] = [];
  for (const note of notes) {
    const stored = writeResourceFile(note.fileName.replace('.txt', ''), note.text);
    const resourceId = await id(
      `INSERT INTO resources (course_id, uploader_id, title, description, file_name, stored_name, mime_type,
         size_bytes, text_content, audience, status, index_message)
       VALUES (?, ?, ?, ?, ?, ?, 'text/plain', ?, ?, ?, 'pending', NULL)`,
      note.courseId,
      uploaderByCourse[note.courseId],
      note.title,
      'Approved subject notes for the AI tutor and revision.',
      note.fileName,
      stored,
      Buffer.byteLength(note.text, 'utf8'),
      note.text,
      note.audience,
    );
    resourceIds.push(resourceId);
  }

  // ---- Assignments and submissions ---------------------------------------
  const duePast = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString();
  const dueSoon = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
  const assignmentIds: number[] = [];
  for (const sectionId of [sectionA, sectionB]) {
    assignmentIds.push(
      await id(
        'INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks) VALUES (?, ?, ?, ?, ?, ?, ?)',
        courseIds['CS701'],
        sectionId,
        teacherBarun,
        'Explain self-attention with a worked example',
        'Write 400-600 words. Cover queries, keys, values, scaling and multi-head attention. Cite the subject notes.',
        duePast,
        20,
      ),
    );
    await id(
      'INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks) VALUES (?, ?, ?, ?, ?, ?, ?)',
      courseIds['CS702'],
      sectionId,
      teacherBarun,
      'Model evaluation report',
      'Train a small classifier on the sample dataset and report precision, recall and F1 with a confusion matrix.',
      dueSoon,
      25,
    );
    await id(
      'INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks) VALUES (?, ?, ?, ?, ?, ?, ?)',
      courseIds['CS703'],
      sectionId,
      teacherSwarup,
      'Compare IaaS, PaaS and SaaS',
      'Use one college LMS example and one cloud provider example for each service model.',
      dueSoon,
      15,
    );
    await id(
      'INSERT INTO assignments (course_id, section_id, teacher_id, title, description, due_at, max_marks) VALUES (?, ?, ?, ?, ?, ?, ?)',
      courseIds['CS704'],
      sectionId,
      teacherRita,
      'Threat model a student portal',
      'List five threats from OWASP Top 10 and one mitigation for each.',
      dueSoon,
      10,
    );
  }

  const firstAssignmentA = assignmentIds[0];
  const sectionAStudents = students.filter((s) => s.section === sectionA);
  for (const [index, student] of sectionAStudents.entries()) {
    // The fourth student and the last few have not submitted.
    if (index === 3 || index > 16) continue;
    const graded = index < 2 || index > 6;
    await id(
      'INSERT INTO submissions (assignment_id, student_id, file_name, note, status, marks, feedback, graded_by, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      firstAssignmentA,
      student.id,
      null,
      graded ? 'Self-attention explanation submitted as a note. Queries and keys produce attention weights; values are combined with those weights.' : UNMARKED_WORK[index % UNMARKED_WORK.length],
      graded ? 'reviewed' : 'submitted',
      graded ? 18 - (index % 5) * 2 : null,
      graded ? 'Clear explanation. Add the scaling factor and one multi-head example.' : null,
      graded ? teacherBarun : null,
      graded ? new Date().toISOString() : null,
    );
  }

  // ---- Announcements ------------------------------------------------------
  await id(
    `INSERT INTO announcements (author_id, title, body, audience, course_id, department_id, pinned)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    hodCse,
    'Semester 7 internal assessment schedule published',
    'The internal assessment dates for all CSE semester 7 subjects are available in the Examinations section. Report clashes to the department office within three days.',
    'department',
    null,
    cse,
    true,
  );
  await id(
    `INSERT INTO announcements (author_id, title, body, audience, course_id, department_id, pinned)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    teacherBarun,
    'AI tutor now uses the approved unit notes',
    'The course-grounded tutor indexes the two unit PDFs and notes. Answers cite the source passage. AI answers are advisory; verify before you use them in an assignment.',
    'students',
    courseIds['CS701'],
    cse,
    false,
  );
  await id(
    `INSERT INTO announcements (author_id, title, body, audience, course_id, department_id, pinned)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    teacherSwarup,
    'Cloud lab slot moved to Friday',
    'The Thursday cloud lab moves to Friday 2:15 PM in CSE-204 for this week only.',
    'students',
    courseIds['CS703'],
    cse,
    false,
  );
  const adminTwo = await insertUser('Dr. Anil Banerjee', 'admin2@smartlearn.edu', 'ADM-002', 'admin', cse, null, null, null, null);
  await id(
    `INSERT INTO announcements (author_id, title, body, audience, course_id, department_id, pinned)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    adminTwo,
    'Scheduled maintenance on Sunday',
    'SmartLearn will be unavailable from 2 AM to 4 AM on Sunday for database backup and security updates.',
    'all',
    null,
    null,
    false,
  );

  // ---- A class to mark today and an open quiz ------------------------------
  for (const sectionId of [sectionA, sectionB]) {
    await id(
      'INSERT INTO class_sessions (course_id, section_id, teacher_id, session_date, start_time, topic) VALUES (?, ?, ?, ?, ?, ?)',
      courseIds['CS701'],
      sectionId,
      teacherBarun,
      daysAgo(0),
      slotFor(sectionId, 0)[0],
      'Retrieval-augmented generation',
    );
    const questions = [
      ['mcq', 'What does each token produce in self-attention?', [['a', 'Query, key and value vectors'], ['b', 'One label'], ['c', 'A decision tree']], ['a']],
      ['true_false', 'Positional encodings tell the model the order of tokens.', [], ['true']],
      ['multiple_select', 'Which of these are decoder-only or encoder-only models?', [['a', 'GPT'], ['b', 'BERT'], ['c', 'k-means']], ['a', 'b']],
    ] as const;
    const quizId = await id(
      `INSERT INTO quizzes (course_id, section_id, semester_id, teacher_id, title, instructions, start_at, end_at,
         duration_minutes, total_marks, result_visibility, is_published)
       VALUES (?, ?, ?, ?, ?, ?, now(), now() + interval '5 days', 15, ?, 'immediate', TRUE)`,
      courseIds['CS701'],
      sectionId,
      currentSemester,
      teacherBarun,
      'Unit 3 check: attention',
      'Three short questions on the Unit 3 notes.',
      questions.length * 2,
    );
    for (const [position, [type, prompt, options, correct]] of questions.entries()) {
      await id(
        `INSERT INTO quiz_questions (quiz_id, type, prompt, options, correct_answers, marks, position)
         VALUES (?, ?, ?, ?::jsonb, ?::jsonb, 2, ?)`,
        quizId,
        type,
        prompt,
        JSON.stringify(options.map(([key, text]) => ({ key, text }))),
        JSON.stringify(correct),
        position,
      );
    }
  }

  // ---- Exams --------------------------------------------------------------
  for (const sectionId of [sectionA, sectionB]) {
    for (const [index, courseId] of enrolledCourses.entries()) {
      await id(
        'INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time, duration_minutes, room, published_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        courseId,
        sectionId,
        currentSemester,
        index < 2 ? 'midterm' : 'internal',
        daysAhead(14 + index * 2),
        index % 2 === 0 ? '10:00' : '14:00',
        120,
        `Exam Hall ${index + 1}${sectionId === sectionB ? 'B' : 'A'}`,
        teachersByCourse[courseId],
      );
    }
  }

  // ---- Completed assessments with published marks -------------------------
  // Two past assessments per enrolled course give the student result sheet and
  // the learning insights page real published marks to show.
  for (const sectionId of [sectionA, sectionB]) {
    const sectionStudents = students.filter((s) => s.section === sectionId);
    for (const [courseIndex, courseId] of enrolledCourses.entries()) {
      const assessments = [
        { type: 'internal', offset: 40, maxMarks: 25 },
        { type: 'midterm', offset: 20, maxMarks: 50 },
      ] as const;
      for (const [assessIndex, assessment] of assessments.entries()) {
        const examId = await id(
          `INSERT INTO exams (course_id, section_id, semester_id, exam_type, exam_date, start_time,
             duration_minutes, max_marks, room, published_by, results_published)
           VALUES (?, ?, ?, ?, ?, '10:00', 90, ?, 'Exam Hall 1', ?, TRUE)`,
          courseId,
          sectionId,
          currentSemester,
          assessment.type,
          daysAgo(assessment.offset + courseIndex),
          assessment.maxMarks,
          teachersByCourse[courseId],
        );
        for (const [studentIndex, student] of sectionStudents.entries()) {
          const ratio = Math.min(0.94, 0.55 + ((studentIndex + courseIndex + assessIndex) % 4) * 0.1);
          const marks = Math.round(assessment.maxMarks * ratio * 2) / 2;
          await id(
            `INSERT INTO exam_results (exam_id, student_id, marks, graded_by, graded_at, updated_at)
             VALUES (?, ?, ?, ?, now(), now())`,
            examId,
            student.id,
            marks,
            teachersByCourse[courseId],
          );
        }
      }
    }
  }

  // ---- Practice, class questions and focus time ----------------------------
  await seedPractice({
    courses: courseIds,
    resources: { CS701: resourceIds[0], CS702: resourceIds[2], CS703: resourceIds[3], CS704: resourceIds[4] },
    sectionA,
    semester: currentSemester,
    teacher: teacherBarun,
    teachers: teachersByCourse,
    arjun: students[0].id,
    classA: students.filter((s) => s.section === sectionA).map((s) => s.id),
  });

  await seedCourseMap(courseIds['CS701'], teacherBarun);

  // ---- Audit trail --------------------------------------------------------
  await id(
    'INSERT INTO audit_logs (actor_id, action, target_type, target_id, summary) VALUES (?, ?, ?, ?, ?)',
    1,
    'seed',
    'system',
    '0',
    'Demo dataset created',
  );
  await id(
    'INSERT INTO audit_logs (actor_id, action, target_type, target_id, summary) VALUES (?, ?, ?, ?, ?)',
    hodCse,
    'publish',
    'announcement',
    '1',
    'Semester 7 internal assessment schedule',
  );

  await seedPapersAndCorrections({ ai: courseIds['CS701'], ml: courseIds['CS702'] }, teacherBarun);

  console.log('Seed complete:');
  const people = await db.one<{ students: number; staff: number }>("SELECT COUNT(*) FILTER (WHERE role = 'student') AS students, COUNT(*) FILTER (WHERE role <> 'student') AS staff FROM users");
  console.log(`  ${people?.students} students, ${people?.staff} staff accounts, ${Object.keys(courseIds).length} courses`);
  console.log(`  ${attendanceCount} attendance records, ${resourceIds.length} resources`);
  console.log(`  Login with admin@smartlearn.edu / ${PASSWORD}`);

  await indexSeededResources(resourceIds);
}

async function indexSeededResources(ids: number[]): Promise<void> {
  try {
    const { indexResource } = await import('./routes/resources.routes.js');
    for (const resourceId of ids) {
      await indexResource(resourceId);
    }
    const rows = await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM resources WHERE status = 'indexed'");
    console.log(`  AI index ready for ${rows?.n ?? 0} resource(s)`);
  } catch {
    console.log('  AI service not reachable; index resources later from the teacher dashboard.');
  }
}

try {
  await run();
} catch (err) {
  console.error(err);
  process.exitCode = 1;
}
await closePool();
