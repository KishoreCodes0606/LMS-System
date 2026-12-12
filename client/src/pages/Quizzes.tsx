import { useState } from 'react';
import { api } from '../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  useAsync,
} from '../components/ui';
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

interface Question {
  question: string;
  options: string[];
  answer: string;
  explanation: string;
}

export default function QuizzesPage() {
  const { data, loading, error, reload } = useAsync(() => api.get<{ quizzes: Quiz[] }>('/ai/quizzes'), []);
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [open, setOpen] = useState<Quiz | null>(null);
  const [courseId, setCourseId] = useState<number | ''>('');
  const [resourceId, setResourceId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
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
      setNotice('Draft quiz created. Review its questions below before class use.');
      reload();
    } catch (err) {
      setNotice((err as Error).message);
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
      setNotice((err as Error).message);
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

  const questions: Question[] = open ? (JSON.parse(open.questions_json) as Question[]) : [];

  return (
    <div>
      <PageHeader
        title="AI studio"
        description="Draft quizzes and learning insights. Nothing generated here becomes official until a teacher approves it."
      />

      {notice ? <Alert tone={notice.includes('created') ? 'green' : 'red'}>{notice}</Alert> : null}

      <div className="mt-4 grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader title="Generate from approved material" subtitle="Pick a course, then a resource that is AI-indexed." />
          <div className="space-y-3 p-5">
            <Field label="Course">
              <Select
                value={courseId}
                onChange={(e) => {
                  setCourseId(Number(e.target.value) || '');
                  setResourceId('');
                }}
              >
                <option value="">Select course</option>
                {(courses.data?.courses ?? []).map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} — {course.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Study material">
              <Select value={resourceId} onChange={(e) => setResourceId(Number(e.target.value) || '')} disabled={!courseId}>
                <option value="">Select material</option>
                {(resources.data?.resources ?? []).map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.title} {resource.status === 'indexed' ? '' : `(${resource.status})`}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void generate()} loading={busy} disabled={!resourceId}>
                Draft 5 questions
              </Button>
              <Button variant="secondary" onClick={() => void runInsights()} loading={busy} disabled={!courseId}>
                Learning insights
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Questions are generated only from the selected resource. A draft is saved with your name and stays unpublished until
              review.
            </p>
          </div>
          {insight ? (
            <div className="border-t border-slate-100 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Insights — {insight.course}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{insight.text}</p>
              <p className="mt-2 text-[11px] text-slate-400">Provider: {insight.provider} · descriptive, not a grade</p>
            </div>
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Quiz drafts" subtitle="Review, approve or reject generated questions." />
          {loading ? <LoadingBlock /> : null}
          {error ? <Alert>{error}</Alert> : null}
          {(data?.quizzes.length ?? 0) === 0 && !loading ? (
            <EmptyState title="No drafts yet" description="Generate a quiz from a study material to start." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Title</Th>
                  <Th>Course</Th>
                  <Th>Status</Th>
                  <Th>Created</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {(data?.quizzes ?? []).map((quiz) => (
                  <tr key={quiz.id}>
                    <Td className="font-medium text-slate-800">{quiz.title}</Td>
                    <Td className="text-xs">{quiz.code}</Td>
                    <Td>
                      <Badge tone={quiz.status === 'approved' ? 'green' : quiz.status === 'rejected' ? 'red' : 'purple'}>
                        {quiz.status}
                      </Badge>
                    </Td>
                    <Td className="whitespace-nowrap text-xs">{formatDateTime(quiz.created_at)}</Td>
                    <Td>
                      <Button size="sm" variant="secondary" onClick={() => setOpen(quiz)}>
                        Review
                      </Button>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.title ?? 'Quiz draft'} width="max-w-2xl">
        <p className="mb-3 text-xs text-slate-500">
          Created by {open?.created_by_name} · {questions.length} questions. Check each answer before approving.
        </p>
        <ol className="space-y-4">
          {questions.map((question, index) => (
            <li key={index} className="rounded-lg border border-slate-200 p-3">
              <p className="text-sm font-medium text-slate-800">
                {index + 1}. {question.question}
              </p>
              <ul className="mt-2 grid gap-1 text-sm text-slate-600">
                {question.options.map((option) => (
                  <li key={option} className={option === question.answer ? 'font-medium text-emerald-700' : ''}>
                    {option === question.answer ? '✓ ' : '· '}
                    {option}
                  </li>
                ))}
              </ul>
              {question.explanation ? <p className="mt-1 text-xs text-slate-500">{question.explanation}</p> : null}
            </li>
          ))}
        </ol>
        <div className="mt-4 flex gap-2">
          <Button onClick={() => void review('approved')} loading={busy}>
            Approve
          </Button>
          <Button variant="secondary" onClick={() => void review('rejected')} loading={busy}>
            Reject
          </Button>
        </div>
      </Modal>
    </div>
  );
}
