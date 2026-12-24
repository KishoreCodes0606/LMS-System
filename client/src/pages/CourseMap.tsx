import { BookOpenText, Check, CircleDashed, CircleDot, Lamp, MessageCircleQuestion, Pencil, Repeat2, Sparkles, Tags, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { EASE, Reveal, RevealItem } from '../components/motion';
import { Alert, Button, EmptyState, LoadingBlock, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDate } from '../lib/format';
import { MapEditor } from './CourseMapEditor';
import { QuestionTags } from './CourseMapQuestions';

export interface MapConcept {
  id: number;
  name: string;
  resource_id: number | null;
}
export interface MapUnit {
  title: string;
  concepts: MapConcept[];
}
export interface MapVersion {
  revision: number;
  units: MapUnit[];
  links: Array<[number, number]>;
  edited_at: string;
  edited_by_name: string;
  approved_at: string | null;
}
type State = 'not_started' | 'practised' | 'comfortable';
export interface MapData {
  approved: MapVersion | null;
  draft?: MapVersion | null;
  notes: Array<{ id: number; title: string }>;
  can_edit?: boolean;
  states?: Record<number, { state: State; questions: number }>;
  question_counts?: Record<number, number>;
}

const STATE: Record<State, { label: string; icon: LucideIcon; className: string }> = {
  not_started: { label: 'Not started', icon: CircleDashed, className: 'text-muted' },
  practised: { label: 'Practised', icon: CircleDot, className: 'text-blue-ink' },
  comfortable: { label: 'Comfortable', icon: Check, className: 'text-green-ink' },
};

/** The map tab of a course: a map to read for everybody, and an outline to edit for its teachers. */
export function CourseMap({ courseId }: { courseId: number }) {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<MapData>(`/courses/${courseId}/map`), [courseId]);
  const [mode, setMode] = useState<'read' | 'edit' | 'questions'>('read');
  if (loading && !data) return <LoadingBlock label="Opening the map" />;
  if (error || !data) return <Alert>{error}</Alert>;
  const back = () => {
    setMode('read');
    reload();
  };
  if (mode === 'edit') return <MapEditor courseId={courseId} data={data} onClose={back} onChanged={reload} />;
  if (mode === 'questions') return <QuestionTags courseId={courseId} units={(data.approved ?? data.draft)?.units ?? []} onClose={back} />;
  const student = user?.role === 'student';
  const waiting = data.draft ? (data.approved ? 'You have a draft that students do not see yet.' : 'This map is a draft. Students see it after you publish it.') : null;

  return (
    <div>
      {data.can_edit ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">{waiting ?? (data.approved ? `Published ${formatDate(data.approved.approved_at)}. It is the same map for every section of this subject.` : '')}</p>
          <span className="flex flex-wrap gap-2">
            {data.approved || data.draft ? (
              <Button variant="secondary" onClick={() => setMode('questions')}>
                <Tags size={16} aria-hidden />
                Link questions
              </Button>
            ) : null}
            <Button onClick={() => setMode('edit')}>
              <Pencil size={16} aria-hidden />
              {data.draft ? 'Continue the draft' : data.approved ? 'Edit the map' : 'Make a map'}
            </Button>
          </span>
        </div>
      ) : null}
      {data.approved ? (
        <MapView courseId={courseId} map={data.approved} data={data} student={student} />
      ) : (
        <div className="sheet">
          <EmptyState
            title={data.draft ? 'Not published yet' : 'No subject map yet'}
            description={data.can_edit ? 'List the units and concepts of this subject, and say what builds on what. Your note headings can give you a start.' : 'Your teacher has not made one for this subject. Materials and practice work without it.'}
          />
        </div>
      )}
    </div>
  );
}

function MapView({ courseId, map, data, student }: { courseId: number; map: MapVersion; data: MapData; student: boolean }) {
  const concepts = useMemo(() => map.units.flatMap((unit) => unit.concepts), [map]);
  const nameOf = (id: number) => concepts.find((concept) => concept.id === id)?.name ?? '';
  const before = (id: number) => map.links.filter(([, then]) => then === id).map(([first]) => first);
  const after = (id: number) => map.links.filter(([first]) => first === id).map(([, then]) => then);
  const stateOf = (id: number): State => data.states?.[id]?.state ?? 'not_started';
  const questionsOf = (id: number) => data.states?.[id]?.questions ?? data.question_counts?.[id] ?? 0;
  // The first concept that is still open and whose foundations have been practised. Nothing is locked.
  const next = student ? concepts.find((concept) => stateOf(concept.id) !== 'comfortable' && questionsOf(concept.id) > 0 && before(concept.id).every((id) => stateOf(id) !== 'not_started' || !questionsOf(id))) : undefined;
  const [selected, setSelected] = useState<number | null>(next?.id ?? concepts[0]?.id ?? null);
  const chosen = concepts.find((concept) => concept.id === selected);
  const near = new Set(selected ? [selected, ...before(selected), ...after(selected)] : []);
  const counts = (Object.keys(STATE) as State[]).map((state) => ({ state, count: concepts.filter((concept) => stateOf(concept.id) === state).length }));

  const detail = chosen ? (
    <ConceptPanel
      key={chosen.id}
      courseId={courseId}
      concept={chosen}
      student={student}
      canEdit={Boolean(data.can_edit)}
      state={stateOf(chosen.id)}
      questions={questionsOf(chosen.id)}
      note={data.notes.find((note) => note.id === chosen.resource_id)}
      before={before(chosen.id).map((id) => ({ id, name: nameOf(id) }))}
      after={after(chosen.id).map((id) => ({ id, name: nameOf(id) }))}
      isNext={next?.id === chosen.id}
      onOpen={setSelected}
    />
  ) : null;

  return (
    <div>
      {student ? (
        <ul className="mb-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {counts.map(({ state, count }) => {
            const { icon: Icon, label, className } = STATE[state];
            return (
              <li key={state} className="flex items-center gap-2">
                <Icon size={16} strokeWidth={2.25} className={className} aria-hidden />
                <span className="font-semibold tabular-nums">{count}</span>
                <span className="text-muted">{label.toLowerCase()}</span>
              </li>
            );
          })}
          <li className="text-muted">Only you can see this.</li>
        </ul>
      ) : null}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <Lanes map={map} selected={selected} near={near}>
          {map.units.map((unit, index) => (
            <RevealItem key={`${unit.title}-${index}`} role="group" aria-label={unit.title}>
              <h2 className="mb-3 font-semibold">{unit.title}</h2>
              <ul className="grid gap-x-9 gap-y-8 sm:grid-cols-2 2xl:grid-cols-3">
                {unit.concepts.map((concept) => {
                  const { icon: Icon, className, label } = STATE[stateOf(concept.id)];
                  const on = concept.id === selected;
                  return (
                    <li key={concept.id} data-concept={concept.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => setSelected(concept.id)}
                        className={cn(
                          'sheet relative flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition duration-300',
                          on ? 'shadow-float ring-2 ring-action' : near.has(concept.id) ? 'ring-1 ring-action/50' : 'hover:shadow-float',
                        )}
                      >
                        {student ? <Icon size={20} strokeWidth={2.25} className={cn('shrink-0', className)} aria-hidden /> : null}
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium leading-snug">{concept.name}</span>
                          <span className="block text-xs text-muted">
                            {student ? label : `${questionsOf(concept.id)} ${questionsOf(concept.id) === 1 ? 'question' : 'questions'}`}
                            {next?.id === concept.id ? '. Good next step' : ''}
                          </span>
                        </span>
                      </button>
                      {on ? <div className="mt-3 xl:hidden">{detail}</div> : null}
                    </li>
                  );
                })}
              </ul>
            </RevealItem>
          ))}
        </Lanes>
        <aside className="sticky top-20 hidden xl:block" aria-live="polite">
          {detail}
        </aside>
      </div>
    </div>
  );
}

/** Units one below the other, with a line from each concept to what builds on it. */
function Lanes({ map, selected, near, children }: { map: MapVersion; selected: number | null; near: Set<number>; children: React.ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Array<{ key: string; first: number; then: number; d: string; x: number; y: number }>>([]);

  useLayoutEffect(() => {
    const root = area.current;
    if (!root) return;
    const draw = () => {
      // Below this width the cards form one column, and the panel names the links instead.
      if (root.clientWidth < 620) return setLines([]);
      const frame = root.getBoundingClientRect();
      const box = (id: number) => root.querySelector(`[data-concept="${id}"] > button`)?.getBoundingClientRect();
      setLines(
        map.links.flatMap(([first, then]) => {
          const a = box(first);
          const b = box(then);
          if (!a || !b) return [];
          const sameRow = Math.abs(a.top - b.top) < 12;
          const x1 = (sameRow ? (a.left < b.left ? a.right : a.left) : a.left + a.width / 2) - frame.left;
          const y1 = (sameRow ? a.top + a.height / 2 : a.top < b.top ? a.bottom : a.top) - frame.top;
          const x2 = (sameRow ? (a.left < b.left ? b.left : b.right) : b.left + b.width / 2) - frame.left;
          const y2 = (sameRow ? b.top + b.height / 2 : a.top < b.top ? b.top : b.bottom) - frame.top;
          const mid = (y1 + y2) / 2;
          return [{ key: `${first}-${then}`, first, then, x: x2, y: y2, d: sameRow ? `M${x1} ${y1} L${x2} ${y2}` : `M${x1} ${y1} C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}` }];
        }),
      );
    };
    const watch = new ResizeObserver(draw);
    watch.observe(root);
    // Cards settle after they arrive, so the lines are drawn once more.
    const settle = window.setTimeout(draw, 900);
    draw();
    return () => {
      watch.disconnect();
      window.clearTimeout(settle);
    };
  }, [map, selected]);

  return (
    <div ref={area} className="relative isolate">
      <svg className="pointer-events-none absolute inset-0 -z-1 h-full w-full overflow-visible" aria-hidden>
        {lines.map((line) => {
          const on = selected !== null && (line.first === selected || line.then === selected) && near.has(line.first) && near.has(line.then);
          return (
            <g key={line.key} className={cn('transition-opacity duration-300', on ? 'text-action' : 'text-edge opacity-55')}>
              <motion.path d={line.d} fill="none" stroke="currentColor" strokeWidth={on ? 2.25 : 1.5} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6, ease: EASE }} />
              {/* The dot sits on the concept that comes after. */}
              <circle cx={line.x} cy={line.y} r={on ? 4.5 : 3.5} fill="currentColor" />
            </g>
          );
        })}
      </svg>
      <Reveal className="space-y-9">{children}</Reveal>
    </div>
  );
}

function ConceptPanel({
  courseId,
  concept,
  student,
  canEdit,
  state,
  questions,
  note,
  before,
  after,
  isNext,
  onOpen,
}: {
  courseId: number;
  concept: MapConcept;
  student: boolean;
  canEdit: boolean;
  state: State;
  questions: number;
  note?: { id: number; title: string };
  before: Array<{ id: number; name: string }>;
  after: Array<{ id: number; name: string }>;
  isNext: boolean;
  onOpen: (id: number) => void;
}) {
  const chips = (title: string, rows: Array<{ id: number; name: string }>) =>
    rows.length ? (
      <div>
        <p className="mb-1.5 text-xs text-muted">{title}</p>
        <ul className="flex flex-wrap gap-1.5">
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => onOpen(row.id)} className="min-h-9 rounded-lg bg-ink/5 px-3 text-left text-sm transition hover:bg-blue-soft hover:text-blue-ink">
                {row.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  const action = 'flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition hover:bg-ink/5';
  const why: Record<State, string> = {
    not_started: 'You have not practised a question of this concept yet.',
    practised: 'You have practised it. It becomes comfortable when you get its questions right again after a few days.',
    comfortable: 'You got its questions right again after a gap of days.',
  };
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: EASE }} className="sheet space-y-4 p-5">
      <div>
        <h3 className="text-xl font-semibold leading-snug tracking-tight">{concept.name}</h3>
        {student ? (
          <p className="mt-1.5 text-sm text-muted">
            <span className={cn('font-medium', STATE[state].className)}>{STATE[state].label}.</span> {why[state]}
          </p>
        ) : null}
        {isNext ? <p className="mt-2 text-sm font-medium text-action">A good next step{before.length ? ': you have practised what it builds on.' : '.'}</p> : null}
      </div>
      {student ? (
        questions ? (
          <Link to={`/practice?course=${courseId}&concept=${concept.id}`} className="btn btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold">
            <Repeat2 size={17} aria-hidden />
            Practise {questions} {questions === 1 ? 'question' : 'questions'}
          </Link>
        ) : (
          <p className="rounded-xl bg-ink/4 p-3 text-sm text-muted">No practice question is linked to this concept yet.</p>
        )
      ) : (
        <p className="text-sm text-muted">
          {questions} practice {questions === 1 ? 'question' : 'questions'} linked
        </p>
      )}
      {canEdit ? (
        <Link to={`/quizzes?course=${courseId}&concept=${concept.id}`} className="btn btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold">
          <Sparkles size={17} aria-hidden />
          Draft questions about this
        </Link>
      ) : null}
      {chips('Builds on', before)}
      {chips('Leads to', after)}
      <div className="-mx-2 border-t border-rule/70 pt-2">
        {note ? (
          <Link to={`/subjects/${courseId}?note=${note.id}`} className={action}>
            <BookOpenText size={17} className="text-blue-mark" aria-hidden />
            <span className="min-w-0 truncate">Read {note.title}</span>
          </Link>
        ) : null}
        <Link to="/tutor" state={{ question: `Explain ${concept.name}`, courseId }} className={action}>
          <MessageCircleQuestion size={17} className="text-violet-mark" aria-hidden />
          Ask the tutor about it
        </Link>
        {student ? (
          <Link to={`/focus?course=${courseId}`} className={action}>
            <Lamp size={17} className="text-amber-mark" aria-hidden />
            Study it in focus
          </Link>
        ) : null}
      </div>
    </motion.div>
  );
}
