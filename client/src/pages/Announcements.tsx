import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Textarea,
  useAsync,
} from '../components/ui';
import { formatDateTime } from '../lib/format';

interface Announcement {
  id: number;
  title: string;
  body: string;
  audience: string;
  pinned: boolean;
  published_at: string;
  author_name: string;
  course_code: string | null;
  course_title: string | null;
  department_code: string | null;
}

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ announcements: Announcement[] }>('/announcements'), []);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const canPublish = user?.role === 'teacher' || user?.role === 'hod' || user?.role === 'admin';

  async function remove(id: number) {
    if (!window.confirm('Delete this announcement?')) return;
    await api.del(`/announcements/${id}`).then(reload);
  }

  return (
    <div>
      <PageHeader
        title="Announcements"
        description="Notices for your courses and department. Pinned notices stay at the top."
        actions={canPublish ? <Button onClick={() => setOpen(true)}>Publish notice</Button> : null}
      />
      {loading ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {!loading && (data?.announcements.length ?? 0) === 0 ? (
        <Card>
          <EmptyState title="No announcements" description="Notices from your teachers and department will appear here." />
        </Card>
      ) : null}

      <div className="space-y-3">
        {(data?.announcements ?? []).map((notice) => (
          <Card key={notice.id} className={notice.pinned ? 'border-brand-200' : ''}>
            <div className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {notice.pinned ? <Badge tone="blue">Pinned</Badge> : null}
                    <Badge tone="slate">{notice.audience}</Badge>
                    {notice.course_code ? <Badge tone="purple">{notice.course_code}</Badge> : null}
                    {notice.department_code ? <Badge tone="green">{notice.department_code}</Badge> : null}
                  </div>
                  <h2 className="mt-2 text-base font-semibold text-slate-900">{notice.title}</h2>
                </div>
                <p className="text-xs text-slate-400">{formatDateTime(notice.published_at)}</p>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{notice.body}</p>
              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>By {notice.author_name}</span>
                {canPublish ? (
                  <div className="flex gap-3">
                    <button className="text-brand-600 hover:underline" onClick={() => setEditing(notice)}>
                      Edit
                    </button>
                    <button className="text-rose-600 hover:underline" onClick={() => void remove(notice.id)}>
                      Delete
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {open ? (
        <PublishModal
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false);
            reload();
          }}
        />
      ) : null}

      {editing ? (
        <EditNoticeModal
          notice={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function EditNoticeModal({
  notice,
  onClose,
  onSaved,
}: {
  notice: Announcement;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.put(`/announcements/${notice.id}`, {
        title: form.get('title'),
        body: form.get('body'),
        pinned: form.get('pinned') === 'on',
      });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Edit announcement">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Title">
          <Input name="title" required minLength={2} defaultValue={notice.title} />
        </Field>
        <Field label="Message">
          <Textarea name="body" required minLength={2} rows={5} defaultValue={notice.body} />
        </Field>
        <p className="text-xs text-slate-500">
          Audience stays {notice.audience}. The previous text is kept in the audit log.
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="pinned" className="h-4 w-4" defaultChecked={notice.pinned} /> Pin to the top
        </label>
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

function PublishModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const catalog = useAsync(() => api.get<{ departments: Array<{ id: number; code: string }> }>('/catalog'), []);
  const [audience, setAudience] = useState('students');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api.post('/announcements', {
        title: form.get('title'),
        body: form.get('body'),
        audience,
        course_id: form.get('course_id') ? Number(form.get('course_id')) : null,
        department_id: form.get('department_id') ? Number(form.get('department_id')) : null,
        pinned: form.get('pinned') === 'on',
      });
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Publish announcement">
      <form onSubmit={submit} className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Title">
          <Input name="title" required minLength={2} placeholder="Lab schedule change" />
        </Field>
        <Field label="Message">
          <Textarea name="body" required minLength={2} rows={5} placeholder="What changed and what students should do" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Audience">
            <Select value={audience} onChange={(e) => setAudience(e.target.value)}>
              <option value="all">Everyone</option>
              <option value="students">Students</option>
              <option value="faculty">Faculty</option>
              <option value="department">Department</option>
            </Select>
          </Field>
          <Field label="Course (optional)">
            <Select name="course_id" defaultValue="">
              <option value="">No course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {audience === 'department' ? (
          <Field label="Department">
            <Select name="department_id" required defaultValue="">
              <option value="">Select department</option>
              {(catalog.data?.departments ?? []).map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.code}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="pinned" className="h-4 w-4" /> Pin to the top
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Publish
          </Button>
        </div>
      </form>
    </Modal>
  );
}
