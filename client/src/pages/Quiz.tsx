import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Textarea,
  Th,
  useAsync,
} from '../components/ui';
import { formatDateTime } from '../lib/format';

type QuestionType = 'mcq' | 'multiple_select' | 'true_false' | 'short_answer';

interface Question {
  id: number;
  type: QuestionType;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  correct_answers?: string[];
  marks: number;
  negative_marks: number;
  position: number;
}

interface Quiz {
  id: number;
  course_id: number;
  section_id: number;
  title: string;
  description: string | null;
  instructions: string | null;
  total_marks: number;
  passing_marks: number | null;
  start_at: string;
  end_at: string;
  duration_minutes: number;
  max_attempts: number;
  randomize: boolean;
  result_visibility: 'immediate' | 'after_release';
  is_published: boolean;
  results_released: boolean;
  code?: string;
  course_title?: string;
  section_name?: string;
  question_count?: number;
  teacher_name?: string;
}

interface Attempt {
  id: number;
  quiz_id: number;
  attempt_no: number;
  status: 'in_progress' | 'submitted' | 'evaluated';
  score: number | null;
  max_marks: number | null;
  started_at: string;
  submitted_at: string | null;
  expires_at: string;
}

interface QuizDetail {
  quiz: Quiz & { can_start: boolean };
  questions: Question[];
  attempt: Attempt | null;
  attempt_count: number;
  saved_answers: Array<{ question_id: number; answer: string[] }>;
  marked_questions?: number[];
}

export default function QuizPage() {
  const { user } = useAuth();
  if (user?.role === 'student') return <StudentQuizzes />;
  return <StaffQuizzes />;
}

function statusOf(quiz: Quiz, attempt: Attempt | undefined): { label: string; tone: 'green' | 'amber' | 'red' | 'slate' | 'blue' } {
  const now = Date.now();
  if (now < new Date(quiz.start_at).getTime()) return { label: 'Upcoming', tone: 'slate' };
  if (now > new Date(quiz.end_at).getTime()) return { label: 'Expired', tone: 'red' };
  if (attempt?.status === 'in_progress') return { label: 'In progress', tone: 'amber' };
  if (attempt) return { label: 'Submitted', tone: 'blue' };
  return { label: 'Available', tone: 'green' };
}

// ---- Student ---------------------------------------------------------------

function StudentQuizzes() {
  const [openId, setOpenId] = useState<number | null>(null);
  const { data, loading, error, reload } = useAsync(
    () =>
      api.get<{ quizzes: Quiz[]; attempts: Attempt[] }>('/quizzes'),
    [],
  );

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (openId) return <StudentQuizRunner quizId={openId} onExit={() => { setOpenId(null); reload(); }} />;

  const quizzes = data?.quizzes ?? [];
  const attempts = data?.attempts ?? [];

  return (
    <div>
      <PageHeader title="Quizzes" description="Published quizzes for your enrolled courses. Results appear when your teacher releases them." />
      {quizzes.length === 0 ? (
        <Card>
          <EmptyState title="No quizzes yet" description="A quiz appears here after your teacher publishes it." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {quizzes.map((quiz) => {
            const attempt = attempts.find((row) => row.quiz_id === quiz.id);
            const status = statusOf(quiz, attempt);
            return (
              <Card key={quiz.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{quiz.title}</p>
                    <p className="text-xs text-slate-500">
                      {quiz.code} · {quiz.course_title} · Section {quiz.section_name}
                    </p>
                  </div>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                  <div><dt className="text-slate-400">Marks</dt><dd>{quiz.total_marks}</dd></div>
                  <div><dt className="text-slate-400">Duration</dt><dd>{quiz.duration_minutes} min</dd></div>
                  <div><dt className="text-slate-400">Closes</dt><dd>{formatDateTime(quiz.end_at)}</dd></div>
                  <div><dt className="text-slate-400">Attempts</dt><dd>{quiz.max_attempts}</dd></div>
                </dl>
                {attempt?.score !== null && attempt?.score !== undefined ? (
                  <p className="mt-3 text-sm font-medium text-emerald-700">
                    Score: {attempt.score} / {attempt.max_marks ?? quiz.total_marks}
                  </p>
                ) : null}
                <Button className="mt-4" variant="secondary" onClick={() => setOpenId(quiz.id)}>
                  {attempt?.status === 'in_progress' ? 'Continue attempt' : 'Open quiz'}
                </Button>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StudentQuizRunner({ quizId, onExit }: { quizId: number; onExit: () => void }) {
  const detail = useAsync(() => api.get<QuizDetail>(`/quizzes/${quizId}`), [quizId]);
  const [answers, setAnswers] = useState<Record<number, string[]>>({});
  const [marked, setMarked] = useState<number[]>([]);
  const [paletteFilter, setPaletteFilter] = useState<'all' | 'answered' | 'unanswered' | 'marked'>('all');
  const [current, setCurrent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<Attempt | null>(null);
  const autoSubmitted = useRef(false);
  const answersRef = useRef<Record<number, string[]>>({});
  answersRef.current = answers;

  const quiz = detail.data?.quiz;
  const attempt = submitted ?? detail.data?.attempt ?? null;
  const questions = useMemo(
    () => (quiz?.randomize ? detail.data?.questions ?? [] : [...(detail.data?.questions ?? [])].sort((a, b) => a.position - b.position)),
    [detail.data, quiz?.randomize],
  );

  useEffect(() => {
    if (!detail.data) return;
    const initial: Record<number, string[]> = {};
    detail.data.saved_answers.forEach((row) => {
      initial[row.question_id] = row.answer ?? [];
    });
    setAnswers(initial);
    setMarked((detail.data.marked_questions ?? []).map(Number));
  }, [detail.data]);

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return;
    const tick = () => {
      const remaining = Math.max(0, Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0 && !autoSubmitted.current) {
        autoSubmitted.current = true;
        void submit(true);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt?.id, attempt?.expires_at, attempt?.status]);

  // Auto-save answers shortly after a change.
  const savedSnapshot = useRef<string>('');
  useEffect(() => {
    // Save marks even when no answer is selected yet.
    if (!attempt || attempt.status !== 'in_progress') return;
    const payload = JSON.stringify({
      answers: Object.entries(answers).map(([questionId, answer]) => ({ question_id: Number(questionId), answer })),
      marked,
    });
    if (payload === savedSnapshot.current) return;
    const timer = window.setTimeout(() => {
      savedSnapshot.current = payload;
      void api
        .put(`/quiz-attempts/${attempt.id}`, {
          answers: Object.entries(answers).map(([questionId, answer]) => ({ question_id: Number(questionId), answer })),
          marked_question_ids: marked,
        })
        .catch(() => undefined);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [answers, marked, attempt]);

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      await api.post(`/quizzes/${quizId}/attempts`, {});
      detail.reload();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(auto = false) {
    if (!attempt || busy) return;
    if (!auto && !window.confirm('Submit this attempt? You cannot change answers after this.')) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.put(`/quiz-attempts/${attempt.id}`, {
        answers: Object.entries(answersRef.current).map(([questionId, answer]) => ({
          question_id: Number(questionId),
          answer,
        })),
        marked_question_ids: marked,
      });
      const result = await api.post<{ attempt: Attempt }>(`/quiz-attempts/${attempt.id}/submit`, {});
      setSubmitted(result.attempt);
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (detail.loading) return <LoadingBlock />;
  if (detail.error) return <Alert>{detail.error}</Alert>;
  if (!quiz) return null;

  if (!attempt) {
    return (
      <div>
        <PageHeader title={quiz.title} back={<button className="mb-2 text-sm text-brand-600 hover:underline" onClick={onExit}>← All quizzes</button>} />
        {problem ? <Alert>{problem}</Alert> : null}
        <Card className="p-6">
          <p className="text-sm text-slate-600">{quiz.description || 'No description.'}</p>
          {quiz.instructions ? <p className="mt-2 whitespace-pre-wrap text-sm text-slate-500">{quiz.instructions}</p> : null}
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-slate-400">Duration</dt><dd>{quiz.duration_minutes} minutes</dd></div>
            <div><dt className="text-xs text-slate-400">Total marks</dt><dd>{quiz.total_marks}</dd></div>
            <div><dt className="text-xs text-slate-400">Attempts used</dt><dd>{detail.data?.attempt_count ?? 0} of {quiz.max_attempts}</dd></div>
            <div><dt className="text-xs text-slate-400">Closes</dt><dd>{formatDateTime(quiz.end_at)}</dd></div>
          </dl>
          <Button className="mt-5" onClick={() => void start()} loading={busy} disabled={!quiz.can_start}>
            {quiz.can_start ? 'Start attempt' : 'Not open for an attempt'}
          </Button>
        </Card>
      </div>
    );
  }

  if (attempt.status !== 'in_progress') {
    const visible = quiz.results_released || quiz.result_visibility === 'immediate';
    return (
      <div>
        <PageHeader title={quiz.title} back={<button className="mb-2 text-sm text-brand-600 hover:underline" onClick={onExit}>← All quizzes</button>} />
        <Card className="p-6">
          <Badge tone="blue">Submitted</Badge>
          <p className="mt-3 text-sm text-slate-600">Submitted {attempt.submitted_at ? formatDateTime(attempt.submitted_at) : ''}.</p>
          {visible ? (
            <p className="mt-2 text-lg font-semibold text-slate-900">
              Score: {attempt.score ?? 0} / {attempt.max_marks ?? quiz.total_marks}
            </p>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Your teacher will release the result later.</p>
          )}
          {visible
            ? questions.map((question) => {
                const given = answers[question.id] ?? [];
                const correct = question.correct_answers ?? [];
                const ok = correct.length > 0 && given.length === correct.length && correct.every((value) => given.includes(value));
                return (
                  <div key={question.id} className="mt-4 rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-medium text-slate-800">{question.prompt}</p>
                    <p className="mt-1 text-xs text-slate-500">Your answer: {given.join(', ') || 'Not answered'}</p>
                    {correct.length ? (
                      <p className={`text-xs ${ok ? 'text-emerald-700' : 'text-rose-600'}`}>Correct answer: {correct.join(', ')}</p>
                    ) : null}
                  </div>
                );
              })
            : null}
          <Button className="mt-4" variant="secondary" onClick={onExit}>Back to quizzes</Button>
        </Card>
      </div>
    );
  }

  const question = questions[current];
  const answeredCount = questions.filter((item) => (answers[item.id] ?? []).some((value) => value.trim() !== '')).length;
  const remaining = secondsLeft ?? 0;
  const isMarked = question ? marked.includes(question.id) : false;
  const paletteQuestions = questions.filter((item) => {
    const answered = (answers[item.id] ?? []).some((value) => value.trim() !== '');
    if (paletteFilter === 'answered') return answered;
    if (paletteFilter === 'unanswered') return !answered;
    if (paletteFilter === 'marked') return marked.includes(item.id);
    return true;
  });

  function setAnswer(questionId: number, value: string[], multi: boolean) {
    setAnswers((prev) => {
      if (multi) {
        const currentValue = prev[questionId] ?? [];
        return {
          ...prev,
          [questionId]: currentValue.includes(value[0])
            ? currentValue.filter((item) => item !== value[0])
            : [...currentValue, value[0]],
        };
      }
      return { ...prev, [questionId]: value };
    });
  }

  return (
    <div>
      <PageHeader
        title={quiz.title}
        description={`Question ${current + 1} of ${questions.length} · ${answeredCount} answered`}
        actions={
          <span className={`rounded-full px-3 py-1 text-sm font-medium ${remaining <= 60 ? 'bg-rose-50 text-rose-700' : 'bg-brand-50 text-brand-700'}`}>
            {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')} left
          </span>
        }
      />
      {problem ? <Alert>{problem}</Alert> : null}
      {!question ? (
        <EmptyState title="This quiz has no questions" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge tone="slate">{question.type.replace('_', ' ')}</Badge>
                {isMarked ? <Badge tone="purple">Marked for review</Badge> : null}
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500">{question.marks} mark(s)</span>
                <button
                  type="button"
                  onClick={() =>
                    setMarked((prev) =>
                      prev.includes(question.id) ? prev.filter((id) => id !== question.id) : [...prev, question.id],
                    )
                  }
                  className={`rounded-md border px-2 py-1 text-xs ${
                    isMarked ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {isMarked ? 'Unmark' : 'Mark for review'}
                </button>
              </div>
            </div>
            <p className="mt-3 text-base font-medium text-slate-900">{question.prompt}</p>
            <div className="mt-4 space-y-2">
              {question.type === 'short_answer' ? (
                <Textarea
                  rows={5}
                  value={(answers[question.id] ?? [''])[0] ?? ''}
                  onChange={(event) => setAnswer(question.id, [event.target.value], false)}
                  placeholder="Type your answer"
                />
              ) : (
                (question.type === 'true_false'
                  ? [{ key: 'true', text: 'True' }, { key: 'false', text: 'False' }]
                  : question.options
                ).map((option) => {
                  const selected = (answers[question.id] ?? []).includes(option.key);
                  const multi = question.type === 'multiple_select';
                  return (
                    <label
                      key={option.key}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                        selected ? 'border-brand-400 bg-brand-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type={multi ? 'checkbox' : 'radio'}
                        name={`q-${question.id}`}
                        checked={selected}
                        onChange={() => setAnswer(question.id, [option.key], multi)}
                        className="h-4 w-4"
                      />
                      {option.text}
                    </label>
                  );
                })
              )}
            </div>
            <div className="mt-5 flex flex-wrap justify-between gap-2">
              <Button variant="secondary" onClick={() => setCurrent((n) => Math.max(0, n - 1))} disabled={current === 0}>
                Previous
              </Button>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setCurrent((n) => Math.min(questions.length - 1, n + 1))} disabled={current >= questions.length - 1}>
                  Next
                </Button>
                <Button onClick={() => void submit()} loading={busy}>Submit quiz</Button>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-400">Answers save automatically. The timer comes from the server and does not reset on refresh.</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Questions</p>
            <Select
              className="mt-2 text-xs"
              value={paletteFilter}
              onChange={(event) => setPaletteFilter(event.target.value as typeof paletteFilter)}
              aria-label="Filter questions"
            >
              <option value="all">All questions</option>
              <option value="answered">Answered</option>
              <option value="unanswered">Unanswered</option>
              <option value="marked">Marked for review</option>
            </Select>
            <div className="mt-2 grid grid-cols-5 gap-1.5">
              {paletteQuestions.map((item) => {
                const index = questions.indexOf(item);
                const done = (answers[item.id] ?? []).some((value) => value.trim() !== '');
                const review = marked.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCurrent(index)}
                    aria-label={`Go to question ${index + 1}${review ? ', marked for review' : ''}`}
                    className={`h-8 rounded-md text-xs font-medium ${
                      index === current
                        ? 'bg-brand-600 text-white'
                        : review && done
                          ? 'bg-violet-200 text-violet-900'
                          : review
                            ? 'bg-violet-100 text-violet-800'
                            : done
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {index + 1}
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-slate-400">
              Green = answered, violet = marked for review. Marked questions are not submitted as answered.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}

// ---- Staff -----------------------------------------------------------------

function StaffQuizzes() {
  const { user } = useAuth();
  const [courseId, setCourseId] = useState<number | ''>('');
  const [selected, setSelected] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const quizzes = useAsync(
    () => api.get<{ quizzes: Quiz[] }>(`/quizzes${courseId ? `?course_id=${courseId}` : ''}`),
    [courseId],
  );
  const canManage = user?.role === 'teacher' || user?.role === 'admin';

  if (selected) {
    return (
      <QuizManager
        quizId={selected}
        canManage={canManage}
        onBack={() => {
          setSelected(null);
          quizzes.reload();
        }}
      />
    );
  }

  return (
    <div>
      <PageHeader
        title="Quizzes"
        description="Create quizzes, add questions and release results. Students see a quiz only after it is published."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value) || '')} aria-label="Filter by course">
              <option value="">All my courses</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>{course.code}</option>
              ))}
            </Select>
            {canManage ? <Button onClick={() => setCreating(true)}>New quiz</Button> : null}
          </div>
        }
      />
      {message ? <Alert tone="green">{message}</Alert> : null}
      {quizzes.loading ? <LoadingBlock /> : null}
      {quizzes.error ? <Alert>{quizzes.error}</Alert> : null}
      <Card>
        <CardHeader title="Quiz list" subtitle="Published and draft quizzes" />
        {(quizzes.data?.quizzes ?? []).length === 0 ? (
          <EmptyState title="No quizzes" description={canManage ? 'Create the first quiz.' : 'No quiz has been published for these courses.'} />
        ) : (
          <Table className="min-w-[720px]">
            <thead>
              <tr>
                <Th>Quiz</Th>
                <Th>Course</Th>
                <Th>Window</Th>
                <Th>Marks</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {(quizzes.data?.quizzes ?? []).map((quiz) => (
                <tr key={quiz.id}>
                  <Td>
                    <p className="font-medium text-slate-800">{quiz.title}</p>
                    <p className="text-xs text-slate-500">{quiz.question_count ?? 0} questions · {quiz.duration_minutes} min</p>
                  </Td>
                  <Td className="text-xs">{quiz.code} · Sec {quiz.section_name}</Td>
                  <Td className="text-xs">{formatDateTime(quiz.start_at)}<br />to {formatDateTime(quiz.end_at)}</Td>
                  <Td className="text-xs">{quiz.total_marks}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={quiz.is_published ? 'green' : 'slate'}>{quiz.is_published ? 'Published' : 'Draft'}</Badge>
                      {quiz.results_released ? <Badge tone="blue">Results out</Badge> : null}
                    </div>
                  </Td>
                  <Td>
                    <Button size="sm" variant="secondary" onClick={() => setSelected(quiz.id)}>Open</Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {creating ? (
        <CreateQuizModal
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setMessage('Quiz created as a draft. Add questions, then publish.');
            setSelected(id);
          }}
        />
      ) : null}
    </div>
  );
}

function CreateQuizModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const catalog = useAsync(() => api.get<{ sections: Array<{ id: number; name: string }> }>('/catalog'), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ id: number }>('/quizzes', {
        course_id: Number(form.get('course_id')),
        section_id: Number(form.get('section_id')),
        title: form.get('title'),
        description: form.get('description'),
        instructions: form.get('instructions'),
        start_at: form.get('start_at'),
        end_at: form.get('end_at'),
        duration_minutes: Number(form.get('duration_minutes')),
        max_attempts: Number(form.get('max_attempts')),
        randomize: form.get('randomize') === 'on',
        result_visibility: form.get('result_visibility'),
        passing_marks: form.get('passing_marks') ? Number(form.get('passing_marks')) : null,
      });
      onCreated(result.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="New quiz" width="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Title"><Input name="title" required minLength={2} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Course">
            <Select name="course_id" required defaultValue="">
              <option value="">Select course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>{course.code}</option>
              ))}
            </Select>
          </Field>
          <Field label="Section">
            <Select name="section_id" required defaultValue="">
              <option value="">Select section</option>
              {(catalog.data?.sections ?? []).map((section) => (
                <option key={section.id} value={section.id}>{section.name}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Description"><Input name="description" /></Field>
        <Field label="Instructions"><Textarea name="instructions" rows={2} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Opens"><Input name="start_at" type="datetime-local" required /></Field>
          <Field label="Closes"><Input name="end_at" type="datetime-local" required /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Duration (min)"><Input name="duration_minutes" type="number" min={1} max={300} defaultValue={30} /></Field>
          <Field label="Attempts"><Input name="max_attempts" type="number" min={1} max={5} defaultValue={1} /></Field>
          <Field label="Passing marks"><Input name="passing_marks" type="number" min={0} /></Field>
        </div>
        <Field label="Result visibility">
          <Select name="result_visibility" defaultValue="after_release">
            <option value="after_release">After the teacher releases results</option>
            <option value="immediate">Show the score at once</option>
          </Select>
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="randomize" className="h-4 w-4" /> Shuffle questions for each student
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Create draft</Button>
        </div>
      </form>
    </Modal>
  );
}

function QuizManager({ quizId, canManage, onBack }: { quizId: number; canManage: boolean; onBack: () => void }) {
  const detail = useAsync(() => api.get<QuizDetail>(`/quizzes/${quizId}`), [quizId]);
  const attempts = useAsync(
    () => (canManage ? api.get<{ attempts: Array<Attempt & { full_name: string; institutional_id: string }>; not_attempted: Array<{ id: number; full_name: string; institutional_id: string }>; stats: { participants: number; average: number | null; highest: number | null; lowest: number | null; total_students: number } }>(`/quizzes/${quizId}/attempts`) : Promise.resolve(null)),
    [quizId, canManage],
  );
  const [questionOpen, setQuestionOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState<number | null>(null);

  const quiz = detail.data?.quiz;

  async function togglePublish(publish: boolean) {
    setProblem(null);
    try {
      await api.put(`/quizzes/${quizId}`, { is_published: publish });
      setMessage(publish ? 'Quiz published. Eligible students can see it.' : 'Quiz moved back to draft.');
      detail.reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function release() {
    if (!window.confirm('Release results to students?')) return;
    setProblem(null);
    try {
      await api.put(`/quizzes/${quizId}`, { results_released: true });
      setMessage('Results released.');
      detail.reload();
      attempts.reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function removeQuestion(id: number) {
    if (!window.confirm('Remove this question?')) return;
    try {
      await api.del(`/quiz-questions/${id}`);
      detail.reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  if (detail.loading) return <LoadingBlock />;
  if (detail.error) return <Alert>{detail.error}</Alert>;
  if (!quiz) return null;

  return (
    <div>
      <PageHeader
        title={quiz.title}
        description={`${quiz.code ?? ''} · Section ${quiz.section_name ?? ''} · ${quiz.total_marks} marks · ${quiz.duration_minutes} minutes`}
        back={<button className="mb-2 text-sm text-brand-600 hover:underline" onClick={onBack}>← All quizzes</button>}
        actions={
          canManage ? (
            <>
              <Button variant="secondary" onClick={() => setQuestionOpen(true)}>Add question</Button>
              {quiz.is_published ? (
                <Button variant="secondary" onClick={() => void togglePublish(false)}>Unpublish</Button>
              ) : (
                <Button onClick={() => void togglePublish(true)}>Publish</Button>
              )}
              <Button variant="secondary" onClick={() => void release()}>Release results</Button>
            </>
          ) : null
        }
      />
      {problem ? <Alert>{problem}</Alert> : null}
      {message ? <Alert tone="green">{message}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs uppercase text-slate-500">Status</p>
          <p className="mt-1 text-sm font-medium">{quiz.is_published ? 'Published' : 'Draft'}</p>
          <p className="text-xs text-slate-500">{quiz.results_released ? 'Results released' : 'Results not released'}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-slate-500">Window</p>
          <p className="mt-1 text-xs">{formatDateTime(quiz.start_at)}</p>
          <p className="text-xs">to {formatDateTime(quiz.end_at)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase text-slate-500">Attempts</p>
          <p className="mt-1 text-sm font-medium">{attempts.data?.stats.participants ?? 0} of {attempts.data?.stats.total_students ?? 0}</p>
          <p className="text-xs text-slate-500">Average {attempts.data?.stats.average !== null && attempts.data?.stats.average !== undefined ? Math.round(attempts.data.stats.average * 10) / 10 : '—'}</p>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Questions" subtitle="Correct answers are never sent to students before release." />
        {(detail.data?.questions ?? []).length === 0 ? (
          <EmptyState title="No questions" description="Add your first question." />
        ) : (
          <Table className="min-w-[640px]">
            <thead>
              <tr>
                <Th>#</Th>
                <Th>Question</Th>
                <Th>Type</Th>
                <Th>Marks</Th>
                {canManage ? <Th /> : null}
              </tr>
            </thead>
            <tbody>
              {(detail.data?.questions ?? []).map((question, index) => (
                <tr key={question.id}>
                  <Td>{index + 1}</Td>
                  <Td className="max-w-md text-sm">{question.prompt}</Td>
                  <Td className="text-xs capitalize">{question.type.replace('_', ' ')}</Td>
                  <Td className="text-xs">
                    {question.marks}
                    {question.negative_marks ? ` (−${question.negative_marks})` : ''}
                  </Td>
                  {canManage ? (
                    <Td>
                      <button className="text-xs text-rose-600 hover:underline" onClick={() => void removeQuestion(question.id)}>
                        Remove
                      </button>
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {canManage ? (
        <Card className="mt-4">
          <CardHeader title="Attempts" subtitle="Scores come from server-side evaluation." />
          {attempts.loading ? <LoadingBlock /> : null}
          {attempts.error ? <Alert>{attempts.error}</Alert> : null}
          {(attempts.data?.attempts ?? []).length === 0 ? (
            <EmptyState title="No attempts yet" />
          ) : (
            <Table className="min-w-[640px]">
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Status</Th>
                  <Th>Score</Th>
                  <Th>Submitted</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {(attempts.data?.attempts ?? []).map((attempt) => (
                  <tr key={attempt.id}>
                    <Td className="text-sm">{attempt.full_name}<p className="text-xs text-slate-500">{attempt.institutional_id}</p></Td>
                    <Td className="text-xs">{attempt.status}</Td>
                    <Td className="text-xs">{attempt.score ?? '—'} / {attempt.max_marks ?? quiz.total_marks}</Td>
                    <Td className="text-xs">{attempt.submitted_at ? formatDateTime(attempt.submitted_at) : 'In progress'}</Td>
                    <Td>
                      {(detail.data?.questions ?? []).some((question) => question.type === 'short_answer') && attempt.status === 'submitted' ? (
                        <button className="text-xs text-brand-600 hover:underline" onClick={() => setEvaluating(attempt.id)}>
                          Evaluate
                        </button>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {(attempts.data?.not_attempted ?? []).length > 0 ? (
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Not attempted: {attempts.data?.not_attempted.map((row) => row.full_name).join(', ')}
            </p>
          ) : null}
        </Card>
      ) : null}

      {questionOpen ? (
        <QuestionModal
          quizId={quizId}
          onClose={() => setQuestionOpen(false)}
          onSaved={() => {
            setQuestionOpen(false);
            setMessage('Question added.');
            detail.reload();
          }}
        />
      ) : null}

      {evaluating ? (
        <EvaluateModal
          attemptId={evaluating}
          onClose={() => setEvaluating(null)}
          onSaved={() => {
            setEvaluating(null);
            setMessage('Attempt evaluated.');
            detail.reload();
            attempts.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function QuestionModal({ quizId, onClose, onSaved }: { quizId: number; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<QuestionType>('mcq');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      let options: Array<{ key: string; text: string }> = [];
      let correctAnswers: string[] = [];
      if (type === 'mcq' || type === 'multiple_select') {
        options = ['a', 'b', 'c', 'd']
          .map((key) => ({ key, text: String(form.get(`option_${key}`) ?? '').trim() }))
          .filter((option) => option.text.length > 0);
        correctAnswers =
          type === 'mcq'
            ? [String(form.get('correct_radio') ?? '')].filter((key) => key.length > 0)
            : options.map((option) => option.key).filter((key) => form.get(`correct_${key}`) === 'on');
      } else if (type === 'true_false') {
        correctAnswers = [String(form.get('correct_tf') ?? 'true')];
      }
      await api.post(`/quizzes/${quizId}/questions`, {
        type,
        prompt: form.get('prompt'),
        options,
        correct_answers: correctAnswers,
        marks: Number(form.get('marks')),
        negative_marks: Number(form.get('negative_marks')),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Add question" width="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Type">
          <Select value={type} onChange={(event) => setType(event.target.value as QuestionType)}>
            <option value="mcq">Multiple choice (one answer)</option>
            <option value="multiple_select">Multiple select</option>
            <option value="true_false">True or false</option>
            <option value="short_answer">Short answer</option>
          </Select>
        </Field>
        <Field label="Question"><Textarea name="prompt" rows={3} required minLength={3} /></Field>
        {type === 'mcq' || type === 'multiple_select' ? (
          <div className="space-y-2">
            {['a', 'b', 'c', 'd'].map((key) => (
              <div key={key} className="flex items-center gap-2">
                <input type={type === 'mcq' ? 'radio' : 'checkbox'} name={type === 'mcq' ? 'correct_radio' : `correct_${key}`} value={key} className="h-4 w-4" />
                <span className="w-4 text-xs uppercase text-slate-500">{key}</span>
                <Input name={`option_${key}`} placeholder={`Option ${key.toUpperCase()}`} />
              </div>
            ))}
            <p className="text-xs text-slate-400">
              {type === 'mcq' ? 'Use the radio button to mark the one correct option.' : 'Tick every correct option.'}
            </p>
          </div>
        ) : null}
        {type === 'true_false' ? (
          <Field label="Correct answer">
            <Select name="correct_tf" defaultValue="true">
              <option value="true">True</option>
              <option value="false">False</option>
            </Select>
          </Field>
        ) : null}
        {type === 'short_answer' ? (
          <p className="text-xs text-slate-500">Short answers are marked by the teacher after submission.</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Marks"><Input name="marks" type="number" min={0.5} step="0.5" defaultValue={1} required /></Field>
          <Field label="Negative marks"><Input name="negative_marks" type="number" min={0} step="0.5" defaultValue={0} /></Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Add question</Button>
        </div>
      </form>
    </Modal>
  );
}

function EvaluateModal({ attemptId, onClose, onSaved }: { attemptId: number; onClose: () => void; onSaved: () => void }) {
  const detail = useAsync(
    () =>
      api.get<{
        questions: Question[];
        answers: Array<{ question_id: number; answer: string[]; awarded_marks: number | null; feedback: string | null }>;
        student: { full_name: string; institutional_id: string };
      }>(`/quiz-attempts/${attemptId}/detail`),
    [attemptId],
  );
  const [awards, setAwards] = useState<Record<number, string>>({});
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shortAnswers = (detail.data?.questions ?? []).filter((question) => question.type === 'short_answer');

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/quiz-attempts/${attemptId}/evaluate`, {
        feedback,
        answers: shortAnswers.map((question) => ({
          question_id: question.id,
          awarded_marks: Number(awards[question.id] ?? 0),
        })),
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Evaluate short answers" width="max-w-xl">
      {detail.loading ? <LoadingBlock /> : null}
      {detail.error ? <Alert>{detail.error}</Alert> : null}
      {detail.data ? (
        <div className="space-y-3">
          {error ? <Alert>{error}</Alert> : null}
          <p className="text-sm text-slate-600">{detail.data.student.full_name} · {detail.data.student.institutional_id}</p>
          {shortAnswers.length === 0 ? <p className="text-sm text-slate-500">No short-answer questions in this quiz.</p> : null}
          {shortAnswers.map((question) => {
            const answer = detail.data?.answers.find((row) => row.question_id === question.id);
            return (
              <div key={question.id} className="rounded-lg border border-slate-200 p-3">
                <p className="text-sm font-medium text-slate-800">{question.prompt}</p>
                <p className="mt-1 text-xs text-slate-500">Answer: {(answer?.answer ?? []).join(' ') || 'Not answered'}</p>
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    max={question.marks}
                    step="0.5"
                    value={awards[question.id] ?? ''}
                    onChange={(event) => setAwards((prev) => ({ ...prev, [question.id]: event.target.value }))}
                    className="w-24"
                    aria-label={`Marks for ${question.prompt}`}
                  />
                  <span className="text-xs text-slate-500">of {question.marks}</span>
                </div>
              </div>
            );
          })}
          <Field label="Overall feedback"><Textarea rows={2} value={feedback} onChange={(event) => setFeedback(event.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button onClick={() => void save()} loading={busy} disabled={shortAnswers.length === 0}>Save evaluation</Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
