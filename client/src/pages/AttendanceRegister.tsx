import { AlertTriangle, CalendarPlus, Check, ChevronLeft, ChevronRight, Grid3x3, LayoutGrid, Undo2, UserRoundCheck } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { confirmAction } from '../lib/confirm';
import { singleKeysOn, usePauseJumps, useShortcuts, type Shortcut } from '../lib/shortcuts';
import { Avatar } from '../components/Avatar';
import { AreaTrend } from '../components/charts';
import { CountUp, EASE, Reveal, RevealItem, SPRING, Segmented } from '../components/motion';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { MARK_LETTER, MARK_STYLE, type Mark } from '../lib/attendance';
import { useMyClasses } from '../lib/classes';

interface Session {
  id: number;
  session_date: string;
  start_time: string | null;
  topic: string | null;
  status: string;
}

interface Student {
  student_id: number;
  full_name: string;
  institutional_id: string;
  marked: number;
  attended: number;
  marks: Record<string, Mark>;
}

interface Register {
  sessions: Session[];
  students: Student[];
  required_percent: number;
}

type View = 'class' | 'roll' | 'patterns';

const MARKS: Mark[] = ['present', 'absent', 'late', 'excused'];
const LABEL: Record<Mark, string> = { present: 'Present', absent: 'Absent', late: 'Late', excused: 'Excused' };
const FILL: Record<Mark, string> = { present: '#12a46b', absent: '#d92d4b', late: '#f5a80b', excused: '#3f66ec' };
const SOLID: Record<Mark, string> = {
  present: 'bg-green-solid text-white',
  absent: 'bg-danger-fill text-white',
  late: 'bg-amber-solid text-[#4a2f00]',
  excused: 'bg-blue-solid text-white',
};
const KEY_TO_MARK: Record<string, Mark> = { p: 'present', a: 'absent', l: 'late', e: 'excused' };
const LEAVE_WARNING = 'This class has marks you have not saved. Leave without saving?';

const isoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const day = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T00:00`).toLocaleDateString('en-IN', options);
const attends = (mark?: Mark) => mark === 'present' || mark === 'late';
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

const MARKING_KEYS: Shortcut[] = [
  { keys: 'p', label: 'Present', group: 'page' },
  { keys: 'a', label: 'Absent', group: 'page' },
  { keys: 'l', label: 'Late', group: 'page' },
  { keys: 'e', label: 'Excused', group: 'page' },
  { keys: 'left', label: 'Previous student', group: 'page' },
  { keys: 'right', label: 'Next student', group: 'page' },
];

export default function AttendanceRegister() {
  // The second letter of a jump, such as A, would also mark a student.
  usePauseJumps();
  useShortcuts(MARKING_KEYS);
  const [params, setParams] = useSearchParams();
  const mine = useMyClasses();
  const taught = mine.classes.filter((row) => row.teaches);
  // One entry for each subject, and the sections of the chosen one.
  const courses = [...new Map(taught.map((row) => [row.course_id, { id: row.course_id, code: row.code, title: row.title }])).values()];
  const courseId = Number(params.get('course')) || courses[0]?.id || null;
  const sections = taught.filter((row) => row.course_id === courseId).map((row) => ({ id: row.section_id, name: row.section_name, label: row.section_label }));
  const sectionId = sections.find((row) => row.id === Number(params.get('section')))?.id ?? sections[0]?.id ?? null;
  const register = useAsync(
    () => (courseId && sectionId ? api.get<Register>(`/attendance/register?course_id=${courseId}&section_id=${sectionId}`) : Promise.resolve(null)),
    [courseId, sectionId],
  );

  const [view, setView] = useState<View>('class');
  const [activeId, setActiveId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<number, Mark>>({});
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedFor, setSavedFor] = useState<number | null>(null);

  const today = isoDate(new Date());
  const sessions = useMemo(() => register.data?.sessions ?? [], [register.data]);
  const students = useMemo(() => register.data?.students ?? [], [register.data]);
  const required = register.data?.required_percent ?? 75;
  const active = sessions.find((row) => row.id === activeId) ?? null;
  const dirty = Object.keys(draft).length > 0;

  // Open the latest class that has happened and needs marks, otherwise the latest that happened.
  useEffect(() => {
    if (!register.data) return;
    const list = register.data.sessions;
    setDraft({});
    setActiveId((previous) => {
      // A class started from the timetable is the one to mark.
      const asked = Number(params.get('session'));
      if (previous === null && list.some((row) => row.id === asked)) return asked;
      if (list.some((row) => row.id === previous)) return previous;
      const held = list.filter((row) => row.session_date <= isoDate(new Date())).reverse();
      return (held.find((row) => row.status === 'scheduled') ?? held[0] ?? list[0])?.id ?? null;
    });
  }, [register.data]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const markOf = (student: Student): Mark | undefined => draft[student.student_id] ?? (active ? student.marks[active.id] : undefined);
  /** Attendance as it will stand once the marks on screen are saved. */
  const projected = (student: Student): { now: number; next: number } => {
    const saved = active ? student.marks[active.id] : undefined;
    const base = { attended: student.attended - (attends(saved) ? 1 : 0), marked: student.marked - (saved ? 1 : 0) };
    const mark = markOf(student);
    return {
      now: share(base.attended, base.marked),
      next: share(base.attended + (attends(mark) ? 1 : 0), base.marked + (mark ? 1 : 0)),
    };
  };
  const unmarked = students.filter((student) => !markOf(student));

  const mayLeave = async () => !dirty || confirmAction({ title: 'Leave without saving?', body: LEAVE_WARNING, action: 'Leave', danger: true });
  function reset() {
    setDraft({});
    setError(null);
    setSavedFor(null);
  }
  async function choose(next: Record<string, string>) {
    if (!(await mayLeave())) return;
    reset();
    setParams(next);
  }
  async function openSession(id: number) {
    if (id === activeId || !(await mayLeave())) return;
    reset();
    setActiveId(id);
  }
  function setMark(student: Student, mark: Mark) {
    setSavedFor(null);
    setDraft((previous) => ({ ...previous, [student.student_id]: mark }));
  }

  async function save() {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      await api.put(`/sessions/${active.id}`, {
        status: 'completed',
        records: students.flatMap((student) => {
          const status = markOf(student);
          return status ? [{ student_id: student.student_id, status }] : [];
        }),
      });
      setSavedFor(active.id);
      register.reload();
    } catch (err) {
      setError(`Not saved. ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  if (mine.loading) return <LoadingBlock label="Opening the register" />;
  if (mine.error) return <Alert>{mine.error}</Alert>;
  if (!courses.length) return <div className="sheet"><EmptyState title="You have no classes yet" description="Your HOD assigns classes under class setup. They appear here at once." /></div>;

  const course = courses.find((row) => row.id === courseId);
  const waiting = register.loading && !register.data;
  const future = Boolean(active && active.session_date > today);

  return (
    <div className="pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Attendance</h1>
          <p className="mt-0.5 text-muted">{course ? `${course.code} ${course.title}, ${sections.find((row) => row.id === sectionId)?.label ?? ''}` : 'Choose a subject'}</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Select aria-label="Subject" value={courseId ?? ''} onChange={(event) => choose({ course: event.target.value })} className="min-w-0 flex-1 sm:w-60">
            {courses.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title}
              </option>
            ))}
          </Select>
          {sections.length > 1 ? (
            <Segmented
              id="section-pill"
              label="Section"
              value={String(sectionId)}
              onChange={(id) => choose({ course: String(courseId), section: id })}
              options={sections.map((row) => ({ id: String(row.id), label: `Section ${row.name}` }))}
            />
          ) : null}
        </div>
      </div>

      {register.error ? <div className="mt-4"><Alert>{register.error}</Alert></div> : null}
      {waiting ? <LoadingBlock label="Opening the register" /> : null}

      {!waiting && register.data ? (
        students.length === 0 ? (
          <div className="sheet mt-5">
            <EmptyState title="No students in this section" description="Students appear here once the office enrols them." />
          </div>
        ) : (
          <>
            <ClassTimeline sessions={sessions} students={students} activeId={activeId} today={today} onOpen={openSession} onAdd={() => void mayLeave().then((ok) => ok && setAdding(true))} />

            {active ? (
              <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
                <div className="min-w-0">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <Segmented<View>
                      id="view-pill"
                      label="View"
                      value={view}
                      onChange={setView}
                      options={[
                        { id: 'class', label: 'Class', icon: <LayoutGrid size={16} aria-hidden /> },
                        { id: 'roll', label: 'Roll call', icon: <UserRoundCheck size={16} aria-hidden /> },
                        { id: 'patterns', label: 'Patterns', icon: <Grid3x3 size={16} aria-hidden /> },
                      ]}
                    />
                    {view === 'class' && unmarked.length ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setDraft((previous) => ({ ...previous, ...Object.fromEntries(unmarked.map((row) => [row.student_id, 'present' as Mark])) }))}
                      >
                        <Check size={16} aria-hidden />
                        {unmarked.length === students.length ? 'Everyone is here' : `Mark ${unmarked.length} left as present`}
                      </Button>
                    ) : null}
                  </div>

                  {view === 'class' ? <ClassView key={active.id} students={students} markOf={markOf} projected={projected} required={required} onMark={setMark} /> : null}
                  {view === 'roll' ? <RollCall key={active.id} students={students} markOf={markOf} projected={projected} required={required} onMark={setMark} onDone={() => setView('class')} /> : null}
                  {view === 'patterns' ? <Patterns students={students} sessions={sessions} required={required} activeId={active.id} onOpen={openSession} /> : null}
                </div>

                <LivePanel students={students} sessions={sessions} active={active} markOf={markOf} projected={projected} required={required} />
              </div>
            ) : (
              <div className="sheet mt-5">
                <EmptyState title="No classes yet" description="Add the first class to start marking attendance." action={<Button onClick={() => setAdding(true)}>Add class</Button>} />
              </div>
            )}
          </>
        )
      ) : null}

      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

      <AnimatePresence>
        {active && (dirty || savedFor === active.id) ? (
          <motion.div
            initial={{ y: 90, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 90, opacity: 0 }}
            transition={SPRING}
            className="fixed inset-x-3 bottom-4 z-30 mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-white/10 bg-[#141c4a] p-2.5 pl-5 text-white shadow-float lg:left-[17rem]"
          >
            <p role="status" className="min-w-0 flex-1 text-sm">
              {dirty ? (
                unmarked.length ? (
                  <>
                    <strong className="font-semibold">{unmarked.length}</strong> still to mark
                  </>
                ) : future ? (
                  'This class is in the future'
                ) : (
                  'Everyone is marked'
                )
              ) : (
                <span className="flex items-center gap-2">
                  <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={SPRING} className="grid h-6 w-6 place-items-center rounded-full bg-[#35c98f] text-[#04331f]">
                    <Check size={15} strokeWidth={3} aria-hidden />
                  </motion.span>
                  Attendance saved for {day(active.session_date, { day: 'numeric', month: 'long' })}
                </span>
              )}
            </p>
            {dirty ? (
              <>
                <button type="button" onClick={reset} className="grid h-11 w-11 place-items-center rounded-xl text-on-deep-soft hover:bg-white/10 hover:text-white" aria-label="Undo these changes" title="Undo these changes">
                  <Undo2 size={18} aria-hidden />
                </button>
                <Button onClick={() => void save()} loading={busy} disabled={unmarked.length > 0} className="disabled:bg-white/10! disabled:text-on-deep-soft!">
                  Save attendance
                </Button>
              </>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {adding && courseId && sectionId ? (
        <AddClass
          courseId={courseId}
          section={sections.find((row) => row.id === sectionId)!}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            reset();
            setActiveId(id);
            register.reload();
          }}
        />
      ) : null}
    </div>
  );
}

/** The run of classes. Each stop shows how full the class was, or that it needs marks. */
function ClassTimeline({
  sessions,
  students,
  activeId,
  today,
  onOpen,
  onAdd,
}: {
  sessions: Session[];
  students: Student[];
  activeId: number | null;
  today: string;
  onOpen: (id: number) => void;
  onAdd: () => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [activeId]);

  return (
    <div className="sheet mt-5 flex items-stretch gap-2 overflow-x-auto p-2 [scrollbar-width:none]">
      {sessions.map((session) => {
        const on = session.id === activeId;
        const marks = students.map((student) => student.marks[session.id]).filter(Boolean);
        const percent = share(marks.filter(attends).length, marks.length);
        const state = session.session_date > today ? 'Planned' : marks.length ? `${percent}% here` : 'Mark now';
        return (
          <button
            key={session.id}
            ref={on ? current : undefined}
            type="button"
            aria-pressed={on}
            onClick={() => onOpen(session.id)}
            className={cn('relative min-w-28 flex-1 rounded-xl px-4 py-3 text-left transition-colors', on ? 'text-white' : 'hover:bg-slate-50')}
          >
            {on ? <motion.span layoutId="session-pill" transition={SPRING} className="deep absolute! inset-0 rounded-xl shadow-float" /> : null}
            <span className="relative block">
              <span className={cn('block text-xs', on ? 'text-on-deep-soft' : 'text-muted')}>{session.session_date === today ? 'Today' : day(session.session_date, { weekday: 'short' })}</span>
              <span className="block whitespace-nowrap text-lg font-semibold leading-tight tracking-tight">{day(session.session_date, { day: 'numeric', month: 'short' })}</span>
              <span className="mt-2 block h-1 overflow-hidden rounded-full bg-current/15">
                <span className={cn('block h-full rounded-full', on ? 'bg-[#6fe0b2]' : 'bg-green-solid')} style={{ width: `${percent}%` }} />
              </span>
              <span className={cn('mt-1.5 block whitespace-nowrap text-xs', on ? 'text-white' : state === 'Mark now' ? 'font-medium text-warning' : 'text-muted')}>{state}</span>
            </span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onAdd}
        className="grid min-w-24 place-items-center content-center gap-1.5 rounded-xl border border-dashed border-edge/60 px-3 text-xs text-muted transition hover:border-action hover:text-action"
      >
        <CalendarPlus size={18} strokeWidth={1.75} aria-hidden />
        Add class
      </button>
    </div>
  );
}

interface ViewProps {
  students: Student[];
  markOf: (student: Student) => Mark | undefined;
  projected: (student: Student) => { now: number; next: number };
  required: number;
  onMark: (student: Student, mark: Mark) => void;
}

/** Everyone at once. Tap a person to switch between present and absent; the rest is one tap away. */
function ClassView({ students, markOf, projected, required, onMark }: ViewProps) {
  const cards = useRef<Array<HTMLDivElement | null>>([]);

  function onKey(event: KeyboardEvent, index: number) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const mark = KEY_TO_MARK[event.key.toLowerCase()];
    const step = mark || event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    if (mark) onMark(students[index], mark);
    cards.current[index + step]?.focus();
  }

  return (
    <>
      <Reveal className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {students.map((student, index) => {
          const mark = markOf(student);
          const { now, next } = projected(student);
          return (
            <RevealItem key={student.student_id}>
              <div
                ref={(node) => {
                  cards.current[index] = node;
                }}
                tabIndex={0}
                role="group"
                aria-label={`${student.full_name}, ${mark ?? 'not marked'}`}
                onKeyDown={(event) => onKey(event, index)}
                className="sheet relative h-full"
              >
                <motion.span
                  className="absolute inset-y-0 left-0 w-1.5"
                  initial={false}
                  animate={{ backgroundColor: mark ? FILL[mark] : 'rgba(120,135,170,0.25)' }}
                  transition={{ duration: 0.25 }}
                  aria-hidden
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => onMark(student, mark === 'present' ? 'absent' : 'present')}
                  className="flex w-full items-center gap-3 px-4 pb-3 pl-5 pt-4 text-left"
                >
                  <Avatar name={student.full_name} className={cn('h-11 w-11 transition', mark === 'absent' && 'grayscale')} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium leading-tight">{student.full_name}</span>
                    <span className="block text-xs tabular-nums text-muted">Roll {student.institutional_id.slice(-3)}</span>
                  </span>
                  <span className="text-right">
                    <span className={cn('block text-lg font-semibold tabular-nums leading-tight', Boolean(student.marked || mark) && next < required && 'text-danger')}>
                      {student.marked || mark ? <CountUp value={next} suffix="%" /> : 'New'}
                    </span>
                    {next !== now && student.marked ? <span className="block text-xs text-muted">was {now}%</span> : null}
                  </span>
                </button>
                <div className="flex gap-1 px-4 pb-4 pl-5" role="radiogroup" aria-label={`Mark ${student.full_name}`}>
                  {MARKS.map((option) => {
                    const on = mark === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={-1}
                        onClick={() => onMark(student, option)}
                        className={cn(
                          'min-h-10 flex-1 rounded-lg text-xs font-medium transition duration-150 active:scale-95',
                          on ? cn(SOLID[option], 'shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_4px_10px_-4px_rgb(19_27_51/0.4)]') : 'bg-slate-100 text-muted hover:bg-slate-200 hover:text-ink',
                        )}
                      >
                        {LABEL[option]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </RevealItem>
          );
        })}
      </Reveal>
      <p className="mt-4 text-xs text-muted max-md:hidden">Tap a student to switch between present and absent. With one selected, press P, A, L or E to mark and move on.</p>
    </>
  );
}

/** One person at a time, for calling names aloud. */
function RollCall({ students, markOf, projected, required, onMark, onDone }: ViewProps & { onDone: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, students.findIndex((student) => !markOf(student))));
  const student = students[index];
  const finished = index >= students.length;

  function mark(option: Mark) {
    if (!student) return;
    onMark(student, option);
    setIndex(index + 1);
  }

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!singleKeysOn() || event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).closest('input,select,textarea,[role=dialog]')) return;
      const option = KEY_TO_MARK[event.key.toLowerCase()];
      if (option) mark(option);
      if (event.key === 'ArrowLeft') setIndex((value) => Math.max(0, value - 1));
      if (event.key === 'ArrowRight') setIndex((value) => Math.min(students.length, value + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="deep rounded-3xl p-5 shadow-float sm:p-8">
      <div className="flex items-center gap-4">
        <StepButton label="Previous student" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          <ChevronLeft size={20} aria-hidden />
        </StepButton>
        <div className="flex flex-1 gap-1" aria-hidden>
          {students.map((row, position) => {
            const option = markOf(row);
            return (
              <motion.span
                key={row.student_id}
                className="h-1.5 flex-1 rounded-full"
                animate={{ backgroundColor: option ? FILL[option] : 'rgba(255,255,255,0.18)', scaleY: position === index ? 2 : 1 }}
              />
            );
          })}
        </div>
        <StepButton label="Next student" disabled={finished} onClick={() => setIndex(index + 1)}>
          <ChevronRight size={20} aria-hidden />
        </StepButton>
      </div>

      <div className="relative grid min-h-72 place-items-center">
        <AnimatePresence mode="popLayout" initial={false}>
          {student ? (
            <motion.div
              key={student.student_id}
              initial={{ opacity: 0, x: 60, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -60, scale: 0.94 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="text-center"
              aria-live="polite"
            >
              <Avatar name={student.full_name} className="mx-auto h-24 w-24 text-3xl! ring-4 ring-white/15" />
              <p className="mt-5 text-3xl font-semibold tracking-tight">{student.full_name}</p>
              <p className="mt-1 tabular-nums text-on-deep-soft">
                {student.institutional_id}, {student.marked ? `${projected(student).now}% so far` : 'first class'}
              </p>
              {student.marked && projected(student).now < required ? <p className="glass mx-auto mt-3 w-fit px-3 py-1 text-xs">Below the required {required}%</p> : null}
            </motion.div>
          ) : (
            <motion.div key="done" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="text-center">
              <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-[#35c98f] text-[#04331f]">
                <Check size={40} strokeWidth={2.5} aria-hidden />
              </span>
              <p className="mt-5 text-3xl font-semibold tracking-tight">Roll call finished</p>
              <button type="button" onClick={onDone} className="mt-3 min-h-11 text-on-deep-soft underline underline-offset-4 hover:text-white">
                Review the class
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {MARKS.map((option) => (
          <button
            key={option}
            type="button"
            disabled={finished}
            onClick={() => mark(option)}
            className={cn(
              'glass flex min-h-14 items-center justify-center gap-2.5 font-medium transition duration-150 hover:bg-white/20 active:scale-95 disabled:opacity-40',
              student && markOf(student) === option && 'ring-2 ring-white',
            )}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: FILL[option] }} aria-hidden />
            {LABEL[option]}
            <kbd className="font-sans text-xs text-on-deep-soft max-sm:hidden">{MARK_LETTER[option]}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}

function StepButton({ label, children, ...props }: { label: string; children: ReactNode; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} className="glass grid h-11 w-11 shrink-0 place-items-center hover:bg-white/20 disabled:opacity-40" {...props}>
      {children}
    </button>
  );
}

/** The recent classes as a pattern: who misses what, lowest attendance first. */
function Patterns({ students, sessions, required, activeId, onOpen }: { students: Student[]; sessions: Session[]; required: number; activeId: number; onOpen: (id: number) => void }) {
  const held = sessions.filter((session) => students.some((student) => student.marks[session.id]));
  const ordered = [...students].sort((a, b) => share(a.attended, a.marked) - share(b.attended, b.marked));
  if (!held.length) return <div className="sheet"><EmptyState title="No pattern yet" description="Mark a class or two and the pattern appears here." /></div>;
  return (
    <div className="sheet overflow-x-auto p-5">
      <table className="w-full border-separate border-spacing-1 text-sm">
        <caption className="sr-only">Marks by student and class, lowest attendance first</caption>
        <thead>
          <tr>
            <th scope="col" className="text-left text-xs font-medium text-muted">
              Lowest first
            </th>
            {held.map((session) => (
              <th key={session.id} scope="col" className="p-0 text-xs font-normal">
                <button type="button" onClick={() => onOpen(session.id)} className={cn('min-h-9 w-full whitespace-nowrap rounded-md px-1', session.id === activeId ? 'font-semibold text-ink' : 'text-muted hover:text-ink')}>
                  {day(session.session_date, { day: 'numeric', month: 'short' })}
                </button>
              </th>
            ))}
            <th scope="col" className="text-right text-xs font-medium text-muted">
              Overall
            </th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((student, row) => {
            const percent = share(student.attended, student.marked);
            return (
              <tr key={student.student_id}>
                <th scope="row" className="pr-4 text-left font-medium">
                  <span className="flex items-center gap-2.5">
                    <Avatar name={student.full_name} className="h-8 w-8 max-sm:hidden" />
                    <span className="max-w-40 truncate">{student.full_name}</span>
                  </span>
                </th>
                {held.map((session, column) => {
                  const mark = student.marks[session.id];
                  return (
                    <td key={session.id} className="p-0">
                      <motion.span
                        initial={{ opacity: 0, scale: 0.6 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: (row + column) * 0.025, duration: 0.25 }}
                        title={mark ? LABEL[mark] : 'Not marked'}
                        className={cn('grid h-10 min-w-10 place-items-center rounded-lg text-xs font-semibold', mark ? MARK_STYLE[mark] : 'bg-slate-100 text-muted')}
                      >
                        <span aria-hidden>{mark ? MARK_LETTER[mark] : '–'}</span>
                        <span className="sr-only">{mark ? LABEL[mark] : 'Not marked'}</span>
                      </motion.span>
                    </td>
                  );
                })}
                <td className={cn('pl-3 text-right font-semibold tabular-nums', student.marked > 0 && percent < required && 'text-danger')}>{student.marked ? `${percent}%` : 'New'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** What today's marks mean while they are being made. */
function LivePanel({ students, sessions, active, markOf, projected, required }: Pick<ViewProps, 'students' | 'markOf' | 'projected' | 'required'> & { sessions: Session[]; active: Session }) {
  const counts = MARKS.map((mark) => ({ mark, count: students.filter((student) => markOf(student) === mark).length }));
  const here = counts[0].count + counts[2].count;
  const total = students.length;
  const falling = students.map((student) => ({ student, ...projected(student) })).filter((row) => row.next < required && (row.now >= required || markOf(row.student) === 'absent'));
  const trend = sessions
    .map((session) => {
      const marks = students.map((student) => (session.id === active.id ? markOf(student) : student.marks[session.id])).filter(Boolean) as Mark[];
      return { label: day(session.session_date, { day: 'numeric', month: 'short' }), marks };
    })
    .filter((row) => row.marks.length)
    .map((row) => ({ label: row.label, value: share(row.marks.filter(attends).length, row.marks.length) }));

  const radius = 50;
  const length = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="grid gap-5 md:grid-cols-2 xl:sticky xl:top-20 xl:grid-cols-1">
      <section className="sheet p-5" aria-label="This class">
        <p className="text-sm text-muted">
          {day(active.session_date, { weekday: 'long', day: 'numeric', month: 'long' })}
          {active.start_time ? `, ${active.start_time}` : ''}
        </p>
        {active.topic ? <p className="font-medium leading-snug">{active.topic}</p> : null}
        <div className="mt-4 flex items-center gap-5">
          <div className="relative h-32 w-32 shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
              <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--track)" strokeWidth="13" />
              {counts.map(({ mark, count }) => {
                const size = total ? (count / total) * length : 0;
                const start = offset;
                offset += size;
                return (
                  <motion.circle
                    key={mark}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={FILL[mark]}
                    strokeWidth="13"
                    initial={false}
                    animate={{ strokeDasharray: `${Math.max(0, size - 2)} ${length}`, strokeDashoffset: -start, opacity: count ? 1 : 0 }}
                    transition={{ duration: 0.5, ease: EASE }}
                  />
                );
              })}
            </svg>
            <p className="absolute inset-0 grid place-content-center text-center">
              <span className="text-3xl font-semibold tabular-nums leading-none tracking-tight">
                <CountUp value={here} />
              </span>
              <span className="text-xs text-muted">of {total} here</span>
            </p>
          </div>
          <ul className="flex-1 space-y-1.5 text-sm">
            {counts.map(({ mark, count }) => (
              <li key={mark} className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: FILL[mark] }} aria-hidden />
                <span className="flex-1 text-muted">{LABEL[mark]}</span>
                <span className="font-semibold tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <AnimatePresence initial={false}>
        {falling.length ? (
          <motion.section
            key="falling"
            layout
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.3, ease: EASE }}
            aria-label="Below the requirement"
            className="sheet glow p-5"
            style={{ '--glow': 'var(--color-orange-mark)' } as React.CSSProperties}
          >
            <h2 className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={18} strokeWidth={1.75} className="text-orange-mark" aria-hidden />
              Under {required}% after this class
            </h2>
            <ul className="mt-3 space-y-3">
              {falling.map(({ student, now, next }) => (
                <li key={student.student_id} className="flex items-center gap-3 text-sm">
                  <Avatar name={student.full_name} className="h-8 w-8" />
                  <span className="min-w-0 flex-1 truncate">{student.full_name}</span>
                  <span className="tabular-nums text-muted">
                    {now === next ? '' : `${now}% to `}
                    <span className="font-semibold text-danger">{next}%</span>
                  </span>
                </li>
              ))}
            </ul>
          </motion.section>
        ) : null}
      </AnimatePresence>

      {trend.length > 1 ? (
        <section className="sheet p-5" aria-label="Recent classes">
          <h2 className="font-semibold">Recent classes</h2>
          <p className="mb-2 text-xs text-muted">Share of the class that attended. The dashed line is {required}%.</p>
          <AreaTrend name="Class attendance" points={trend} target={required} tone="green" height={110} />
        </section>
      ) : null}
    </div>
  );
}

function AddClass({ courseId, section, onClose, onAdded }: { courseId: number; section: { id: number; name: string }; onClose: () => void; onAdded: (id: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<{ id: number }>('/sessions', {
        course_id: courseId,
        section_id: section.id,
        session_date: form.get('session_date'),
        start_time: form.get('start_time'),
        topic: form.get('topic'),
      });
      onAdded(created.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Add a class for section ${section.name}`}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">
            <Input type="date" name="session_date" defaultValue={isoDate(new Date())} required />
          </Field>
          <Field label="Start time">
            <Input type="time" name="start_time" defaultValue="10:00" required />
          </Field>
        </div>
        <Field label="Topic (optional)">
          <Input name="topic" maxLength={200} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Add class
          </Button>
        </div>
      </form>
    </Modal>
  );
}
