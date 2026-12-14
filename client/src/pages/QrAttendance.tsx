import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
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
} from '../components/ui';
import { formatDate, formatDateTime } from '../lib/format';

export default function QrAttendancePage() {
  const { user } = useAuth();
  if (user?.role === 'student') return <StudentCheckIn />;
  if (user?.role === 'hod') return <HodView />;
  return <TeacherQr />;
}

// ---- Teacher ---------------------------------------------------------------

interface SessionRow {
  id: number;
  session_date: string;
  start_time: string | null;
  topic: string | null;
  section_name: string;
  checked_in: number;
}

interface MonitorData {
  session: { id: number; status: string; closes_at: string; duration_minutes: number };
  class_session: { session_date: string; start_time: string | null; course_id: number; section_id: number };
  checked_in: Array<{ student_id: number; full_name: string; institutional_id: string; status: string; verification_method: string; marked_at: string }>;
  pending: Array<{ student_id: number; full_name: string; institutional_id: string }>;
  token_active: boolean;
}

function TeacherQr() {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const [courseId, setCourseId] = useState<number | ''>('');
  const [startOpen, setStartOpen] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const sessions = useAsync(
    () => (courseId ? api.get<{ sessions: SessionRow[] }>(`/attendance-sessions?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );
  const classSessions = useAsync(
    () => (courseId ? api.get<{ sessions: Array<{ id: number; session_date: string; start_time: string | null; section_name: string; topic: string | null; status: string }> }>(`/sessions?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );

  return (
    <div>
      <PageHeader
        title="QR attendance"
        description="Open a short-lived QR session. Students scan the code from their own account to check in."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value) || '')} aria-label="Select course">
              <option value="">Select a course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>{course.code}</option>
              ))}
            </Select>
            <Button disabled={!courseId} onClick={() => setStartOpen(true)}>Start QR session</Button>
          </div>
        }
      />
      {sessions.loading ? <LoadingBlock /> : null}
      {sessions.error ? <Alert>{sessions.error}</Alert> : null}
      {!courseId ? (
        <Card><EmptyState title="Choose a course" description="Then start a QR session for one of its classes." /></Card>
      ) : (
        <Card>
          <CardHeader title="Recent QR sessions" subtitle="Token codes expire after 90 seconds and are replaced on refresh." />
          {(sessions.data?.sessions ?? []).length === 0 ? (
            <EmptyState title="No QR sessions yet" />
          ) : (
            <Table className="min-w-[640px]">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Section</Th>
                  <Th>Checked in</Th>
                  <Th>Opened</Th>
                  <Th>Status</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {(sessions.data?.sessions ?? []).map((row) => (
                  <tr key={row.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDate(row.session_date)} {row.start_time ?? ''}</Td>
                    <Td className="text-xs">{row.section_name}</Td>
                    <Td className="text-xs">{row.checked_in}</Td>
                    <Td className="text-xs">{formatDateTime((row as unknown as { opened_at: string }).opened_at)}</Td>
                    <Td className="text-xs text-slate-500">Token rotates</Td>
                    <Td><Button size="sm" variant="secondary" onClick={() => setActiveId(row.id)}>Open</Button></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {startOpen ? (
        <StartSessionModal
          classSessions={classSessions.data?.sessions ?? []}
          onClose={() => setStartOpen(false)}
          onStarted={(id) => {
            setStartOpen(false);
            setActiveId(id);
            sessions.reload();
          }}
        />
      ) : null}

      {activeId ? <QrMonitorPanel sessionId={activeId} onClose={() => { setActiveId(null); sessions.reload(); }} /> : null}
    </div>
  );
}

function StartSessionModal({
  classSessions,
  onClose,
  onStarted,
}: {
  classSessions: Array<{ id: number; session_date: string; start_time: string | null; section_name: string; topic: string | null; status: string }>;
  onClose: () => void;
  onStarted: (id: number) => void;
}) {
  const [classSessionId, setClassSessionId] = useState('');
  const [duration, setDuration] = useState(15);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ session: { id: number } }>('/attendance-sessions', {
        class_session_id: Number(classSessionId),
        duration_minutes: duration,
      });
      onStarted(result.session.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Start a QR attendance session">
      <div className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Class session">
          <Select value={classSessionId} onChange={(event) => setClassSessionId(event.target.value)}>
            <option value="">Select a class</option>
            {classSessions.map((row) => (
              <option key={row.id} value={row.id}>
                {formatDate(row.session_date)} · {row.start_time ?? ''} · Section {row.section_name}
                {row.topic ? ` · ${row.topic}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Open for (minutes)">
          <Input type="number" min={1} max={120} value={duration} onChange={(event) => setDuration(Number(event.target.value))} />
        </Field>
        <p className="text-xs text-slate-500">
          You need a class session first. Create one on the Attendance page if the list is empty.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void start()} loading={busy} disabled={!classSessionId}>Generate QR</Button>
        </div>
      </div>
    </Modal>
  );
}

function QrMonitorPanel({ sessionId, onClose }: { sessionId: number; onClose: () => void }) {
  const monitor = useAsync(() => api.get<MonitorData>(`/attendance-sessions/${sessionId}`), [sessionId]);
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const refreshing = useRef(false);

  async function refreshToken() {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const result = await api.post<{ token: string; expires_at: string }>(`/attendance-sessions/${sessionId}/token`, {});
      setToken(result.token);
      setExpiresAt(result.expires_at);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      refreshing.current = false;
    }
  }

  useEffect(() => {
    void refreshToken();
    const tokenTimer = window.setInterval(() => void refreshToken(), 60_000);
    const poll = window.setInterval(() => monitor.reload(), 5_000);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(tokenTimer);
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (!token) return;
    QRCode.toDataURL(token, { width: 260, margin: 1 }).then(setQrImage).catch(() => setQrImage(null));
  }, [token]);

  async function close() {
    if (!window.confirm('Close this attendance session? Later scans will be refused.')) return;
    setBusy(true);
    try {
      await api.post(`/attendance-sessions/${sessionId}/close`, {});
      monitor.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const secondsLeft = expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000)) : 0;
  const closed = monitor.data?.session.status !== 'open';

  return (
    <Modal open onClose={onClose} title="Live QR attendance" width="max-w-2xl">
      {monitor.loading ? <LoadingBlock /> : null}
      {monitor.error ? <Alert>{monitor.error}</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}
      {monitor.data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-slate-800">
                {formatDate(monitor.data.class_session.session_date)} · {monitor.data.class_session.start_time ?? ''}
              </p>
              <p className="text-xs text-slate-500">Checked in: {monitor.data.checked_in.length}</p>
            </div>
            <Badge tone={closed ? 'slate' : 'green'}>{closed ? 'Closed' : 'Open'}</Badge>
          </div>

          {!closed ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-4">
              {qrImage ? <img src={qrImage} alt="Attendance QR code" className="h-64 w-64" /> : <LoadingBlock label="Making the code…" />}
              <p className="text-xs text-slate-500">Code changes every minute. Expires in {secondsLeft}s.</p>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => void refreshToken()}>New code</Button>
                <Button size="sm" variant="danger" onClick={() => void close()} loading={busy}>Close session</Button>
              </div>
            </div>
          ) : (
            <Alert tone="amber">This session is closed. Start a new session for the next class.</Alert>
          )}

          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Checked in</p>
            {monitor.data.checked_in.length === 0 ? (
              <p className="text-sm text-slate-500">No student has checked in yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {monitor.data.checked_in.map((row) => (
                  <li key={row.student_id} className="flex justify-between gap-2 py-1.5">
                    <span>{row.full_name} <span className="text-xs text-slate-500">{row.institutional_id}</span></span>
                    <span className="text-xs text-slate-500">{row.verification_method === 'qr' ? 'QR' : 'Manual'} · {formatDateTime(row.marked_at ?? null)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Not checked in ({monitor.data.pending.length})</p>
            <p className="text-sm text-slate-600">{monitor.data.pending.map((row) => row.full_name).join(', ') || 'Everyone is in.'}</p>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ---- HOD -------------------------------------------------------------------

function HodView() {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const [courseId, setCourseId] = useState<number | ''>('');
  const sessions = useAsync(
    () => (courseId ? api.get<{ sessions: SessionRow[] }>(`/attendance-sessions?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );
  return (
    <div>
      <PageHeader title="QR attendance oversight" description="Read-only view of QR sessions in your department." />
      <Card>
        <CardHeader
          title="Sessions"
          action={
            <Select value={courseId} onChange={(event) => setCourseId(Number(event.target.value) || '')} aria-label="Select course">
              <option value="">Select a course</option>
              {(courses.data?.courses ?? []).map((course) => (
                <option key={course.id} value={course.id}>{course.code}</option>
              ))}
            </Select>
          }
        />
        {sessions.loading ? <LoadingBlock /> : null}
        {sessions.error ? <Alert>{sessions.error}</Alert> : null}
        {!courseId ? <EmptyState title="Choose a course" /> : null}
        {courseId && (sessions.data?.sessions ?? []).length === 0 ? <EmptyState title="No QR sessions" /> : null}
        {courseId && (sessions.data?.sessions ?? []).length > 0 ? (
          <Table>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Section</Th>
                <Th>Checked in</Th>
              </tr>
            </thead>
            <tbody>
              {(sessions.data?.sessions ?? []).map((row) => (
                <tr key={row.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDate(row.session_date)} {row.start_time ?? ''}</Td>
                  <Td className="text-xs">{row.section_name}</Td>
                  <Td className="text-xs">{row.checked_in}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </Card>
    </div>
  );
}

// ---- Student ---------------------------------------------------------------

function StudentCheckIn() {
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimer = useRef<number | null>(null);
  const startingRef = useRef(false);
  const history = useAsync(
    () => api.get<{ history: Array<{ status: string; session_date: string; topic: string | null; code: string; title: string }> }>('/attendance/me'),
    [],
  );

  useEffect(
    () => () => {
      if (scanTimer.current) window.clearTimeout(scanTimer.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    },
    [],
  );

  async function checkIn(code: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<{ ok: boolean; session_date: string }>('/attendance/check-in', { token: code.trim() });
      setMessage(`Attendance recorded for ${formatDate(result.session_date)}.`);
      setToken('');
      history.reload();
      stopCamera();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function stopCamera() {
    if (scanTimer.current) {
      window.clearTimeout(scanTimer.current);
      scanTimer.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  async function startCamera() {
    // A fast double click must not open a second camera stream.
    if (startingRef.current || streamRef.current) return;
    startingRef.current = true;
    setCameraNote(null);
    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!BarcodeDetectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setCameraNote('This browser cannot scan QR codes. Type the code the teacher shows instead.');
      startingRef.current = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraOn(true);
    } catch {
      setCameraNote('Camera permission was refused or no camera is available. Type the code instead.');
      stopCamera();
    } finally {
      startingRef.current = false;
    }
  }

  /**
   * The video element is created by the state change above, so the stream is
   * attached here. Attaching it inside startCamera found a null element and the
   * preview never started.
   */
  useEffect(() => {
    if (!cameraOn) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (!BarcodeDetectorCtor) return;
    const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
    let stopped = false;
    video.srcObject = stream;
    const scan = async () => {
      if (stopped || !videoRef.current) return;
      try {
        const found = await detector.detect(videoRef.current);
        const value = found[0]?.rawValue;
        if (value) {
          stopped = true;
          stopCamera();
          await checkIn(value);
          return;
        }
      } catch {
        /* keep scanning */
      }
      if (!stopped) scanTimer.current = window.setTimeout(scan, 600);
    };
    void video
      .play()
      .then(scan)
      .catch(() => {
        setCameraNote('The camera could not start. Type the code the teacher shows instead.');
        stopCamera();
      });
    return () => {
      stopped = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOn]);

  return (
    <div>
      <PageHeader title="QR check-in" description="Scan the code your teacher shows, or type the short code. Your attendance is recorded on your own account only." />
      {error ? <Alert>{error}</Alert> : null}
      {message ? <Alert tone="green">{message}</Alert> : null}
      {cameraNote ? <Alert tone="amber">{cameraNote}</Alert> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <p className="text-sm font-semibold text-slate-900">Scan the code</p>
          <p className="mt-1 text-xs text-slate-500">The camera works only on a secure page or localhost. Codes expire quickly, so scan the current one.</p>
          {cameraOn ? (
            <div className="mt-3">
              <video ref={videoRef} className="w-full rounded-lg border border-slate-200" muted playsInline />
              <Button className="mt-2" variant="secondary" onClick={stopCamera}>Stop camera</Button>
            </div>
          ) : (
            <Button className="mt-3" onClick={() => void startCamera()}>Open camera</Button>
          )}
          <div className="mt-4 border-t border-slate-100 pt-4">
            <Field label="Or type the code">
              <Input value={token} onChange={(event) => setToken(event.target.value)} placeholder="Code from the teacher" />
            </Field>
            <Button className="mt-2" onClick={() => void checkIn(token)} loading={busy} disabled={token.trim().length < 8}>
              Check in
            </Button>
          </div>
        </Card>

        <Card>
          <CardHeader title="Recent attendance" subtitle="Your latest marked classes" />
          {history.loading ? <LoadingBlock /> : null}
          {history.error ? <Alert>{history.error}</Alert> : null}
          {(history.data?.history ?? []).length === 0 ? <EmptyState title="No attendance records yet" /> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {(history.data?.history ?? []).slice(0, 8).map((row, index) => (
                <li key={index} className="flex items-center justify-between gap-2 px-5 py-2">
                  <span>
                    <span className="block text-xs text-slate-500">{formatDate(row.session_date)} · {row.code}</span>
                    {row.topic || row.title}
                  </span>
                  <Badge tone={row.status === 'present' ? 'green' : row.status === 'absent' ? 'red' : 'amber'}>{row.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
