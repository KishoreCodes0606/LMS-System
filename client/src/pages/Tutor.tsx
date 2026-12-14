import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Select,
  Spinner,
  useAsync,
} from '../components/ui';

interface Course {
  id: number;
  code: string;
  title: string;
}

interface Source {
  document_id: string;
  title: string;
  chunk_index: number;
  score: number;
  snippet: string;
}

interface Message {
  question: string;
  answer: string;
  sources: Source[];
  grounded: boolean;
  provider: string;
}

export default function TutorPage() {
  const courses = useAsync(() => api.get<{ courses: Course[] }>('/courses'), []);
  const [courseId, setCourseId] = useState<number | ''>('');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ available: boolean; llm_provider?: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.get<{ available: boolean; llm_provider?: string }>('/ai/status').then(setStatus).catch(() => setStatus({ available: false }));
  }, []);

  useEffect(() => {
    if (!courseId && courses.data?.courses.length) setCourseId(courses.data.courses[0].id);
  }, [courses.data, courseId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!courseId || trimmed.length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<Message>('/ai/tutor', { course_id: courseId, question: trimmed });
      setMessages((prev) => [...prev, { ...result, question: trimmed }]);
      setQuestion('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const selected = (courses.data?.courses ?? []).find((course) => course.id === courseId);
  // The service answers from course passages with no model key. Say so instead of
  // implying a generated answer.
  const offlineAnswers = Boolean(status?.available) && status?.llm_provider !== 'openai';
  const suggestions = [
    'Explain self-attention in simple terms.',
    'What is the difference between precision and recall?',
    'List the cloud service models with one example each.',
    'Which web security checks should a student portal use?',
  ];

  return (
    <div>
      <PageHeader
        title="AI study tutor"
        description="Grounded in approved course material. Answers cite the source passages used."
        actions={
          <Select value={courseId} onChange={(e) => setCourseId(Number(e.target.value) || '')} aria-label="Course">
            <option value="">Select course</option>
            {(courses.data?.courses ?? []).map((course) => (
              <option key={course.id} value={course.id}>
                {course.code} — {course.title}
              </option>
            ))}
          </Select>
        }
      />

      {courses.loading ? <LoadingBlock /> : null}
      {status && !status.available ? (
        <Alert tone="amber">
          The AI service is not reachable. Start it with <code>npm run ai</code>. The rest of SmartLearn still works.
        </Alert>
      ) : null}
      {offlineAnswers ? (
        <Alert tone="amber">
          No language model key is configured, so answers are built from the approved course passages only. They are not
          generated text.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card className="flex min-h-[520px] flex-col">
          <CardHeader
            title={selected ? `${selected.code} tutor` : 'Course tutor'}
            subtitle="AI answers can be wrong. Check the cited passage before you rely on it."
            action={
              status ? (
                <Badge tone={status.available ? (offlineAnswers ? 'amber' : 'green') : 'red'}>
                  {status.available ? (offlineAnswers ? 'AI online · passages only' : 'AI service online') : 'AI offline'}
                </Badge>
              ) : null
            }
          />
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {messages.length === 0 && !busy ? (
              <div>
                <p className="text-sm text-slate-600">
                  Ask a question about the approved notes for this course. The tutor retrieves relevant passages first, then answers
                  from them. If nothing relevant is found it will say so.
                </p>
                <div className="mt-4 grid gap-2">
                  {suggestions.map((item) => (
                    <button
                      key={item}
                      onClick={() => void ask(item)}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-600 hover:border-brand-300 hover:bg-brand-50/50"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((message, index) => (
              <div key={index} className="space-y-2">
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-brand-600 px-4 py-2.5 text-sm text-white">
                  {message.question}
                </div>
                <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{message.answer}</p>
                  {message.sources.length ? (
                    <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Sources</p>
                      {message.sources.map((source, sourceIndex) => (
                        <details key={`${source.document_id}-${source.chunk_index}`} className="rounded-md bg-white p-2 text-xs">
                          <summary className="cursor-pointer text-slate-700">
                            [{sourceIndex + 1}] {source.title} · chunk {source.chunk_index + 1} · score {source.score}
                          </summary>
                          <p className="mt-1 text-slate-500">{source.snippet}</p>
                        </details>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-amber-700">No supporting passage found in the approved material.</p>
                  )}
                  <p className="mt-2 text-[10px] text-slate-400">
                    {message.grounded ? 'Grounded answer' : 'Not grounded'} · provider: {message.provider} · advisory only
                  </p>
                </div>
              </div>
            ))}
            {busy ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Spinner className="text-brand-500" /> Searching the approved notes…
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>
          <div className="border-t border-slate-100 p-4">
            {error ? <Alert>{error}</Alert> : null}
            <form
              className="mt-2 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void ask(question);
              }}
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={courseId ? 'Ask about this course…' : 'Select a course first'}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                disabled={!courseId}
                aria-label="Question"
              />
              <Button type="submit" loading={busy} disabled={!courseId || question.trim().length < 3}>
                Ask
              </Button>
            </form>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-800">How the answer is built</h2>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-sm text-slate-600">
              <li>Your role and course access are checked by the LMS backend.</li>
              <li>Only approved, indexed resources for this course are searched.</li>
              <li>The top passages are sent to the AI service with the question.</li>
              <li>The answer returns with source references and an advisory notice.</li>
            </ol>
          </Card>
          <Card className="border-amber-200 bg-amber-50/60 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Responsible use</p>
            <p className="mt-1 text-sm text-amber-900">
              The tutor cannot change marks, attendance or official records. Generated explanations may contain errors. Use it for
              revision, and ask your teacher when in doubt.
            </p>
          </Card>
          <Card>
            <CardHeader title="What it cannot do" />
            <EmptyState title="Bounded by design" description="Private submissions and other students’ records are never indexed or used as AI context." />
          </Card>
        </div>
      </div>
    </div>
  );
}
