import { Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { confirmAction } from '../lib/confirm';
import { Avatar } from '../components/Avatar';
import { Reveal, RevealItem } from '../components/motion';
import { IconButton } from '../components/parts';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, Textarea, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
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

function audienceOf(notice: Announcement): string {
  if (notice.course_title) return `For ${notice.course_title}`;
  if (notice.audience === 'department') return `For the ${notice.department_code ?? ''} department`;
  return { all: 'For everyone', students: 'For all students', faculty: 'For faculty' }[notice.audience] ?? '';
}

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api.get<{ announcements: Announcement[] }>('/announcements'), []);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const canPublish = user?.role === 'teacher' || user?.role === 'hod' || user?.role === 'admin';

  async function remove(id: number) {
    if (!(await confirmAction({ title: 'Delete this notice?', body: 'It disappears for everyone.', action: 'Delete', danger: true }))) return;
    await api.del(`/announcements/${id}`).then(reload);
  }

  const notices = data?.announcements ?? [];
  const pinned = notices.filter((notice) => notice.pinned);
  const rest = notices.filter((notice) => !notice.pinned);
  const mayEdit = (notice: Announcement) => user?.role === 'admin' || (canPublish && notice.author_name === user?.full_name);

  const controls = (notice: Announcement, light?: boolean) =>
    mayEdit(notice) ? (
      <span className="-mr-2 flex">
        <IconButton label={`Edit ${notice.title}`} icon={Pencil} onClick={() => setEditing(notice)} className={light ? 'text-on-deep! hover:bg-white/10! hover:text-white!' : undefined} />
        <IconButton label={`Delete ${notice.title}`} icon={Trash2} danger={!light} onClick={() => void remove(notice.id)} className={light ? 'text-on-deep! hover:bg-white/10! hover:text-white!' : undefined} />
      </span>
    ) : null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Notices</h1>
        {canPublish ? (
          <Button onClick={() => setOpen(true)}>
            <Plus size={18} aria-hidden />
            New notice
          </Button>
        ) : null}
      </div>
      {loading && !data ? <LoadingBlock /> : null}
      {error ? <Alert>{error}</Alert> : null}
      {data && notices.length === 0 ? (
        <div className="sheet mt-5">
          <EmptyState title="No notices" description="News from your teachers and department appears here." />
        </div>
      ) : null}

      {data ? (
        <Reveal className="mt-5 space-y-5">
          {pinned.map((notice) => (
            <RevealItem key={notice.id} className="deep rounded-3xl p-6 shadow-float sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <p className="flex items-center gap-2 text-sm text-[#ffcf5c]">
                  <Pin size={15} aria-hidden />
                  Pinned
                </p>
                {controls(notice, true)}
              </div>
              <h2 className="mt-2 text-2xl font-semibold leading-snug tracking-tight">{notice.title}</h2>
              <p className="mt-2 max-w-3xl whitespace-pre-wrap leading-relaxed text-white/90">{notice.body}</p>
              <p className="mt-4 text-xs text-on-deep-soft">
                {notice.author_name}, {formatDateTime(notice.published_at)}. {audienceOf(notice)}
              </p>
            </RevealItem>
          ))}
          <div className="grid items-start gap-5 lg:grid-cols-2">
            {rest.map((notice) => (
              <RevealItem key={notice.id} className="sheet p-6">
                <div className="flex items-start gap-3">
                  <Avatar name={notice.author_name} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-tight">{notice.author_name}</p>
                    <p className="text-xs text-muted">{formatDateTime(notice.published_at)}</p>
                  </div>
                  {controls(notice)}
                </div>
                <h2 className="mt-4 text-lg font-semibold leading-snug">{notice.title}</h2>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{notice.body}</p>
                <p className="mt-4 text-xs text-muted">{audienceOf(notice)}</p>
              </RevealItem>
            ))}
          </div>
        </Reveal>
      ) : null}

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
    <Modal open onClose={onClose} title="Edit notice">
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
    <Modal open onClose={onClose} title="New notice">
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
          <Field label="Subject (optional)">
            <Select name="course_id" defaultValue="">
              <option value="">No subject</option>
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
