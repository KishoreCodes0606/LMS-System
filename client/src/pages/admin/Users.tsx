import { UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { confirmAction } from '../../lib/confirm';
import { Segmented } from '../../components/motion';
import { SearchField } from '../../components/parts';
import { Alert, Badge, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, cn, useAsync } from '../../components/ui';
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
}

interface Catalog {
  departments: Array<{ id: number; code: string }>;
  programmes: Array<{ id: number; code: string }>;
  batches: Array<{ id: number; name: string }>;
  semesters: Array<{ id: number; number: number }>;
  sections: Array<{ id: number; name: string }>;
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

export default function UsersAdminPage() {
  const [role, setRole] = useState('');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const { data, loading, error, reload } = useAsync(
    () => api.get<{ users: UserRow[] }>(`/users?${role ? `role=${role}&` : ''}${query ? `q=${encodeURIComponent(query)}` : ''}`),
    [role, query],
  );

  async function toggleStatus(user: UserRow) {
    const turnOff = user.status === 'active';
    if (turnOff && !(await confirmAction({ title: `Turn off access for ${user.full_name}?`, body: 'They are signed out and cannot sign in again until you turn it back on. Their records stay.', action: 'Turn off', danger: true }))) return;
    try {
      await api.patch(`/users/${user.id}`, { status: user.status === 'active' ? 'inactive' : 'active' });
      setMessage({ tone: 'green', text: turnOff ? `${user.full_name} can no longer sign in.` : `${user.full_name} can sign in again.` });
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
      {loading && !data ? <LoadingBlock /> : null}
      {data ? (
        <p className="mb-2 mt-4 px-1 text-sm text-muted" aria-live="polite">
          {data.users.length} {data.users.length === 1 ? 'person' : 'people'}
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
          onSaved={() => {
            setEditUser(null);
            setMessage({ tone: 'green', text: 'Changes saved.' });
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
        programme_id: form.get('programme_id') ? Number(form.get('programme_id')) : null,
        batch_id: form.get('batch_id') ? Number(form.get('batch_id')) : null,
        semester_id: form.get('semester_id') ? Number(form.get('semester_id')) : null,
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Programme">
              <Select name="programme_id" defaultValue="">
                <option value="">Not set</option>
                {(catalog.data?.programmes ?? []).map((programme) => (
                  <option key={programme.id} value={programme.id}>
                    {programme.code}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Batch">
              <Select name="batch_id" defaultValue="">
                <option value="">Not set</option>
                {(catalog.data?.batches ?? []).map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {batch.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Semester">
              <Select name="semester_id" defaultValue="">
                <option value="">Not set</option>
                {(catalog.data?.semesters ?? []).map((semester) => (
                  <option key={semester.id} value={semester.id}>
                    Semester {semester.number}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Section">
              <Select name="section_id" defaultValue="">
                <option value="">Not set</option>
                {(catalog.data?.sections ?? []).map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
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

function EditUserModal({ user, onClose, onSaved }: { user: UserRow; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/users/${user.id}`, {
        full_name: form.get('full_name'),
        role: form.get('role'),
        status: form.get('status'),
        phone: form.get('phone') || null,
      });
      onSaved();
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
          <Field label="Role">
            <Select name="role" defaultValue={user.role}>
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
