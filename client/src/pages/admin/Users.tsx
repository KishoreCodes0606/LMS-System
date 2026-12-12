import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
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

interface UserRow {
  id: number;
  full_name: string;
  email: string;
  institutional_id: string;
  role: string;
  status: string;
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
  const [message, setMessage] = useState<string | null>(null);
  const { data, loading, error, reload } = useAsync(
    () => api.get<{ users: UserRow[] }>(`/users?${role ? `role=${role}&` : ''}${query ? `q=${encodeURIComponent(query)}` : ''}`),
    [role, query],
  );

  async function toggleStatus(user: UserRow) {
    try {
      await api.patch(`/users/${user.id}`, { status: user.status === 'active' ? 'inactive' : 'active' });
      setMessage(`${user.full_name} is now ${user.status === 'active' ? 'inactive' : 'active'}.`);
      reload();
    } catch (err) {
      setMessage((err as Error).message);
    }
  }

  return (
    <div>
      <PageHeader
        title="Users and roles"
        description="Create accounts, change roles and deactivate access. Every change is audited."
        actions={<Button onClick={() => setCreateOpen(true)}>Add user</Button>}
      />

      {message ? <Alert tone="blue">{message}</Alert> : null}

      <Card>
        <CardHeader
          title={`${data?.users.length ?? 0} accounts`}
          action={
            <div className="flex flex-wrap gap-2">
              <Input
                placeholder="Search name, email, roll"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-52"
                aria-label="Search users"
              />
              <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role">
                <option value="">All roles</option>
                <option value="student">Student</option>
                <option value="teacher">Teacher</option>
                <option value="hod">HOD</option>
                <option value="admin">Administrator</option>
              </Select>
            </div>
          }
        />
        {loading ? <LoadingBlock /> : null}
        {error ? <Alert>{error}</Alert> : null}
        {data && data.users.length === 0 ? <EmptyState title="No users match" /> : null}
        {data && data.users.length > 0 ? (
          <Table>
            <thead>
              <tr>
                <Th>User</Th>
                <Th>Role</Th>
                <Th>Department</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.users.map((user) => (
                <tr key={user.id}>
                  <Td>
                    <p className="font-medium text-slate-800">{user.full_name}</p>
                    <p className="text-xs text-slate-500">
                      {user.email} · {user.institutional_id}
                    </p>
                  </Td>
                  <Td>
                    <Badge tone={ROLE_TONE[user.role] ?? 'slate'}>{user.role}</Badge>
                  </Td>
                  <Td className="text-xs">{user.department_name ?? '—'}</Td>
                  <Td>
                    <Badge tone={user.status === 'active' ? 'green' : 'red'}>{user.status}</Badge>
                  </Td>
                  <Td>
                    <div className="flex gap-1">
                      <Button size="sm" variant="secondary" onClick={() => setEditUser(user)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => void toggleStatus(user)}>
                        {user.status === 'active' ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </Card>

      {createOpen ? (
        <CreateUserModal
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            setMessage('User created.');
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
            setMessage('User updated.');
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
    <Modal open onClose={onClose} title="Add user" width="max-w-xl">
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
          <Field label="Initial password">
            <Input name="password" type="text" minLength={8} defaultValue="Passw0rd!" required />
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
            Create user
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EditUserModal({ user, onClose, onSaved }: { user: UserRow; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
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
    if (!window.confirm(`Reset the password for ${user.full_name} to Passw0rd! ?`)) return;
    setBusy(true);
    try {
      await api.post(`/users/${user.id}/reset-password`, { password: 'Passw0rd!' });
      setError(null);
      window.alert('Password reset to Passw0rd!');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Edit — ${user.full_name}`}>
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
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
          <Input name="phone" placeholder="Optional" />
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
