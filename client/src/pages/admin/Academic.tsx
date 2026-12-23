import { GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { confirmAction } from '../../lib/confirm';
import { Reveal, RevealItem, Segmented } from '../../components/motion';
import { DeepPanel, IconButton, SearchField } from '../../components/parts';
import { IconChip } from '../../components/Tile';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, cn, useAsync } from '../../components/ui';
import { api } from '../../lib/api';

interface Catalog {
  departments: Array<{ id: number; code: string; name: string }>;
  programmes: Array<{ id: number; code: string; name: string; department_id: number; duration_years: number }>;
  batches: Array<{ id: number; name: string; programme_id: number; start_year: number; end_year: number }>;
  semesters: Array<{ id: number; number: number; academic_year: string; is_active: boolean }>;
  sections: Array<{ id: number; name: string; programme_id: number; batch_id: number; semester_id: number; programme_code: string; batch_name: string; semester_number: number }>;
  courses: Array<{ id: number; code: string; title: string; description: string | null; credits: number; department_id: number; department_code: string; semester_number: number }>;
  activeSemester: { id: number; number: number; academic_year: string } | null;
}

type Kind = 'department' | 'programme' | 'batch' | 'semester' | 'section' | 'course';
type Row = Record<string, unknown>;

const TITLES: Record<Kind, string> = {
  department: 'Department',
  programme: 'Programme',
  batch: 'Batch',
  semester: 'Semester',
  section: 'Section',
  course: 'Course',
};

const FIELDS: Record<Kind, Array<{ name: string; label: string; type?: string; list?: Kind; min?: number; max?: number; optional?: boolean; createOnly?: boolean; start?: string | number }>> = {
  department: [
    { name: 'code', label: 'Code' },
    { name: 'name', label: 'Name' },
  ],
  programme: [
    { name: 'code', label: 'Code' },
    { name: 'name', label: 'Name' },
    { name: 'department_id', label: 'Department', list: 'department' },
    { name: 'duration_years', label: 'Duration (years)', type: 'number', min: 1, max: 6, start: 4 },
  ],
  batch: [
    { name: 'name', label: 'Batch name' },
    { name: 'programme_id', label: 'Programme', list: 'programme' },
    { name: 'start_year', label: 'Start year', type: 'number', min: 2000, max: 2100 },
    { name: 'end_year', label: 'End year', type: 'number', min: 2000, max: 2100 },
  ],
  semester: [
    { name: 'number', label: 'Semester number', type: 'number', min: 1, max: 12 },
    { name: 'academic_year', label: 'Academic year' },
  ],
  section: [
    { name: 'name', label: 'Section name' },
    { name: 'programme_id', label: 'Programme', list: 'programme' },
    { name: 'batch_id', label: 'Batch', list: 'batch' },
    { name: 'semester_id', label: 'Semester', list: 'semester' },
  ],
  course: [
    { name: 'code', label: 'Course code', createOnly: true },
    { name: 'department_id', label: 'Department', list: 'department', createOnly: true },
    { name: 'title', label: 'Title' },
    { name: 'description', label: 'Description', optional: true },
    { name: 'credits', label: 'Credits', type: 'number', min: 1, max: 10, start: 3 },
    { name: 'semester_number', label: 'Semester number', type: 'number', min: 1, max: 8 },
  ],
};

interface FormTarget {
  kind: Kind;
  /** The record to change, or the known parents of a new one. */
  row: Row;
}

export default function AcademicAdminPage() {
  const { data, loading, error, reload } = useAsync(() => api.get<Catalog>('/catalog'), []);
  const [view, setView] = useState<'structure' | 'courses'>('structure');
  const [form, setForm] = useState<FormTarget | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function activate(semester: { id: number; number: number }) {
    if (!(await confirmAction({ title: `Make semester ${semester.number} current?`, body: 'New classes and enrolments use the current semester.', action: 'Make current' }))) return;
    try {
      await api.post(`/semesters/${semester.id}/activate`);
      setProblem(null);
      setMessage(`Semester ${semester.number} is now current.`);
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function create(kind: Kind, payload: Record<string, unknown>) {
    await api.post(`/${kind}s`, payload);
    setMessage(`${TITLES[kind]} created.`);
    setForm(null);
    setProblem(null);
    reload();
  }

  async function update(kind: Kind, id: number, payload: Record<string, unknown>) {
    await api.put(`/${kind}s/${id}`, payload);
    setMessage(`${TITLES[kind]} saved.`);
    setForm(null);
    setProblem(null);
    reload();
  }

  async function remove(kind: Kind, id: number, label: string) {
    if (!(await confirmAction({ title: `Delete ${label}?`, body: 'This cannot be undone. A record that classes, marks or people still use is kept.', action: 'Delete', danger: true }))) return;
    try {
      await api.del(`/${kind}s/${id}`);
      setMessage(`${TITLES[kind]} deleted.`);
      setProblem(null);
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  if (loading) return <LoadingBlock />;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;

  const add = (kind: Kind, row: Row = {}) => setForm({ kind, row });
  const tools = (kind: Kind, row: { id: number }, label: string) => (
    <span className="flex">
      <IconButton label={`Edit ${label}`} icon={Pencil} onClick={() => setForm({ kind, row: row as unknown as Row })} />
      <IconButton label={`Delete ${label}`} icon={Trash2} danger onClick={() => void remove(kind, row.id, label)} />
    </span>
  );

  return (
    <div>
      <DeepPanel>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Academic setup</h1>
            <p className="mt-1 text-on-deep">
              {data.activeSemester ? `Semester ${data.activeSemester.number} of ${data.activeSemester.academic_year} is running.` : 'No semester is running. Choose one below.'}
            </p>
          </div>
          <Button variant="secondary" onClick={() => add('semester')}>
            <Plus size={17} aria-hidden />
            Semester
          </Button>
        </div>
        <ul className="mt-6 flex gap-3 overflow-x-auto pb-3 [scrollbar-color:rgb(255_255_255/0.3)_transparent] [scrollbar-width:thin]" aria-label="Semesters">
          {[...data.semesters].sort((a, b) => Number(b.is_active) - Number(a.is_active)).map((semester) => (
            <li key={semester.id} className={cn('flex w-52 shrink-0 flex-col rounded-2xl p-4', semester.is_active ? 'bg-sheet text-ink shadow-lift' : 'glass')}>
              <p className="text-lg font-semibold">Semester {semester.number}</p>
              <p className={cn('text-xs', semester.is_active ? 'text-muted' : 'text-on-deep-soft')}>{semester.academic_year}</p>
              <div className="mt-4 flex items-center justify-between">
                {semester.is_active ? (
                  <span className="text-sm font-medium text-green-ink">Running now</span>
                ) : (
                  <button type="button" onClick={() => void activate(semester)} className="min-h-10 text-sm font-medium underline-offset-4 hover:underline">
                    Make current
                  </button>
                )}
                <span className="-mr-2 flex">
                  <IconButton label={`Edit semester ${semester.number}`} icon={Pencil} onClick={() => setForm({ kind: 'semester', row: semester as unknown as Row })} className={semester.is_active ? undefined : 'text-on-deep! hover:bg-white/10!'} />
                  {semester.is_active ? null : <IconButton label={`Delete semester ${semester.number}`} icon={Trash2} onClick={() => void remove('semester', semester.id, `semester ${semester.number}`)} className="text-on-deep! hover:bg-white/10!" />}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </DeepPanel>

      <div className="mt-4 space-y-2">
        {problem ? <Alert>{problem}</Alert> : null}
        {message ? <Alert tone="green">{message}</Alert> : null}
      </div>
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          id="academic-view"
          label="Show"
          value={view}
          onChange={setView}
          options={[
            { id: 'structure', label: 'Departments and classes' },
            { id: 'courses', label: 'Courses', count: data.courses.length },
          ]}
        />
        <Button onClick={() => add(view === 'structure' ? 'department' : 'course')}>
          <Plus size={17} aria-hidden />
          {view === 'structure' ? 'Department' : 'Course'}
        </Button>
      </div>

      {view === 'structure' ? (
        <Reveal key="structure" className="grid items-start gap-5 xl:grid-cols-2">
          {data.departments.map((dept) => (
            <RevealItem key={dept.id} className="sheet p-5">
              <div className="flex items-center gap-3">
                <IconChip icon={GraduationCap} tone="blue" />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold leading-tight">{dept.name}</h2>
                  <p className="text-xs text-muted">{dept.code}</p>
                </div>
                {tools('department', dept, dept.name)}
              </div>
              {data.programmes
                .filter((programme) => programme.department_id === dept.id)
                .map((programme) => (
                  <div key={programme.id} className="mt-4 rounded-2xl bg-slate-50 p-4">
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 flex-1 text-sm font-medium leading-snug">
                        {programme.name}
                        <span className="block text-xs font-normal text-muted">
                          {programme.code}, {programme.duration_years} years
                        </span>
                      </p>
                      {tools('programme', programme, programme.code)}
                    </div>
                    {data.batches
                      .filter((batch) => batch.programme_id === programme.id)
                      .map((batch) => (
                        <div key={batch.id} className="mt-3 border-t border-ink/8 pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm">
                              Batch {batch.name}
                            </p>
                            {tools('batch', batch, `batch ${batch.name}`)}
                          </div>
                          <ul className="flex flex-wrap gap-2">
                            {data.sections
                              .filter((section) => section.batch_id === batch.id)
                              .map((section) => (
                                <li key={section.id} className="flex items-center rounded-xl bg-sheet pl-3 shadow-lift">
                                  <span className="text-sm">
                                    <span className="font-semibold">{section.name}</span>
                                    <span className="ml-1.5 text-xs text-muted">sem {section.semester_number}</span>
                                  </span>
                                  {tools('section', section, `section ${section.name}`)}
                                </li>
                              ))}
                            <li>
                              <AddButton label="Section" onClick={() => add('section', { programme_id: programme.id, batch_id: batch.id, semester_id: data.activeSemester?.id })} />
                            </li>
                          </ul>
                        </div>
                      ))}
                    <div className="mt-3">
                      <AddButton label="Batch" onClick={() => add('batch', { programme_id: programme.id })} />
                    </div>
                  </div>
                ))}
              <div className="mt-4">
                <AddButton label="Programme" onClick={() => add('programme', { department_id: dept.id })} />
              </div>
            </RevealItem>
          ))}
        </Reveal>
      ) : (
        <CourseList courses={data.courses} tools={(course) => tools('course', course, course.code)} />
      )}

      {form ? (
        <RecordModal
          key={`${form.kind}-${String(form.row.id ?? 'new')}`}
          target={form}
          catalog={data}
          onClose={() => setForm(null)}
          onSave={(payload) => (form.row.id ? update(form.kind, Number(form.row.id), payload) : create(form.kind, payload))}
        />
      ) : null}
    </div>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-10 items-center gap-1.5 rounded-xl border border-dashed border-edge/70 px-3 text-sm text-muted transition hover:border-action hover:text-action">
      <Plus size={15} aria-hidden />
      {label}
    </button>
  );
}

function CourseList({ courses, tools }: { courses: Catalog['courses']; tools: (course: Catalog['courses'][number]) => JSX.Element }) {
  const [query, setQuery] = useState('');
  const shown = courses.filter((course) => `${course.code} ${course.title} ${course.department_code}`.toLowerCase().includes(query.toLowerCase()));
  const semesters = [...new Set(shown.map((course) => course.semester_number))].sort((a, b) => b - a);
  return (
    <div>
      <SearchField aria-label="Search courses" placeholder="Code, title or department" value={query} onChange={(event) => setQuery(event.target.value)} className="sm:w-80" />
      {shown.length === 0 ? <div className="sheet mt-5"><EmptyState title="No course matches" /></div> : null}
      {semesters.map((semester) => (
        <section key={semester} className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">Semester {semester}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown
              .filter((course) => course.semester_number === semester)
              .map((course) => (
                <div key={course.id} className="sheet flex items-center gap-3 py-3 pl-5 pr-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug">{course.title}</p>
                    <p className="text-xs text-muted">
                      {course.code}, {course.department_code}, {course.credits} credits
                    </p>
                  </div>
                  {tools(course)}
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function RecordModal({ target, catalog, onClose, onSave }: { target: FormTarget; catalog: Catalog; onClose: () => void; onSave: (payload: Row) => Promise<void> }) {
  const { kind, row } = target;
  const editing = Boolean(row.id);
  const fields = FIELDS[kind].filter((field) => !editing || !field.createOnly);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options: Partial<Record<Kind, Array<{ id: number; label: string }>>> = {
    department: catalog.departments.map((d) => ({ id: d.id, label: d.name })),
    programme: catalog.programmes.map((p) => ({ id: p.id, label: p.name })),
    batch: catalog.batches.map((b) => ({ id: b.id, label: b.name })),
    semester: catalog.semesters.map((s) => ({ id: s.id, label: `Semester ${s.number}, ${s.academic_year}` })),
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(
      fields.map((field) => {
        const raw = String(form.get(field.name) ?? '');
        return [field.name, field.type === 'number' || field.list ? Number(raw) : raw];
      }),
    );
    setBusy(true);
    setError(null);
    try {
      await onSave(payload);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={editing ? `Edit ${TITLES[kind].toLowerCase()}` : `New ${TITLES[kind].toLowerCase()}`}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        {fields.map((field) => {
          const value = String(row[field.name] ?? field.start ?? '');
          return (
            <Field key={field.name} label={field.optional ? `${field.label} (optional)` : field.label}>
              {field.list ? (
                <Select name={field.name} defaultValue={value} required>
                  <option value="">Choose</option>
                  {options[field.list]!.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input name={field.name} type={field.type ?? 'text'} min={field.min} max={field.max} defaultValue={value} required={!field.optional} />
              )}
            </Field>
          );
        })}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {editing ? 'Save changes' : `Add ${TITLES[kind].toLowerCase()}`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
