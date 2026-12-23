import { Check, ClipboardPaste, Download, Plus, Trash2, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Avatar } from '../../components/Avatar';
import { Reveal, RevealItem, Segmented } from '../../components/motion';
import { BackLink, DeepPanel, IconButton, SearchField } from '../../components/parts';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, Textarea, cn, useAsync } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { confirmAction } from '../../lib/confirm';
import { DAY_NAMES } from '../../lib/format';
import { Week, type Slot } from '../Timetable';
import type { Missing } from './ClassSetup';

interface Teacher {
  id: number;
  full_name: string;
  status: string;
  department_code: string | null;
}
interface ClassRow {
  course_id: number;
  kind: 'compulsory' | 'elective';
  code: string;
  title: string;
  credits: number;
  department_code: string;
  students: number;
  slots: number;
  teachers: Teacher[];
}
interface Choice {
  id: number;
  student_id: number;
  course_id: number;
  status: string;
  code: string;
  full_name: string;
  institutional_id: string;
  here: boolean;
  member: boolean;
  section_name: string;
}
interface SetupData {
  section: { id: number; name: string; label: string; semester_number: number; closed_at: string | null; programme_id: number };
  missing: Missing[];
  classes: ClassRow[];
  students: Array<{ id: number; full_name: string; institutional_id: string; status: string }>;
  choices: Choice[];
  timetable: Slot[];
  copy_from: Array<{ id: number; label: string; finished: boolean }>;
}

type View = 'subjects' | 'students' | 'timetable';
interface Notes {
  onDone: (text: string) => void;
  onError: (err: unknown) => void;
}

const STEPS: Array<{ kind: Missing['kind']; label: string; view: View }> = [
  { kind: 'subjects', label: 'Subjects', view: 'subjects' },
  { kind: 'teacher', label: 'Teachers', view: 'subjects' },
  { kind: 'students', label: 'Students', view: 'students' },
  { kind: 'timetable', label: 'Timetable', view: 'timetable' },
];

export default function SectionSetupPage() {
  const sectionId = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const view = (['students', 'timetable'].includes(params.get('view') ?? '') ? params.get('view') : 'subjects') as View;
  const { data, loading, error, reload } = useAsync(() => api.get<SetupData>(`/sections/${sectionId}/setup`), [sectionId]);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);

  if (loading && !data) return <LoadingBlock label="Opening the section" />;
  if (error || !data) return <Alert>{error}</Alert>;
  const open = (next: View) => setParams(next === 'subjects' ? {} : { view: next }, { replace: true });
  const notes: Notes = {
    onDone: (text) => {
      setMessage(text ? { tone: 'green', text } : null);
      reload();
    },
    onError: (err) => setMessage({ tone: 'red', text: (err as Error).message }),
  };
  const locked = data.section.closed_at !== null;

  return (
    <div>
      <BackLink to="/setup">All sections</BackLink>
      <DeepPanel>
        <h1 className="text-3xl font-semibold tracking-tight">Section {data.section.name}</h1>
        <p className="mt-1 text-on-deep">{data.section.label}</p>
        <ol className="mt-6 grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="What a section needs">
          {STEPS.map((step) => {
            const gap = data.missing.find((row) => row.kind === step.kind);
            // Teachers and timetable mean nothing before there are subjects.
            const waits = !data.classes.length && step.kind !== 'subjects' && step.kind !== 'students';
            const ok = !gap && !waits;
            return (
              <li key={step.kind}>
                <button type="button" onClick={() => open(step.view)} className="glass flex h-full w-full items-start gap-3 p-3.5 text-left transition hover:bg-white/15">
                  <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', ok ? 'bg-green-solid' : 'border border-white/40')}>{ok ? <Check size={14} strokeWidth={3} aria-label="Done" /> : null}</span>
                  <span className="min-w-0">
                    <span className="block font-medium leading-tight">{step.label}</span>
                    <span className="mt-0.5 block text-xs text-on-deep-soft">{gap?.text ?? (waits ? 'After the subjects' : 'Done')}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </DeepPanel>
      <div className="mt-4 space-y-2">
        {locked ? <Alert tone="amber">This semester is finished, so its records cannot be changed.</Alert> : null}
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      </div>
      <div className="my-5">
        <Segmented<View>
          id="section-view"
          label="Show"
          value={view}
          onChange={open}
          options={[
            { id: 'subjects', label: 'Subjects and teachers', count: data.classes.length },
            { id: 'students', label: 'Students', count: data.students.filter((row) => row.status === 'active').length },
            { id: 'timetable', label: 'Timetable', count: data.timetable.length },
          ]}
        />
      </div>
      <fieldset disabled={locked} className="min-w-0">
        {view === 'subjects' ? <Subjects data={data} {...notes} /> : null}
        {view === 'students' ? <Students data={data} {...notes} /> : null}
        {view === 'timetable' ? <Timetable data={data} {...notes} /> : null}
      </fieldset>
    </div>
  );
}

// ---- Subjects and teachers -----------------------------------------------------------

function Subjects({ data, onDone, onError }: { data: SetupData } & Notes) {
  const catalog = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string; semester_number: number; department_code: string }> }>('/catalog'), []);
  const [assigning, setAssigning] = useState<ClassRow | null>(null);
  const base = `/sections/${data.section.id}`;
  const semester = data.section.semester_number;
  const others = (catalog.data?.courses ?? []).filter((course) => !data.classes.some((row) => row.course_id === course.id)).sort((a, b) => Number(b.semester_number === semester) - Number(a.semester_number === semester) || a.code.localeCompare(b.code));

  async function put(courseId: number, code: string, kind: string) {
    try {
      const { added } = await api.put<{ added: number }>(`${base}/classes/${courseId}`, { kind });
      onDone(kind === 'elective' ? `${code} is an elective. Students take it when you add them.` : `Everybody in the section takes ${code}.${added ? ` ${added} students were enrolled.` : ''}`);
    } catch (err) {
      onError(err);
    }
  }
  async function copy(from: number | null) {
    try {
      const result = await api.post<{ subjects: number; added: number }>(`${base}/copy-subjects`, { from_section_id: from });
      onDone(`${result.subjects} ${result.subjects === 1 ? 'subject' : 'subjects'} added.`);
    } catch (err) {
      onError(err);
    }
  }
  async function remove(row: ClassRow) {
    if (!(await confirmAction({ title: `Remove ${row.code} from this section?`, body: 'Its teacher, timetable slots and enrolments for this section go too. A class with records is kept.', action: 'Remove', danger: true }))) return;
    try {
      await api.del(`${base}/classes/${row.course_id}`);
      onDone(`${row.code} removed.`);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <div>
      <div className="mb-5 grid gap-3 lg:grid-cols-[1fr_auto]">
        <Select aria-label="Add a subject" value="" onChange={(event) => { const course = others.find((row) => row.id === Number(event.target.value)); if (course) void put(course.id, course.code, 'compulsory'); }}>
          <option value="">Add a subject</option>
          {others.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code} {course.title}, {course.department_code} (semester {course.semester_number})
            </option>
          ))}
        </Select>
        <span className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void copy(null)}>
            Add from the programme plan
          </Button>
          {data.copy_from.length ? (
            <Select aria-label="Copy the subjects of another section" value="" onChange={(event) => void copy(Number(event.target.value))} className="w-auto!">
              <option value="">Copy from a section</option>
              {data.copy_from.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </Select>
          ) : null}
        </span>
      </div>
      {!data.classes.length ? (
        <div className="sheet">
          <EmptyState title="No subjects yet" description="Add them from the programme plan, copy another section, or pick them one by one." />
        </div>
      ) : null}
      <Reveal className="grid gap-4 lg:grid-cols-2">
        {data.classes.map((row) => {
          const active = row.teachers.filter((teacher) => teacher.status === 'active');
          return (
            <RevealItem key={row.course_id} className="sheet flex flex-col p-5">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold leading-snug">{row.title}</h2>
                  <p className="text-xs text-muted">
                    {row.code}, {row.department_code}, {row.credits} credits
                  </p>
                </div>
                <Select aria-label={`Who takes ${row.code}`} value={row.kind} onChange={(event) => void put(row.course_id, row.code, event.target.value)} className="w-32!">
                  <option value="compulsory">Everybody</option>
                  <option value="elective">Elective</option>
                </Select>
                <IconButton label={`Remove ${row.code}`} icon={Trash2} danger onClick={() => void remove(row)} />
              </div>
              <button type="button" onClick={() => setAssigning(row)} className={cn('mt-4 flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 text-left transition', active.length ? 'well hover:shadow-lift' : 'border border-dashed border-edge/70 text-muted hover:border-action hover:text-action')}>
                {active.length ? (
                  <>
                    <span className="flex -space-x-2">
                      {active.map((teacher) => (
                        <Avatar key={teacher.id} name={teacher.full_name} className="h-9 w-9 ring-2 ring-sheet" />
                      ))}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{active.map((teacher) => teacher.full_name).join(', ')}</span>
                      <span className="text-xs text-muted">Change teacher</span>
                    </span>
                  </>
                ) : (
                  <>
                    <UserRound size={18} aria-hidden />
                    <span className="text-sm font-medium">{row.teachers.length ? `${row.teachers[0].full_name} has no access any more. Choose who takes over` : 'Choose a teacher'}</span>
                  </>
                )}
              </button>
              <p className="mt-3 text-xs text-muted">
                {row.students} {row.students === 1 ? 'student' : 'students'}, {row.slots ? `${row.slots} ${row.slots === 1 ? 'class' : 'classes'} a week` : 'not in the timetable yet'}
              </p>
            </RevealItem>
          );
        })}
      </Reveal>
      {assigning ? (
        <TeacherModal
          sectionId={data.section.id}
          row={assigning}
          onClose={() => setAssigning(null)}
          onSaved={() => {
            setAssigning(null);
            onDone(`Teacher saved for ${assigning.code}.`);
          }}
        />
      ) : null}
    </div>
  );
}

function TeacherModal({ sectionId, row, onClose, onSaved }: { sectionId: number; row: ClassRow; onClose: () => void; onSaved: () => void }) {
  const { user } = useAuth();
  const { data, loading, error } = useAsync(() => api.get<{ teachers: Array<{ id: number; full_name: string; department_id: number | null; department_name: string | null; role: string }> }>('/users/directory/teachers'), []);
  const [chosen, setChosen] = useState<number[]>(row.teachers.filter((teacher) => teacher.status === 'active').map((teacher) => teacher.id));
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = (data?.teachers ?? [])
    .filter((teacher) => `${teacher.full_name} ${teacher.department_name ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.department_id === user?.department_id) - Number(a.department_id === user?.department_id) || a.full_name.localeCompare(b.full_name));

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api.put(`/sections/${sectionId}/classes/${row.course_id}/teachers`, { teacher_ids: chosen });
      onSaved();
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Who teaches ${row.code}`}>
      <div className="space-y-4">
        {problem || error ? <Alert>{problem ?? error}</Alert> : null}
        <p className="text-sm text-muted">Teachers of any department can take the class. Choosing somebody else hands over its timetable slots. Records stay.</p>
        <SearchField aria-label="Search teachers" placeholder="Name or department" value={query} onChange={(event) => setQuery(event.target.value)} />
        {loading ? <LoadingBlock /> : null}
        <ul className="max-h-72 space-y-1.5 overflow-y-auto p-1">
          {shown.map((teacher) => {
            const on = chosen.includes(teacher.id);
            return (
              <li key={teacher.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setChosen((now) => (now.includes(teacher.id) ? now.filter((value) => value !== teacher.id) : [...now, teacher.id]))}
                  className={cn('flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left transition', on ? 'bg-blue-soft text-blue-ink' : 'hover:bg-ink/5')}
                >
                  <Avatar name={teacher.full_name} className="h-8 w-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{teacher.full_name}</span>
                    <span className="block truncate text-xs opacity-80">{[teacher.role === 'hod' ? 'HOD' : null, teacher.department_name].filter(Boolean).join(', ')}</span>
                  </span>
                  {on ? <Check size={18} strokeWidth={2.5} aria-hidden /> : null}
                </button>
              </li>
            );
          })}
          {data && !shown.length ? <li><EmptyState title="Nobody matches" description="The administrator adds teachers under Users and roles." /></li> : null}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            {chosen.length ? `Save ${chosen.length} ${chosen.length === 1 ? 'teacher' : 'teachers'}` : 'Save without a teacher'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---- Students --------------------------------------------------------------------------

function Students({ data, onDone }: { data: SetupData } & Notes) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<{ id: number; full_name: string } | null>(null);
  const [query, setQuery] = useState('');
  const students = data.students.filter((row) => `${row.full_name} ${row.institutional_id}`.toLowerCase().includes(query.toLowerCase()));
  const guests = [...new Map(data.choices.filter((row) => row.here && !row.member && row.status === 'active').map((row) => [row.student_id, row])).values()];

  const card = (row: { id: number; full_name: string; institutional_id: string; status?: string }, extra: string) => (
    <li key={row.id}>
      <button type="button" onClick={() => setOpen(row)} className="sheet lift flex w-full items-center gap-3 p-3.5 text-left">
        <Avatar name={row.full_name} className={cn('h-10 w-10', row.status === 'inactive' && 'grayscale')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{row.full_name}</span>
          <span className="block truncate text-xs text-muted">{[row.institutional_id, extra].filter(Boolean).join(', ')}</span>
        </span>
      </button>
    </li>
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <SearchField aria-label="Search students" placeholder="Name or college ID" value={query} onChange={(event) => setQuery(event.target.value)} className="w-full sm:w-72" />
        <Button onClick={() => setAdding(true)}>
          <ClipboardPaste size={17} aria-hidden />
          Add students
        </Button>
      </div>
      {!data.students.length ? (
        <div className="sheet">
          <EmptyState title="No students yet" description="Paste a list from a spreadsheet. Everybody is enrolled in the subjects that all students take." />
        </div>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {students.map((row) => {
          const own = data.choices.filter((choice) => choice.student_id === row.id);
          const plus = own.filter((choice) => choice.status === 'active').map((choice) => (choice.here ? choice.code : `${choice.code} with section ${choice.section_name}`));
          const minus = own.filter((choice) => choice.status === 'dropped' && choice.here).map((choice) => choice.code);
          return card(row, [row.status === 'inactive' ? 'access off' : '', plus.length ? `also ${plus.join(', ')}` : '', minus.length ? `without ${minus.join(', ')}` : ''].filter(Boolean).join(', '));
        })}
      </ul>
      {guests.length ? (
        <>
          <h2 className="mb-3 mt-7 text-lg font-semibold">From other sections</h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {guests.map((row) => card({ id: row.student_id, full_name: row.full_name, institutional_id: row.institutional_id }, `takes ${data.choices.filter((choice) => choice.student_id === row.student_id && choice.here && choice.status === 'active').map((choice) => choice.code).join(', ')}`))}
          </ul>
        </>
      ) : null}
      {adding ? <AddStudents section={data.section} onClose={() => setAdding(false)} onDone={onDone} /> : null}
      {open ? <StudentSubjects student={open} section={data.section} onClose={() => { setOpen(null); onDone(''); }} /> : null}
    </div>
  );
}

interface PastedRow {
  institutional_id: string;
  full_name: string;
  email: string;
}

/** Rows from a spreadsheet, in any column order. The ID is the part with a digit, the email the one with an @. */
export function readRows(text: string): PastedRow[] {
  return text
    .split(/\r?\n/)
    // A name may contain a comma, so a tab or semicolon goes first.
    .map((line) => line.split(line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',').map((part) => part.trim().replace(/^"|"$/g, '')).filter(Boolean))
    .filter((parts) => parts.length)
    .map((parts) => {
      const email = parts.find((part) => part.includes('@')) ?? '';
      const institutional_id = parts.find((part) => part !== email && /\d/.test(part)) ?? '';
      const full_name = parts.filter((part) => part !== email && part !== institutional_id).join(' ');
      return { institutional_id, full_name, email };
    })
    // A heading row has no digit in it.
    .filter((row) => row.institutional_id);
}

interface PlanRow extends PastedRow {
  action: 'place' | 'move' | 'already' | 'create' | 'problem';
  note: string;
}
const ACTION: Record<PlanRow['action'], { label: string; tone: 'green' | 'blue' | 'slate' | 'red' | 'purple' }> = {
  place: { label: 'Joins', tone: 'green' },
  move: { label: 'Moves here', tone: 'blue' },
  already: { label: 'Already here', tone: 'slate' },
  create: { label: 'New account', tone: 'purple' },
  problem: { label: 'Needs attention', tone: 'red' },
};

function AddStudents({ section, onClose, onDone }: { section: SetupData['section']; onClose: () => void; onDone: (text: string) => void }) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [created, setCreated] = useState<Array<{ full_name: string; institutional_id: string; email: string; password: string }> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `/sections/${section.id}/students`;

  async function run(dry: boolean) {
    const rows = readRows(text);
    if (!rows.length) return setProblem('No college ID found. Each line needs one, for example 12500126001.');
    setBusy(true);
    setProblem(null);
    try {
      if (dry) setPlan((await api.post<{ plan: PlanRow[] }>(url, { dry_run: true, rows })).plan);
      else {
        const saved = await api.post<{ placed: number; created: typeof created }>(url, { dry_run: false, rows });
        onDone(`${saved.placed} ${saved.placed === 1 ? 'student' : 'students'} placed in section ${section.name}.`);
        if (saved.created?.length) setCreated(saved.created);
        else onClose();
      }
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    const cell = (value: string) => `"${value.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const csv = ['Name,College ID,Email,First password', ...created!.map((row) => [row.full_name, row.institutional_id, row.email, row.password].map(cell).join(','))].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `first-passwords-section-${section.name}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  if (created) {
    return (
      <Modal open onClose={onClose} title="First passwords" width="max-w-xl">
        <div className="space-y-4">
          <Alert tone="amber">Save these now. They are not stored and are not shown again. Students can change theirs under Profile.</Alert>
          <ul className="max-h-72 divide-y divide-rule/70 overflow-y-auto">
            {created.map((row) => (
              <li key={row.institutional_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span>
                  <span className="block font-medium">{row.full_name}</span>
                  <span className="text-xs text-muted">{row.email}</span>
                </span>
                <span className="select-all font-semibold tracking-wide">{row.password}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              I have saved them
            </Button>
            <Button onClick={download}>
              <Download size={17} aria-hidden />
              Download the list
            </Button>
          </div>
        </div>
      </Modal>
    );
  }
  const bad = plan?.filter((row) => row.action === 'problem').length ?? 0;
  const useful = plan?.filter((row) => row.action !== 'problem' && row.action !== 'already').length ?? 0;
  return (
    <Modal open onClose={onClose} title={`Add students to section ${section.name}`} width="max-w-2xl">
      <div className="space-y-4">
        {problem ? <Alert>{problem}</Alert> : null}
        {plan ? (
          <>
            <p className="text-sm text-muted">{bad ? `${bad} ${bad === 1 ? 'row needs' : 'rows need'} attention. Nothing is saved until every row is clear.` : useful ? 'Check the list. Nothing is saved yet.' : 'Everybody on this list is already in the section.'}</p>
            <ul className="max-h-80 divide-y divide-rule/70 overflow-y-auto">
              {plan.map((row, index) => (
                <li key={index} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{row.full_name || row.institutional_id}</span>
                    <span className={cn('block text-xs', row.action === 'problem' ? 'text-danger' : 'text-muted')}>{[row.institutional_id, row.note].filter(Boolean).join('. ')}</span>
                  </span>
                  <Badge tone={ACTION[row.action].tone}>{ACTION[row.action].label}</Badge>
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPlan(null)}>
                Change the list
              </Button>
              <Button onClick={() => void run(false)} loading={busy} disabled={bad > 0 || !useful}>
                Add {useful} {useful === 1 ? 'student' : 'students'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <Field label="Paste the list" hint={user?.role === 'admin' ? 'One student per line: college ID, name, email. New students get an account.' : 'One student per line, starting with the college ID. New accounts are made by the administrator.'}>
              <Textarea rows={9} value={text} onChange={(event) => setText(event.target.value)} placeholder={'12500126001\tAsha Sen\tasha.sen@college.edu\n12500126002\tBimal Das\tbimal.das@college.edu'} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={() => void run(true)} loading={busy} disabled={!text.trim()}>
                Check the list
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

interface StudentSubjectsData {
  student: { id: number; section_id: number | null };
  takes: Array<{ id: number; course_id: number; code: string; title: string; status: string; section_id: number; section_label: string; here: boolean }>;
  options: Array<{ course_id: number; section_id: number; code: string; title: string; section_label: string }>;
}

/** One student: move to another section, add an elective or a subject to repeat, or drop one. */
function StudentSubjects({ student, section, onClose }: { student: { id: number; full_name: string }; section: SetupData['section']; onClose: () => void }) {
  const { data, loading, error, reload } = useAsync(() => api.get<StudentSubjectsData>(`/students/${student.id}/subjects`), [student.id]);
  const setup = useAsync(() => api.get<{ sections: Array<{ id: number; label: string; closed_at: string | null }> }>('/setup'), []);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  async function act(work: () => Promise<string>) {
    try {
      setMessage({ tone: 'green', text: await work() });
      reload();
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
    }
  }
  return (
    <Modal open onClose={onClose} title={student.full_name} width="max-w-xl">
      <div className="space-y-5">
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
        {error ? <Alert>{error}</Alert> : null}
        {loading && !data ? <LoadingBlock /> : null}
        {data ? (
          <>
            <div>
              <h3 className="mb-1 text-sm font-medium">Subjects</h3>
              <ul className="divide-y divide-rule/70">
                {data.takes.map((row) => (
                  <li key={row.id} className="flex items-center gap-3 py-2.5">
                    <span className={cn('min-w-0 flex-1', row.status === 'dropped' && 'text-muted')}>
                      <span className={cn('block truncate text-sm font-medium', row.status === 'dropped' && 'line-through')}>{row.title}</span>
                      <span className="text-xs text-muted">{[row.code, row.section_id === section.id ? '' : row.section_label, row.status === 'dropped' ? 'dropped' : ''].filter(Boolean).join(', ')}</span>
                    </span>
                    {!row.here ? null : row.status === 'active' ? (
                      <Button size="sm" variant="ghost" onClick={() => void act(async () => { await api.del(`/enrollments/${row.id}`); return `${row.code} dropped. It is not added again by itself.`; })}>
                        Drop
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => void act(async () => { await api.post('/enrollments', { student_id: student.id, course_id: row.course_id, section_id: row.section_id }); return `${row.code} is back.`; })}>
                        Add again
                      </Button>
                    )}
                  </li>
                ))}
                {!data.takes.length ? <li className="py-3 text-sm text-muted">No subjects yet.</li> : null}
              </ul>
            </div>
            <Field label="Add an elective or a subject to repeat">
              <Select
                value=""
                onChange={(event) => {
                  const option = data.options[Number(event.target.value)];
                  if (option) void act(async () => { await api.post('/enrollments', { student_id: student.id, course_id: option.course_id, section_id: option.section_id }); return `${option.code} added.`; });
                }}
              >
                <option value="">Choose a subject</option>
                {data.options.map((option, index) => (
                  <option key={`${option.course_id}-${option.section_id}`} value={index}>
                    {option.code} {option.title}, {option.section_label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Section" hint="Marks and attendance of the running semester stay with the student. Compulsory subjects follow the section.">
              <Select
                value={data.student.section_id ?? ''}
                onChange={(event) => {
                  const next = event.target.value ? Number(event.target.value) : null;
                  void act(async () => {
                    const { unsettled } = await api.put<{ unsettled: string[] }>(`/students/${student.id}/section`, { section_id: next });
                    return `${next ? 'Moved' : 'Taken out of the section'}.${unsettled.length ? ` ${unsettled.join(', ')} stays with the earlier section, because the new one does not take it.` : ''}`;
                  });
                }}
              >
                <option value="">No section</option>
                {(setup.data?.sections ?? []).filter((row) => !row.closed_at || row.id === data.student.section_id).map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        ) : null}
        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---- Timetable ----------------------------------------------------------------------------

function Timetable({ data, onDone, onError }: { data: SetupData } & Notes) {
  const [editing, setEditing] = useState<Slot | 'new' | null>(null);
  const taught = data.classes.filter((row) => row.teachers.some((teacher) => teacher.status === 'active'));
  async function remove(slot: Slot) {
    if (!(await confirmAction({ title: `Remove ${slot.code}?`, body: `${DAY_NAMES[slot.day_of_week - 1]} at ${slot.start_time} becomes free.`, action: 'Remove', danger: true }))) return;
    try {
      await api.del(`/timetable/${slot.id}`);
      onDone('Slot removed.');
    } catch (err) {
      onError(err);
    }
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{taught.length ? 'One teacher, room and section can hold one class at a time. Clashes are refused.' : 'Assign a teacher to a subject first.'}</p>
        <Button onClick={() => setEditing('new')} disabled={!taught.length}>
          <Plus size={17} aria-hidden />
          Add a class
        </Button>
      </div>
      {data.timetable.length ? (
        <Week slots={data.timetable} showSection={false} onEdit={setEditing} onRemove={(slot) => void remove(slot)} />
      ) : (
        <div className="sheet mt-5">
          <EmptyState title="The week is empty" description="Add the weekly classes of this section. Teachers can start each one with a tap." />
        </div>
      )}
      {editing ? (
        <SlotModal
          sectionId={data.section.id}
          classes={taught}
          slot={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onDone('Timetable saved.');
          }}
        />
      ) : null}
    </div>
  );
}

function SlotModal({ sectionId, classes, slot, onClose, onSaved }: { sectionId: number; classes: ClassRow[]; slot: Slot | null; onClose: () => void; onSaved: () => void }) {
  const [courseId, setCourseId] = useState(slot?.course_id ?? classes.find((row) => !row.slots)?.course_id ?? classes[0]?.course_id);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const teachers = classes.find((row) => row.course_id === courseId)?.teachers.filter((teacher) => teacher.status === 'active') ?? [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      section_id: sectionId,
      course_id: courseId,
      teacher_id: Number(form.get('teacher_id')),
      day_of_week: Number(form.get('day_of_week')),
      start_time: form.get('start_time'),
      end_time: form.get('end_time'),
      room: form.get('room'),
    };
    setBusy(true);
    setError(null);
    try {
      if (slot) await api.put(`/timetable/${slot.id}`, body);
      else await api.post('/timetable', body);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={slot ? 'Change this class' : 'Add a weekly class'}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Subject">
          <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value))}>
            {classes.map((row) => (
              <option key={row.course_id} value={row.course_id}>
                {row.code} {row.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Teacher">
          <Select name="teacher_id" key={courseId} defaultValue={slot?.teacher_id ?? teachers[0]?.id} required>
            {teachers.map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.full_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day">
          <Select name="day_of_week" defaultValue={slot?.day_of_week ?? 1}>
            {DAY_NAMES.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="From">
            <Input name="start_time" type="time" defaultValue={slot?.start_time ?? '09:00'} required />
          </Field>
          <Field label="To">
            <Input name="end_time" type="time" defaultValue={slot?.end_time ?? '10:00'} required />
          </Field>
          <Field label="Room">
            <Input name="room" defaultValue={slot?.room ?? ''} required maxLength={40} />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {slot ? 'Save changes' : 'Add to the week'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
