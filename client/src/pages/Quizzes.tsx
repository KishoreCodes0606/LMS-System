import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Reveal, RevealItem } from '../components/motion';
import { DraftReview, draftSummary, type QuestionDraft } from '../components/DraftReview';
import { DeepPanel } from '../components/parts';
import { Alert, Badge, Button, LoadingBlock, Select, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import type { MapData } from './CourseMap';
import { formatDateTime } from '../lib/format';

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
  const { data, loading, error, reload } = useAsync(() => api.get<{ quizzes: QuestionDraft[] }>('/ai/quizzes'), []);
  const [params, setParams] = useSearchParams();
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [open, setOpen] = useState<QuestionDraft | null>(null);
  // A concept of the course map can bring the teacher here.
  const [courseId, setCourseId] = useState<number | ''>(Number(params.get('course')) || '');
  const [about, setAbout] = useState(params.get('concept') ? `c${params.get('concept')}` : '');
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [insight, setInsight] = useState<{ course: string; text: string; provider: string } | null>(null);

  const resources = useAsync(
    () => (courseId ? api.get<{ resources: Resource[] }>(`/resources?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );
  const map = useAsync(() => (courseId ? api.get<MapData>(`/courses/${courseId}/map`) : Promise.resolve(null)), [courseId]);
  const units = map.data?.approved?.units ?? [];

  async function generate() {
    if (!about) return;
    setWriting(true);
    setNotice(null);
    try {
      const target = { [about[0] === 'c' ? 'concept_id' : 'resource_id']: Number(about.slice(1)) };
      const made = await api.post<{ id: number }>('/ai/quiz', { ...target, count: 5 });
      const list = await api.get<{ quizzes: QuestionDraft[] }>('/ai/quizzes');
      setOpen(list.quizzes.find((row) => row.id === made.id) ?? null);
      reload();
    } catch (err) {
      setNotice({ tone: 'red', text: (err as Error).message });
    } finally {
      setWriting(false);
    }
  }

  async function runInsights() {
    if (!courseId) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.post<{ insights: string; provider: string }>('/ai/insights', { course_id: courseId });
      const course = (courses.data?.courses ?? []).find((item) => item.id === courseId);
      setInsight({ course: course?.code ?? 'Subject', text: result.insights, provider: result.provider });
    } catch (err) {
      setNotice({ tone: 'red', text: (err as Error).message });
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
        <p className="mt-2 max-w-2xl text-on-deep">Written only from your notes, about one concept or one material. Students see nothing until you have decided about each question.</p>
        <div className="mt-6 grid items-end gap-3 md:grid-cols-[1fr_1.4fr_auto_auto]">
          <label className="text-xs text-on-deep-soft">
            <span className="mb-1.5 block">Subject</span>
            <Select
              className="text-ink"
              value={courseId}
              onChange={(event) => {
                setCourseId(Number(event.target.value) || '');
                setAbout('');
                setParams({}, { replace: true });
                setInsight(null);
              }}
            >
              <option value="">Choose a subject</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-xs text-on-deep-soft">
            <span className="mb-1.5 block">About</span>
            <Select className="text-ink" value={about} onChange={(event) => setAbout(event.target.value)} disabled={!courseId}>
              <option value="">{courseId && resources.data && !materials.length ? 'No readable material in this subject' : 'Choose a concept or a material'}</option>
              {units.map((unit, index) => (
                <optgroup key={index} label={unit.title}>
                  {unit.concepts.map((concept) => (
                    <option key={concept.id} value={`c${concept.id}`}>
                      {concept.name} ({map.data?.question_counts?.[concept.id] ?? 0} so far)
                    </option>
                  ))}
                </optgroup>
              ))}
              <optgroup label="A whole material">
                {materials.map((resource) => (
                  <option key={resource.id} value={`r${resource.id}`}>
                    {resource.title}
                  </option>
                ))}
              </optgroup>
            </Select>
          </label>
          <Button onClick={() => void generate()} loading={writing} disabled={!about} className="disabled:bg-white/10! disabled:text-on-deep-soft!">
            <Sparkles size={17} aria-hidden />
            Draft 5 questions
          </Button>
          <Button variant="secondary" onClick={() => void runInsights()} disabled={!courseId || busy || writing}>
            Subject summary
          </Button>
        </div>
        {writing ? (
          <p className="mt-4 text-sm text-on-deep" role="status">
            Writing the questions and testing that each has exactly one right answer. This can take a minute.
          </p>
        ) : null}
      </DeepPanel>

      {notice ? <div className="mt-4"><Alert tone={notice.tone}>{notice.text}</Alert></div> : null}
      {insight ? (
        <section className="ai-draft mt-5 p-5">
          <p className="mb-2 text-xs font-medium text-violet-ink">Subject summary for {insight.course}, not a record</p>
          <p className="whitespace-pre-wrap leading-[1.75]">{insight.text}</p>
        </section>
      ) : null}
      {loading && !data ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}

      <DraftList title="To check" empty="No drafts are waiting for you." rows={waiting} onOpen={setOpen} />
      {done.length ? <DraftList title="Checked" empty="" rows={done} onOpen={setOpen} /> : null}

      {open ? (
        <DraftReview
          key={open.id}
          draft={open}
          onClose={() => setOpen(null)}
          onSaved={(kept) => {
            setOpen(null);
            setNotice({ tone: 'green', text: kept ? `${kept} ${kept === 1 ? 'question is' : 'questions are'} now in practice.` : 'The draft is closed. No question was kept.' });
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function DraftList({ title, empty, rows, onOpen }: { title: string; empty: string; rows: QuestionDraft[]; onOpen: (quiz: QuestionDraft) => void }) {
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
              <span className="mt-2 font-medium leading-snug">{quiz.concept_name ?? quiz.title}</span>
              <span className="mt-auto pt-5 text-xs text-muted">
                {draftSummary(quiz)}, {formatDateTime(quiz.created_at)}
              </span>
            </button>
          </RevealItem>
        ))}
      </Reveal>
    </section>
  );
}
