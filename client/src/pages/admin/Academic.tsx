import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
  useAsync,
} from '../../components/ui';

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

const EDIT_FIELDS: Record<Kind, Array<{ name: string; label: string; type?: string; list?: Kind; min?: number; max?: number }>> = {
  department: [
    { name: 'code', label: 'Code' },
    { name: 'name', label: 'Name' },
  ],
  programme: [
    { name: 'code', label: 'Code' },
    { name: 'name', label: 'Name' },
    { name: 'department_id', label: 'Department', list: 'department' },
    { name: 'duration_years', label: 'Duration (years)', type: 'number', min: 1, max: 6 },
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
    { name: 'title', label: 'Title' },
    { name: 'description', label: 'Description' },
    { name: 'credits', label: 'Credits', type: 'number', min: 1, max: 10 },
    { name: 'semester_number', label: 'Semester number', type: 'number', min: 1, max: 8 },
  ],
};

export default function AcademicAdminPage() {
  const { data, loading, error, reload } = useAsync(() => api.get<Catalog>('/catalog'), []);
  const [modal, setModal] = useState<Kind | null>(null);
  const [editing, setEditing] = useState<{ kind: Kind; row: Row } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function activate(id: number) {
    try {
      await api.post(`/semesters/${id}/activate`);
      setProblem(null);
      setMessage('Active semester updated. New allocations use this semester.');
      reload();
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  async function create(kind: Kind, payload: Record<string, unknown>) {
    await api.post(`/${kind}s`, payload);
    setMessage(`${TITLES[kind]} created.`);
    setModal(null);
    setProblem(null);
    reload();
  }

  async function update(kind: Kind, id: number, payload: Record<string, unknown>) {
    await api.put(`/${kind}s/${id}`, payload);
    setMessage(`${TITLES[kind]} updated. The change is visible in every dashboard that reads it.`);
    setEditing(null);
    setProblem(null);
    reload();
  }

  async function remove(kind: Kind, id: number, label: string) {
    if (!window.confirm(`Delete ${TITLES[kind].toLowerCase()} “${label}”? This cannot be undone.`)) return;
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

  const actions = (kind: Kind, id: number, label: string, row: Row) => (
    <Td className="whitespace-nowrap text-xs">
      <button className="text-brand-600 hover:underline" onClick={() => setEditing({ kind, row })}>
        Edit
      </button>
      <button className="ml-3 text-rose-600 hover:underline" onClick={() => void remove(kind, id, label)}>
        Delete
      </button>
    </Td>
  );

  return (
    <div>
      <PageHeader
        title="Academic setup"
        description="Departments, programmes, batches, semesters, sections and courses form the academic master data."
        actions={
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TITLES) as Kind[]).map((kind) => (
              <Button key={kind} onClick={() => setModal(kind)}>
                {TITLES[kind]}
              </Button>
            ))}
          </div>
        }
      />

      {problem ? <Alert>{problem}</Alert> : null}
      {message ? <Alert tone="blue">{message}</Alert> : null}

      <div className="mt-4 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Departments"
            subtitle={`${data.departments.length} configured`}
            action={<Button size="sm" variant="secondary" onClick={() => setModal('department')}>Add</Button>}
          />
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.departments.map((dept) => (
                <tr key={dept.id}>
                  <Td className="font-medium text-slate-800">{dept.code}</Td>
                  <Td>{dept.name}</Td>
                  {actions('department', dept.id, dept.name, dept)}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader
            title="Semesters"
            subtitle={data.activeSemester ? `Active: semester ${data.activeSemester.number} (${data.activeSemester.academic_year})` : 'No active semester'}
            action={<Button size="sm" variant="secondary" onClick={() => setModal('semester')}>Add</Button>}
          />
          <Table>
            <thead>
              <tr>
                <Th>Semester</Th>
                <Th>Academic year</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.semesters.map((semester) => (
                <tr key={semester.id}>
                  <Td>Sem {semester.number}</Td>
                  <Td>{semester.academic_year}</Td>
                  <Td>{semester.is_active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</Td>
                  <Td className="whitespace-nowrap text-xs">
                    {!semester.is_active ? (
                      <button className="text-brand-600 hover:underline" onClick={() => void activate(semester.id)}>
                        Activate
                      </button>
                    ) : null}
                    <button
                      className="ml-3 text-brand-600 hover:underline"
                      onClick={() => setEditing({ kind: 'semester', row: semester })}
                    >
                      Edit
                    </button>
                    <button
                      className="ml-3 text-rose-600 hover:underline"
                      onClick={() => void remove('semester', semester.id, `Sem ${semester.number}`)}
                    >
                      Delete
                    </button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Programmes" action={<Button size="sm" variant="secondary" onClick={() => setModal('programme')}>Add</Button>} />
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th>Years</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.programmes.map((programme) => (
                <tr key={programme.id}>
                  <Td className="font-medium text-slate-800">{programme.code}</Td>
                  <Td className="text-xs">{programme.name}</Td>
                  <Td>{programme.duration_years}</Td>
                  {actions('programme', programme.id, programme.code, programme)}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Batches" action={<Button size="sm" variant="secondary" onClick={() => setModal('batch')}>Add</Button>} />
          <Table>
            <thead>
              <tr>
                <Th>Batch</Th>
                <Th>Years</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.batches.map((batch) => (
                <tr key={batch.id}>
                  <Td className="font-medium text-slate-800">{batch.name}</Td>
                  <Td className="text-xs">
                    {batch.start_year}–{batch.end_year}
                  </Td>
                  {actions('batch', batch.id, batch.name, batch)}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Sections" action={<Button size="sm" variant="secondary" onClick={() => setModal('section')}>Add</Button>} />
          <Table>
            <thead>
              <tr>
                <Th>Section</Th>
                <Th>Programme</Th>
                <Th>Batch</Th>
                <Th>Semester</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.sections.map((section) => (
                <tr key={section.id}>
                  <Td className="font-medium text-slate-800">{section.name}</Td>
                  <Td className="text-xs">{section.programme_code}</Td>
                  <Td className="text-xs">{section.batch_name}</Td>
                  <Td className="text-xs">Sem {section.semester_number}</Td>
                  {actions('section', section.id, section.name, section)}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card>
          <CardHeader title="Courses" action={<Button size="sm" variant="secondary" onClick={() => setModal('course')}>Add</Button>} />
          <Table>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Title</Th>
                <Th>Dept</Th>
                <Th>Sem</Th>
                <Th>Credits</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.courses.map((course) => (
                <tr key={course.id}>
                  <Td className="font-medium text-slate-800">{course.code}</Td>
                  <Td className="text-xs">{course.title}</Td>
                  <Td className="text-xs">{course.department_code}</Td>
                  <Td>{course.semester_number}</Td>
                  <Td>{course.credits}</Td>
                  {actions('course', course.id, course.code, course)}
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      {modal ? (
        <CreateModal
          kind={modal}
          catalog={data}
          onClose={() => setModal(null)}
          onCreate={(payload) => void create(modal, payload)}
        />
      ) : null}

      {editing ? (
        <EditModal
          kind={editing.kind}
          row={editing.row}
          catalog={data}
          onClose={() => setEditing(null)}
          onSave={(payload) => update(editing.kind, Number(editing.row.id), payload)}
        />
      ) : null}
    </div>
  );
}

function EditModal({
  kind,
  row,
  catalog,
  onClose,
  onSave,
}: {
  kind: Kind;
  row: Row;
  catalog: Catalog;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const optionsFor = (list?: Kind): Array<{ id: number; label: string }> => {
    if (list === 'department') return catalog.departments.map((d) => ({ id: d.id, label: d.code }));
    if (list === 'programme') return catalog.programmes.map((p) => ({ id: p.id, label: p.code }));
    if (list === 'batch') return catalog.batches.map((b) => ({ id: b.id, label: b.name }));
    if (list === 'semester') return catalog.semesters.map((s) => ({ id: s.id, label: `Sem ${s.number} (${s.academic_year})` }));
    return [];
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = {};
    EDIT_FIELDS[kind].forEach((field) => {
      const raw = form.get(field.name);
      const numeric = field.type === 'number' || field.list !== undefined;
      payload[field.name] = numeric ? Number(raw) : String(raw ?? '');
    });
    setBusy(true);
    setError(null);
    try {
      await onSave(payload);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Edit ${TITLES[kind].toLowerCase()}`}>
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        {EDIT_FIELDS[kind].map((field) => (
          <Field key={field.name} label={field.label}>
            {field.list ? (
              <Select name={field.name} defaultValue={String(row[field.name] ?? '')} required>
                <option value="">Select</option>
                {optionsFor(field.list).map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                name={field.name}
                type={field.type ?? 'text'}
                min={field.min}
                max={field.max}
                defaultValue={String(row[field.name] ?? '')}
                required
              />
            )}
          </Field>
        ))}
        <p className="text-xs text-slate-500">
          Records that are used by enrolments, marks, examinations or the timetable cannot be deleted. Keep them instead.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CreateModal({
  kind,
  catalog,
  onClose,
  onCreate,
}: {
  kind: Kind;
  catalog: Catalog;
  onClose: () => void;
  onCreate: (payload: Record<string, unknown>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload: Record<string, unknown> = {};
    form.forEach((value, key) => {
      payload[key] = key.endsWith('_id') || ['number', 'credits', 'duration_years', 'start_year', 'end_year', 'semester_number'].includes(key)
        ? Number(value)
        : value;
    });
    setBusy(true);
    setError(null);
    try {
      await onCreate(payload);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Add ${kind}`}>
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}

        {kind === 'department' ? (
          <>
            <Field label="Code"><Input name="code" required maxLength={10} placeholder="CSE" /></Field>
            <Field label="Name"><Input name="name" required placeholder="Computer Science & Engineering" /></Field>
          </>
        ) : null}

        {kind === 'programme' ? (
          <>
            <Field label="Code"><Input name="code" required placeholder="BTCS" /></Field>
            <Field label="Name"><Input name="name" required /></Field>
            <Field label="Department">
              <Select name="department_id" required defaultValue="">
                <option value="">Select</option>
                {catalog.departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>{dept.code}</option>
                ))}
              </Select>
            </Field>
            <Field label="Duration (years)"><Input name="duration_years" type="number" min={1} max={6} defaultValue={4} /></Field>
          </>
        ) : null}

        {kind === 'batch' ? (
          <>
            <Field label="Batch name"><Input name="name" required placeholder="2025-2029" /></Field>
            <Field label="Programme">
              <Select name="programme_id" required defaultValue="">
                <option value="">Select</option>
                {catalog.programmes.map((programme) => (
                  <option key={programme.id} value={programme.id}>{programme.code}</option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Start year"><Input name="start_year" type="number" min={2000} max={2100} required /></Field>
              <Field label="End year"><Input name="end_year" type="number" min={2000} max={2100} required /></Field>
            </div>
          </>
        ) : null}

        {kind === 'semester' ? (
          <>
            <Field label="Semester number"><Input name="number" type="number" min={1} max={12} required /></Field>
            <Field label="Academic year"><Input name="academic_year" required placeholder="2026-27" /></Field>
          </>
        ) : null}

        {kind === 'section' ? (
          <>
            <Field label="Section name"><Input name="name" required placeholder="C" /></Field>
            <Field label="Programme">
              <Select name="programme_id" required defaultValue="">
                <option value="">Select</option>
                {catalog.programmes.map((programme) => (
                  <option key={programme.id} value={programme.id}>{programme.code}</option>
                ))}
              </Select>
            </Field>
            <Field label="Batch">
              <Select name="batch_id" required defaultValue="">
                <option value="">Select</option>
                {catalog.batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>{batch.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Semester">
              <Select name="semester_id" required defaultValue="">
                <option value="">Select</option>
                {catalog.semesters.map((semester) => (
                  <option key={semester.id} value={semester.id}>Sem {semester.number} ({semester.academic_year})</option>
                ))}
              </Select>
            </Field>
          </>
        ) : null}

        {kind === 'course' ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Course code"><Input name="code" required placeholder="CS705" /></Field>
              <Field label="Credits"><Input name="credits" type="number" min={1} max={10} defaultValue={3} /></Field>
            </div>
            <Field label="Title"><Input name="title" required /></Field>
            <Field label="Description"><Input name="description" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Department">
                <Select name="department_id" required defaultValue="">
                  <option value="">Select</option>
                  {catalog.departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>{dept.code}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Semester number"><Input name="semester_number" type="number" min={1} max={8} defaultValue={7} /></Field>
            </div>
          </>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Create</Button>
        </div>
      </form>
    </Modal>
  );
}
