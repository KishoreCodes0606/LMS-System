import { UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { confirmAction } from '../../lib/confirm';
import { Segmented } from '../../components/motion';
import { SearchField } from '../../components/parts';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, cn, useAsync } from '../../components/ui';
import { useScope } from '../../lib/scope';
import { api } from '../../lib/api';

interface UserRow {
  id: number;
  full_name: string;
  email: string;
  institutional_id: string;
  role: string;
  status: string;
  phone: string | null;
  department_id: number | null;
  department_name: string | null;
  section_id: number | null;
}

interface Catalog {
  departments: Array<{ id: number; code: string }>;
  sections: Array<{ id: number; label: string; closed_at: string | null }>;
}

const ROLE_NAME: Record<string, string> = { admin: 'Admin', hod: 'HOD', teacher: 'Teacher', student: 'Student' };

/** A random first password, easy to read out: no 0/O or 1/l. */
function newPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  const picks = crypto.getRandomValues(new Uint32Array(12));
  return [...picks].map((n) => letters[n % letters.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
}

const ROLE_TONE: Record<string, 'green' | 'blue' | 'purple' | 'slate'> = {
  admin: 'purple',
  hod: 'green',
  teacher: 'blue',
  student: 'slate',
};

interface Saved {
  unsettled: string[];
  needs_teacher: Array<{ code: string; section_label: string }>;
}

/** What somebody has to settle after a change, in one sentence. */
function handover({ needs_teacher, unsettled }: Saved): string {
  const classes = needs_teacher.map((row) => `${row.code} (${row.section_label})`).join(', ');
  return `${classes ? ` These classes need another teacher: ${classes}. Choose one under class setup.` : ''}${unsettled.length ? ` ${unsettled.join(', ')} stays with the earlier section.` : ''}`;
}

export default function UsersAdminPage() {
  const [role, setRole] = useState('');
  const [query, setQuery] = useState('');
  const scope = useScope();
  const [limit, setLimit] = useState(60);
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const { data, loading, error, reload } = useAsync(
    // A search looks through the whole college, whatever is chosen above.
    () => api.get<{ users: UserRow[]; total: number }>(`/users?limit=${limit}${role ? `&role=${role}` : ''}${query ? `&q=${encodeURIComponent(query)}` : scope.people}`),
    [role, query, scope.people, limit],
  );

  async function toggleStatus(user: UserRow) {
    const turnOff = user.status === 'active';
    if (turnOff && !(await confirmAction({ title: `Turn off access for ${user.full_name}?`, body: 'They are signed out and cannot sign in again until you turn it back on. Their records stay.', action: 'Turn off', danger: true }))) return;
    try {
      const saved = await api.patch<Saved>(`/users/${user.id}`, { status: user.status === 'active' ? 'inactive' : 'active' });
      setMessage({ tone: 'green', text: `${turnOff ? `${user.full_name} can no longer sign in.` : `${user.full_name} can sign in again.`}${handover(saved)}` });
      reload();
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Users and roles</h1>
          <p className="mt-0.5 text-muted">Accounts, roles and access. Every change is logged.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <UserPlus size={18} aria-hidden />
          Add person
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          id="role-filter"
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { id: '', label: 'Everyone' },
            { id: 'student', label: 'Students' },
            { id: 'teacher', label: 'Teachers' },
            { id: 'hod', label: 'HODs' },
            { id: 'admin', label: 'Administrators' },
          ]}
        />
        <SearchField aria-label="Search people" placeholder="Name, email or roll number" value={query} onChange={(event) => setQuery(event.target.value)} className="w-full sm:w-72" />
      </div>
      <div className="mt-4 space-y-2">
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
        {error ? <Alert>{error}</Alert> : null}
      </div>
      {query ? null : scope.bar}
      {loading && !data ? <LoadingBlock /> : null}
      {data ? (
        <p className="mb-2 mt-4 px-1 text-sm text-muted" aria-live="polite">
          {data.users.length < data.total ? `${data.users.length} of ${data.total} people` : `${data.total} ${data.total === 1 ? 'person' : 'people'}`}
        </p>
      ) : null}
      {data?.users.length === 0 ? (
        <div className="sheet">
          <EmptyState title="Nobody matches" description="Check the spelling or choose another role." />
        </div>
      ) : null}

      <ul className={cn('grid gap-3 transition-opacity md:grid-cols-2 xl:grid-cols-3', loading && 'opacity-60')}>
        {(data?.users ?? []).map((user) => {
          const off = user.status !== 'active';
          return (
            <li key={user.id} className="sheet flex flex-col p-4">
              <div className="flex items-start gap-3">
                <Avatar name={user.full_name} className={cn('h-11 w-11', off && 'grayscale')} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium leading-tight">{user.full_name}</p>
                  <p className="truncate text-xs text-muted" title={user.email}>
                    {user.email}
                  </p>
                </div>
                <Badge tone={ROLE_TONE[user.role] ?? 'slate'}>{ROLE_NAME[user.role] ?? user.role}</Badge>
              </div>
              <p className="mt-3 truncate text-xs text-muted">
                {user.institutional_id}
                {user.department_name ? `, ${user.department_name}` : ''}
              </p>
              <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                <span className={cn('flex items-center gap-2 text-xs font-medium', off ? 'text-danger' : 'text-green-ink')}>
                  <span className={cn('h-2 w-2 rounded-full', off ? 'bg-danger-fill' : 'bg-green-solid')} aria-hidden />
                  {off ? 'Access off' : 'Active'}
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => void toggleStatus(user)}>
                    {off ? 'Turn on' : 'Turn off'}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setEditUser(user)}>
                    Edit
                  </Button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {data && data.users.length < data.total ? (
        <p className="mt-6 text-center">
          <Button variant="secondary" loading={loading} onClick={() => setLimit(limit + 60)}>
            Show more
          </Button>
        </p>
      ) : null}

      {createOpen ? (
        <CreateUserModal
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            setMessage({ tone: 'green', text: 'Account created. Give them the password you set.' });
            reload();
          }}
        />
      ) : null}

      {editUser ? (
        <EditUserModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onSaved={(saved) => {
            setEditUser(null);
            setMessage({ tone: 'green', text: `Changes saved.${handover(saved)}` });
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const catalog = useAsync(() => api.get<Catalog>('/catalog'), []);
  const [role, setRole] = useState('student');
  const [password] = useState(newPassword);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.post('/users', {
        full_name: form.get('full_name'),
        email: form.get('email'),
        institutional_id: form.get('institutional_id'),
        password: form.get('password'),
        role,
        department_id: form.get('department_id') ? Number(form.get('department_id')) : null,
        section_id: form.get('section_id') ? Number(form.get('section_id')) : null,
      });
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Add a person" width="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name">
            <Input name="full_name" required minLength={2} />
          </Field>
          <Field label="Institutional ID">
            <Input name="institutional_id" required minLength={3} />
          </Field>
        </div>
        <Field label="Email">
          <Input name="email" type="email" required />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First password" hint="Copy it now. It is not shown again.">
            <Input name="password" type="text" minLength={8} defaultValue={password} required autoComplete="off" />
          </Field>
          <Field label="Role">
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
              <option value="hod">HOD</option>
              <option value="admin">Administrator</option>
            </Select>
          </Field>
        </div>
        <Field label="Department">
          <Select name="department_id" defaultValue="">
            <option value="">Not set</option>
            {(catalog.data?.departments ?? []).map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.code}
              </option>
            ))}
          </Select>
        </Field>
        {role === 'student' ? (
          <Field label="Section" hint="Branch, batch, semester and compulsory subjects follow the section. To add a whole class, paste a list under class setup.">
            <SectionSelect sections={catalog.data?.sections ?? []} />
          </Field>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create account
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SectionSelect({ sections, value }: { sections: Catalog['sections']; value?: number | null }) {
  return (
    <Select name="section_id" defaultValue={value ?? ''} key={sections.length}>
      <option value="">No section yet</option>
      {sections
        .filter((section) => !section.closed_at || section.id === value)
        .map((section) => (
          <option key={section.id} value={section.id}>
            {section.label}
          </option>
        ))}
    </Select>
  );
}

function EditUserModal({ user, onClose, onSaved }: { user: UserRow; onClose: () => void; onSaved: (saved: Saved) => void }) {
  const catalog = useAsync(() => api.get<Catalog>('/catalog'), []);
  const [role, setRole] = useState(user.role);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const number = (name: string) => (form.get(name) ? Number(form.get(name)) : null);
      onSaved(
        await api.patch<Saved>(`/users/${user.id}`, {
          full_name: form.get('full_name'),
          email: form.get('email'),
          institutional_id: form.get('institutional_id'),
          role,
          status: form.get('status'),
          phone: form.get('phone') || null,
          department_id: number('department_id'),
          ...(role === 'student' ? { section_id: number('section_id') } : {}),
        }),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    const password = newPassword();
    if (!(await confirmAction({ title: `Reset the password for ${user.full_name}?`, body: 'They are signed out everywhere and need the new password you will see next.', action: 'Reset password', danger: true }))) return;
    setBusy(true);
    try {
      await api.post(`/users/${user.id}/reset-password`, { password });
      setError(null);
      setFresh(password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={user.full_name}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        {fresh ? (
          <div className="rounded-xl bg-green-soft p-4 text-green-ink" role="status">
            <p className="text-sm">New password. Copy it now, it is not shown again.</p>
            <p className="mt-1 select-all text-2xl font-semibold tracking-wide">{fresh}</p>
          </div>
        ) : null}
        <Field label="Full name">
          <Input name="full_name" defaultValue={user.full_name} required />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email">
            <Input name="email" type="email" defaultValue={user.email} required />
          </Field>
          <Field label="College ID">
            <Input name="institutional_id" defaultValue={user.institutional_id} required minLength={3} />
          </Field>
        </div>
        <Field label="Department">
          <Select name="department_id" defaultValue={user.department_id ?? ''} key={catalog.data?.departments.length ?? 0}>
            <option value="">Not set</option>
            {(catalog.data?.departments ?? []).map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.code}
              </option>
            ))}
          </Select>
        </Field>
        {role === 'student' ? (
          <Field label="Section" hint="Marks and attendance go along. Compulsory subjects follow the section.">
            <SectionSelect sections={catalog.data?.sections ?? []} value={user.section_id} />
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Role">
            <Select value={role} onChange={(event) => setRole(event.target.value)}>
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
              <option value="hod">HOD</option>
              <option value="admin">Administrator</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select name="status" defaultValue={user.status}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </Field>
        </div>
        <Field label="Phone">
          <Input name="phone" type="tel" defaultValue={user.phone ?? ''} />
        </Field>
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <Button type="button" variant="ghost" className="text-rose-600" onClick={() => void resetPassword()} loading={busy}>
            Reset password
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save changes
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
