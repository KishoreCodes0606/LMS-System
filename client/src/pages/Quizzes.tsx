import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Reveal, RevealItem } from '../components/motion';
import { DeepPanel, DraftQuestions, type DraftQuestion } from '../components/parts';
import { Alert, Badge, Button, LoadingBlock, Modal, Select, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';

interface Quiz {
  id: number;
  title: string;
  status: 'draft' | 'approved' | 'rejected';
  created_at: string;
  created_by_name: string;
  course_id: number;
  code: string;
  course_title: string;
  questions_json: string;
}

interface Course {
  id: number;
  code: string;
  title: string;
}

interface Resource {
  id: number;
  title: string;
  status: string;
}

export default function QuizzesPage() {
  const { data, loading, error, reload } = useAsync(() => api.get<{ quizzes: Quiz[] }>('/ai/quizzes'), []);
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [open, setOpen] = useState<Quiz | null>(null);
  const [courseId, setCourseId] = useState<number | ''>('');
  const [resourceId, setResourceId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [insight, setInsight] = useState<{ course: string; text: string; provider: string } | null>(null);

  const resources = useAsync(
    () => (courseId ? api.get<{ resources: Resource[] }>(`/resources?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );

  async function generate() {
    if (!resourceId) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.post('/ai/quiz', { resource_id: resourceId, count: 5 });
      setNotice({ tone: 'green', text: 'Five questions are drafted. Check them below.' });
      reload();
    } catch (err) {
      setNotice({ tone: 'red', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function runInsights() {
    if (!courseId) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.post<{ insights: string; provider: string }>('/ai/insights', { course_id: courseId });
      const course = (courses.data?.courses ?? []).find((item) => item.id === courseId);
      setInsight({ course: course?.code ?? 'Course', text: result.insights, provider: result.provider });
    } catch (err) {
      setNotice({ tone: 'red', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function review(status: 'approved' | 'rejected') {
    if (!open) return;
    setBusy(true);
    try {
      await api.post(`/ai/quizzes/${open.id}/review`, { status });
      setOpen(null);
      reload();
    } finally {
      setBusy(false);
    }
  }

  const drafts = data?.quizzes ?? [];
  const waiting = drafts.filter((row) => row.status === 'draft');
  const done = drafts.filter((row) => row.status !== 'draft');
  const materials = (resources.data?.resources ?? []).filter((row) => row.status === 'indexed');

  return (
    <div>
      <DeepPanel className="aurora">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Question drafts</h1>
        <p className="mt-2 max-w-2xl text-on-deep">Questions are written only from the material you choose. Nothing reaches students until you approve it.</p>
        <div className="mt-6 grid items-end gap-3 md:grid-cols-[1fr_1.4fr_auto_auto]">
          <label className="text-xs text-on-deep-soft">
            <span className="mb-1.5 block">Course</span>
            <Select
              className="text-ink"
              value={courseId}
              onChange={(event) => {
                setCourseId(Number(event.target.value) || '');
                setResourceId('');
                setInsight(null);
              }}
            >
              <option value="">Choose a course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs text-on-deep-soft">
            <span className="mb-1.5 block">Material</span>
            <Select className="text-ink" value={resourceId} onChange={(event) => setResourceId(Number(event.target.value) || '')} disabled={!courseId}>
              <option value="">{courseId && resources.data && !materials.length ? 'No readable material in this course' : 'Choose a material'}</option>
              {materials.map((resource) => (
                <option key={resource.id} value={resource.id}>
                  {resource.title}
                </option>
              ))}
            </Select>
          </label>
          <Button onClick={() => void generate()} loading={busy} disabled={!resourceId} className="disabled:bg-white/10! disabled:text-on-deep-soft!">
            <Sparkles size={17} aria-hidden />
            Draft 5 questions
          </Button>
          <Button variant="secondary" onClick={() => void runInsights()} disabled={!courseId || busy}>
            Course summary
          </Button>
        </div>
      </DeepPanel>

      {notice ? <div className="mt-4"><Alert tone={notice.tone}>{notice.text}</Alert></div> : null}
      {insight ? (
        <section className="ai-draft mt-5 p-5">
          <p className="mb-2 text-xs font-medium text-violet-ink">Course summary for {insight.course}, not a record</p>
          <p className="whitespace-pre-wrap leading-[1.75]">{insight.text}</p>
        </section>
      ) : null}
      {loading && !data ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}

      <DraftList title="To check" empty="No drafts are waiting for you." rows={waiting} onOpen={setOpen} />
      {done.length ? <DraftList title="Checked" empty="" rows={done} onOpen={setOpen} /> : null}

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title ?? ''} width="max-w-2xl">
        <p className="mb-4 text-sm text-muted">Check that each answer is right and fits the syllabus. Once approved, students in this course see these questions in practice, with answers.</p>
        <DraftQuestions questions={open ? (JSON.parse(open.questions_json) as DraftQuestion[]) : []} />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => void review('rejected')} loading={busy}>
            Reject
          </Button>
          <Button onClick={() => void review('approved')} loading={busy}>
            Approve
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function DraftList({ title, empty, rows, onOpen }: { title: string; empty: string; rows: Quiz[]; onOpen: (quiz: Quiz) => void }) {
  return (
    <section className="mt-7" aria-label={title}>
      <h2 className="mb-3 text-lg font-semibold">
        {title} <span className="ml-1 text-sm font-normal tabular-nums text-muted">{rows.length}</span>
      </h2>
      {rows.length === 0 ? <p className="text-muted">{empty}</p> : null}
      <Reveal className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((quiz) => (
          <RevealItem key={quiz.id}>
            <button type="button" onClick={() => onOpen(quiz)} className={cn('lift flex h-full w-full flex-col p-5 text-left', quiz.status === 'approved' ? 'sheet' : 'ai-draft')}>
              <span className="flex w-full justify-between gap-3 text-xs text-muted">
                {quiz.code}
                <Badge tone={quiz.status === 'approved' ? 'green' : quiz.status === 'rejected' ? 'red' : 'purple'}>{{ approved: 'Approved', rejected: 'Rejected', draft: 'To check' }[quiz.status]}</Badge>
              </span>
              <span className="mt-2 font-medium leading-snug">{quiz.title}</span>
              <span className="mt-auto pt-5 text-xs text-muted">
                {(JSON.parse(quiz.questions_json) as DraftQuestion[]).length} questions, {formatDateTime(quiz.created_at)}
              </span>
            </button>
          </RevealItem>
        ))}
      </Reveal>
    </section>
  );
}
