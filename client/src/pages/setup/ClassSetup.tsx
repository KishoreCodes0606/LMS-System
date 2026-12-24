import { ArrowUpRight, Check, CircleAlert, FlagTriangleRight, LockOpen, Pencil, Plus, Trash2, UserRoundX } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Reveal, RevealItem, Segmented } from '../../components/motion';
import { DeepPanel, IconButton } from '../../components/parts';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, Textarea, cn, useAsync } from '../../components/ui';
import { useScope } from '../../lib/scope';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { confirmAction } from '../../lib/confirm';
import { formatDate } from '../../lib/format';
import { CourseList, RecordModal, type Catalog, type FormTarget } from '../admin/Academic';

export interface Missing {
  kind: 'subjects' | 'teacher' | 'students' | 'timetable';
  text: string;
}

interface SectionCard {
  id: number;
  name: string;
  label: string;
  batch_id: number;
  batch_name: string;
  programme_code: string;
  semester_number: number;
  academic_year: string;
  closed_at: string | null;
  reopened_until: string | null;
  reopen_reason: string | null;
  classes: number;
  students: number;
  missing: Missing[];
}

interface Setup {
  sections: SectionCard[];
  unplaced: Array<{ id: number; full_name: string; institutional_id: string; programme_code: string | null; batch_name: string | null }>;
  counts: Record<'departments' | 'programmes' | 'batches' | 'semesters' | 'sections' | 'courses' | 'hods' | 'teachers', number>;
}

type View = 'sections' | 'subjects' | 'plan';

export default function ClassSetupPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = (['subjects', 'plan'].includes(params.get('view') ?? '') ? params.get('view') : 'sections') as View;
  const setup = useAsync(() => api.get<Setup>('/setup'), []);
  const catalog = useAsync(() => api.get<Catalog>('/catalog'), []);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const isAdmin = user?.role === 'admin';

  if ((setup.loading && !setup.data) || (catalog.loading && !catalog.data)) return <LoadingBlock label="Opening class setup" />;
  if (setup.error || catalog.error || !setup.data || !catalog.data) return <Alert>{setup.error ?? catalog.error}</Alert>;
  const running = setup.data.sections.filter((row) => !row.closed_at);
  const ready = running.filter((row) => !row.missing.length).length;
  const reload = () => {
    setup.reload();
    catalog.reload();
  };
  const done = (text: string) => {
    setMessage({ tone: 'green', text });
    reload();
  };
  const failed = (err: unknown) => setMessage({ tone: 'red', text: (err as Error).message });

  return (
    <div>
      <DeepPanel>
        <h1 className="text-3xl font-semibold tracking-tight">Class setup</h1>
        <p className="mt-1 max-w-2xl text-on-deep">
          {running.length
            ? `${ready} of ${running.length} running ${running.length === 1 ? 'section is' : 'sections are'} ready to teach. A section needs subjects, a teacher for each, students and a timetable.`
            : 'Give each section its subjects, teachers, students and timetable.'}
        </p>
        {isAdmin && (!running.length || ready === 0) ? <NewCollege counts={setup.data.counts} /> : null}
      </DeepPanel>
      {message ? <div className="mt-4"><Alert tone={message.tone}>{message.text}</Alert></div> : null}

      <div className="my-5">
        <Segmented<View>
          id="setup-view"
          label="Show"
          value={view}
          onChange={(next) => setParams(next === 'sections' ? {} : { view: next }, { replace: true })}
          options={[
            { id: 'sections', label: 'Sections', count: running.length },
            { id: 'subjects', label: 'Subjects' },
            { id: 'plan', label: 'Branch plan' },
          ]}
        />
      </div>
      {view === 'sections' ? <Sections data={setup.data} isAdmin={isAdmin} onDone={done} onError={failed} /> : null}
      {view === 'subjects' ? <Subjects catalog={catalog.data} departmentId={isAdmin ? null : (user?.department_id ?? null)} onDone={done} onError={failed} /> : null}
      {view === 'plan' ? <Plan catalog={catalog.data} departmentId={isAdmin ? null : (user?.department_id ?? null)} /> : null}
    </div>
  );
}

/** The order in which an empty college is filled. Each step says who does it. */
function NewCollege({ counts }: { counts: Setup['counts'] }) {
  const steps: Array<[string, string, string, boolean]> = [
    ['Departments', 'Code and name', '/admin/academic', counts.departments > 0],
    ['Branches and batches', 'For example B.Tech CSE, 2026 to 2030', '/admin/academic', counts.programmes > 0 && counts.batches > 0],
    ['Semesters', 'Number and academic year', '/admin/academic', counts.semesters > 0],
    ['HODs and teachers', 'One account each', '/admin/users', counts.hods > 0 && counts.teachers > counts.hods],
    ['Subjects and branch plan', 'The HOD can do this', '/setup?view=subjects', counts.courses > 0],
    ['Sections', 'They start with the subjects of the plan', '/admin/academic', counts.sections > 0],
  ];
  const next = steps.findIndex(([, , , ok]) => !ok);
  return (
    <ol className="mt-6 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label="Set up a new college">
      {steps.map(([title, detail, to, ok], index) => (
        <li key={title}>
          <Link to={to} className={cn('flex min-h-16 items-center gap-3 rounded-2xl p-3.5 transition', index === next ? 'bg-sheet text-ink shadow-lift' : 'glass hover:bg-white/15')}>
            <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold', ok ? 'bg-green-solid text-white' : index === next ? 'bg-action-fill text-white' : 'bg-white/15')}>
              {ok ? <Check size={16} strokeWidth={2.5} aria-label="Done" /> : index + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium leading-tight">{title}</span>
              <span className={cn('block text-xs', index === next ? 'text-muted' : 'text-on-deep-soft')}>{detail}</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function Sections({ data, isAdmin, onDone, onError }: { data: Setup; isAdmin: boolean; onDone: (text: string) => void; onError: (err: unknown) => void }) {
  const [reopening, setReopening] = useState<SectionCard | null>(null);
  const scope = useScope();
  const all = data.sections.filter((row) => !row.closed_at);
  const running = all.filter((row) => scope.has(row.id));
  const finished = data.sections.filter((row) => row.closed_at && scope.has(row.id));
  const batches = [...new Map(running.map((row) => [`${row.batch_id}-${row.semester_number}`, row])).values()];

  async function place(studentId: number, name: string, sectionId: number) {
    try {
      const { unsettled } = await api.put<{ unsettled: string[] }>(`/students/${studentId}/section`, { section_id: sectionId });
      onDone(`${name} is placed.${unsettled.length ? ` ${unsettled.join(', ')} stays with the earlier section.` : ''}`);
    } catch (err) {
      onError(err);
    }
  }

  async function lock(row: SectionCard) {
    if (!(await confirmAction({ title: `Lock ${row.label} again?`, body: 'Marks and attendance can no longer be corrected.', action: 'Lock' }))) return;
    try {
      await api.del(`/sections/${row.id}/reopen`);
      onDone('The section is locked again.');
    } catch (err) {
      onError(err);
    }
  }

  return (
    <div className="space-y-8">
      <div className="-mt-5">{scope.bar}</div>
      {data.unplaced.length ? (
        <section className="sheet p-5" aria-label="Students without a section">
          <h2 className="flex items-center gap-2.5 font-semibold">
            <UserRoundX size={19} strokeWidth={1.75} className="text-orange-ink" aria-hidden />
            {data.unplaced.length} {data.unplaced.length === 1 ? 'student has' : 'students have'} no running section
          </h2>
          <ul className="mt-3 divide-y divide-rule/70">
            {data.unplaced.slice(0, 30).map((student) => (
              <li key={student.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-tight">{student.full_name}</span>
                  <span className="text-xs text-muted">{[student.institutional_id, student.programme_code, student.batch_name].filter(Boolean).join(', ')}</span>
                </span>
                <Select aria-label={`Section for ${student.full_name}`} value="" onChange={(event) => void place(student.id, student.full_name, Number(event.target.value))} className="w-full sm:w-80">
                  <option value="">Place in a section</option>
                  {all.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </Select>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!running.length ? (
        <div className="sheet">
          <EmptyState
            title="No running section"
            description={isAdmin ? 'Add one under Academic setup, inside its batch.' : 'The administrator adds sections to a batch. They appear here to be filled.'}
            action={isAdmin ? <Link to="/admin/academic" className="btn btn-primary inline-flex min-h-11 items-center rounded-lg px-5 text-sm font-semibold">Open academic setup</Link> : undefined}
          />
        </div>
      ) : null}

      {batches.map((head) => (
        <section key={`${head.batch_id}-${head.semester_number}`}>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {head.programme_code} {head.batch_name}
              </h2>
              <p className="text-sm text-muted">
                Semester {head.semester_number}, {head.academic_year}
              </p>
            </div>
            {isAdmin ? (
              <Link to={`/setup/batches/${head.batch_id}/finish`} className="btn btn-plain inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium">
                <FlagTriangleRight size={16} aria-hidden />
                Finish this semester
              </Link>
            ) : null}
          </div>
          <Reveal className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {running
              .filter((row) => row.batch_id === head.batch_id && row.semester_number === head.semester_number)
              .map((row) => (
                <RevealItem key={row.id}>
                  <Link to={`/setup/sections/${row.id}`} className="sheet lift flex h-full flex-col p-5">
                    <span className="flex items-start justify-between gap-3">
                      <span className="text-2xl font-semibold tracking-tight">Section {row.name}</span>
                      <ArrowUpRight size={18} strokeWidth={1.75} className="mt-1.5 text-muted" aria-hidden />
                    </span>
                    <span className="mt-1 text-sm text-muted">
                      {row.classes} {row.classes === 1 ? 'subject' : 'subjects'}, {row.students} {row.students === 1 ? 'student' : 'students'}
                    </span>
                    <span className="mt-auto pt-5">
                      {row.missing.length ? (
                        <span className="block space-y-1.5">
                          {row.missing.map((item) => (
                            <span key={item.kind} className="flex items-start gap-2 text-sm">
                              <CircleAlert size={16} className="mt-0.5 shrink-0 text-orange-ink" aria-hidden />
                              {item.text}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="flex items-center gap-2 text-sm font-medium text-green-ink">
                          <Check size={17} strokeWidth={2.5} aria-hidden />
                          Ready to teach
                        </span>
                      )}
                    </span>
                  </Link>
                </RevealItem>
              ))}
          </Reveal>
        </section>
      ))}

      {finished.length ? (
        <section>
          <h2 className="mb-1 text-lg font-semibold">Finished sections</h2>
          <p className="mb-3 text-sm text-muted">Their records can be read but not changed.{isAdmin ? ' You can open one for a few days to correct marks or attendance.' : ''}</p>
          <ul className="sheet divide-y divide-rule/70">
            {finished.map((row) => {
              const open = row.reopened_until !== null && Date.parse(row.reopened_until) > Date.now();
              return (
                <li key={row.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{row.label}</span>
                    <span className="text-xs text-muted">{open ? `Open for corrections until ${formatDate(row.reopened_until!)}. ${row.reopen_reason ?? ''}` : `Finished ${formatDate(row.closed_at!)}`}</span>
                  </span>
                  {open ? <Badge tone="amber">Open for corrections</Badge> : null}
                  {isAdmin ? (
                    open ? (
                      <Button size="sm" variant="secondary" onClick={() => void lock(row)}>
                        Lock again
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setReopening(row)}>
                        <LockOpen size={15} aria-hidden />
                        Correct marks
                      </Button>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {reopening ? (
        <ReopenModal
          section={reopening}
          onClose={() => setReopening(null)}
          onSaved={() => {
            setReopening(null);
            onDone('The section is open for corrections. Its teachers were told.');
          }}
        />
      ) : null}
    </div>
  );
}

function ReopenModal({ section, onClose, onSaved }: { section: SectionCard; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api.post(`/sections/${section.id}/reopen`, { reason: form.get('reason'), days: Number(form.get('days')) });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="Open for corrections">
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        <p className="text-sm text-muted">
          Teachers of {section.label} can correct marks and attendance. Nothing new can be added and nothing can be deleted. It locks by itself afterwards, and your reason stays in the audit log.
        </p>
        <Field label="Reason" hint="At least 10 characters">
          <Textarea name="reason" rows={3} required minLength={10} maxLength={400} />
        </Field>
        <Field label="For how many days">
          <Input name="days" type="number" min={1} max={14} defaultValue={3} required />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Open for corrections
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Subjects({ catalog, departmentId, onDone, onError }: { catalog: Catalog; departmentId: number | null; onDone: (text: string) => void; onError: (err: unknown) => void }) {
  const [form, setForm] = useState<FormTarget | null>(null);
  const courses = catalog.courses.filter((course) => departmentId === null || course.department_id === departmentId);

  async function remove(id: number, code: string) {
    if (!(await confirmAction({ title: `Delete ${code}?`, body: 'Only a subject that nothing refers to can be deleted.', action: 'Delete', danger: true }))) return;
    try {
      await api.del(`/courses/${id}`);
      onDone(`${code} deleted.`);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{departmentId === null ? 'Subjects of every department.' : 'Subjects your department teaches. A section can also take subjects of other departments.'}</p>
        <Button onClick={() => setForm({ kind: 'course', row: departmentId === null ? {} : { department_id: departmentId } })}>
          <Plus size={17} aria-hidden />
          New subject
        </Button>
      </div>
      {courses.length ? (
        <CourseList
          courses={courses}
          tools={(course) => (
            <span className="flex">
              <IconButton label={`Edit ${course.code}`} icon={Pencil} onClick={() => setForm({ kind: 'course', row: course as unknown as Record<string, unknown> })} />
              <IconButton label={`Delete ${course.code}`} icon={Trash2} danger onClick={() => void remove(course.id, course.code)} />
            </span>
          )}
        />
      ) : (
        <div className="sheet">
          <EmptyState title="No subjects yet" description="Add the subjects of the running semester first. Then put them into the branch plan." />
        </div>
      )}
      {form ? (
        <RecordModal
          target={form}
          catalog={departmentId === null ? catalog : { ...catalog, departments: catalog.departments.filter((row) => row.id === departmentId) }}
          onClose={() => setForm(null)}
          onSave={async (payload) => {
            if (form.row.id) await api.put(`/courses/${String(form.row.id)}`, payload);
            else await api.post('/courses', payload);
            setForm(null);
            onDone(form.row.id ? 'Subject saved.' : 'Subject added. Put it into the branch plan, or straight into a section.');
          }}
        />
      ) : null}
    </div>
  );
}

interface PlanRow {
  course_id: number;
  semester_number: number;
  kind: 'compulsory' | 'elective';
  code: string;
  title: string;
  credits: number;
  department_code: string;
}

function Plan({ catalog, departmentId }: { catalog: Catalog; departmentId: number | null }) {
  const programmes = catalog.programmes.filter((row) => departmentId === null || row.department_id === departmentId);
  const [programmeId, setProgrammeId] = useState(programmes[0]?.id ?? 0);
  const programme = programmes.find((row) => row.id === programmeId);
  const { data, loading, error, reload } = useAsync(() => (programmeId ? api.get<{ plan: PlanRow[] }>(`/programmes/${programmeId}/plan`) : Promise.resolve({ plan: [] })), [programmeId]);
  const [problem, setProblem] = useState<string | null>(null);
  if (!programme) {
    return (
      <div className="sheet">
        <EmptyState title="No branch yet" description="The administrator adds branches under Academic setup." />
      </div>
    );
  }
  const plan = data?.plan ?? [];

  async function save(semester: number, rows: Array<{ course_id: number; kind: string }>) {
    setProblem(null);
    try {
      await api.put(`/programmes/${programmeId}/plan`, { semester_number: semester, courses: rows.map(({ course_id, kind }) => ({ course_id, kind })) });
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted">What students of a branch take in each semester. A new section starts with these subjects. Changing the plan never changes a section that is already running.</p>
        <Select aria-label="Branch" value={programmeId} onChange={(event) => setProgrammeId(Number(event.target.value))} className="sm:w-80">
          {programmes.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </Select>
      </div>
      {problem || error ? <Alert>{problem ?? error}</Alert> : null}
      {loading && !data ? <LoadingBlock /> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: programme.duration_years * 2 }, (_, index) => index + 1).map((semester) => {
          const rows = plan.filter((row) => row.semester_number === semester);
          const choices = catalog.courses.filter((course) => !rows.some((row) => row.course_id === course.id)).sort((a, b) => Number(b.semester_number === semester) - Number(a.semester_number === semester) || a.code.localeCompare(b.code));
          return (
            <section key={semester} className="sheet p-5" aria-label={`Semester ${semester}`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-semibold">Semester {semester}</h2>
                <span className="text-xs text-muted">{rows.length ? `${rows.filter((row) => row.kind === 'compulsory').reduce((sum, row) => sum + row.credits, 0)} compulsory credits` : 'Nothing planned'}</span>
              </div>
              <ul className="mt-2 divide-y divide-rule/70">
                {rows.map((row) => (
                  <li key={row.course_id} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{row.title}</span>
                      <span className="text-xs text-muted">
                        {row.code}, {row.department_code}, {row.credits} credits
                      </span>
                    </span>
                    <Select
                      aria-label={`Who takes ${row.code}`}
                      value={row.kind}
                      onChange={(event) => void save(semester, rows.map((item) => (item.course_id === row.course_id ? { ...item, kind: event.target.value } : item)))}
                      className="w-32!"
                    >
                      <option value="compulsory">Everybody</option>
                      <option value="elective">Elective</option>
                    </Select>
                    <IconButton label={`Take ${row.code} out of semester ${semester}`} icon={Trash2} danger onClick={() => void save(semester, rows.filter((item) => item.course_id !== row.course_id))} />
                  </li>
                ))}
              </ul>
              <Select aria-label={`Add a subject to semester ${semester}`} value="" onChange={(event) => void save(semester, [...rows, { course_id: Number(event.target.value), kind: 'compulsory' }])} className="mt-3">
                <option value="">Add a subject</option>
                {choices.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.code} {course.title} (semester {course.semester_number})
                  </option>
                ))}
              </Select>
            </section>
          );
        })}
      </div>
    </div>
  );
}
