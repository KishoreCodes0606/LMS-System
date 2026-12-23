import { Camera, Check, Maximize2, QrCode, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { confirmAction } from '../lib/confirm';
import { Avatar } from '../components/Avatar';
import { Meter } from '../components/charts';
import { CountUp, Reveal, RevealItem, SPRING } from '../components/motion';
import { BackLink, DeepPanel } from '../components/parts';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Modal, Select, cn, useAsync } from '../components/ui';
import { api } from '../lib/api';
import { MARK_LETTER, MARK_STYLE, type Mark } from '../lib/attendance';
import { useAuth } from '../lib/auth';
import { formatDate } from '../lib/format';

const CODE_LENGTH = 6;

export default function QrAttendancePage() {
  const { user } = useAuth();
  if (user?.role === 'student') return <StudentCheckIn />;
  return <StaffQr canRun={user?.role !== 'hod'} />;
}

// ---- Staff -----------------------------------------------------------------

interface SessionRow {
  id: number;
  session_date: string;
  start_time: string | null;
  topic: string | null;
  section_name: string;
  checked_in: number;
  status: string;
  closes_at: string;
}

interface MonitorData {
  session: { id: number; status: string; closes_at: string; duration_minutes: number };
  class_session: { session_date: string; start_time: string | null; course_id: number; section_id: number };
  checked_in: Array<{ student_id: number; full_name: string; institutional_id: string; status: string; verification_method: string; marked_at: string }>;
  pending: Array<{ student_id: number; full_name: string; institutional_id: string }>;
  token_active: boolean;
}

interface ClassRow {
  id: number;
  session_date: string;
  start_time: string | null;
  section_name: string;
  topic: string | null;
  status: string;
}

function StaffQr({ canRun }: { canRun: boolean }) {
  const courses = useAsync(() => api.get<{ courses: Array<{ id: number; code: string; title: string }> }>('/courses'), []);
  const [chosen, setChosen] = useState<number | null>(null);
  const courseId = chosen ?? courses.data?.courses[0]?.id ?? null;
  const [startOpen, setStartOpen] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const sessions = useAsync(
    () => (courseId ? api.get<{ sessions: SessionRow[] }>(`/attendance-sessions?course_id=${courseId}`) : Promise.resolve(null)),
    [courseId],
  );
  const classes = useAsync(() => (courseId && canRun ? api.get<{ sessions: ClassRow[] }>(`/sessions?course_id=${courseId}`) : Promise.resolve(null)), [courseId, canRun]);

  if (activeId) {
    return (
      <LiveCheckIn
        sessionId={activeId}
        onClose={() => {
          setActiveId(null);
          sessions.reload();
        }}
      />
    );
  }

  const rows = sessions.data?.sessions ?? [];
  const isOpen = (row: SessionRow) => row.status === 'open' && Date.parse(row.closes_at) > Date.now();
  // Only a class that has begun its day, and is not marked or run already, can start a check-in.
  const today = new Date().toLocaleDateString('en-CA');
  const available = (classes.data?.sessions ?? []).filter((row) => row.status === 'scheduled' && row.session_date <= today && !rows.some((run) => run.session_date === row.session_date && run.section_name === row.section_name && run.start_time === row.start_time))
    .sort((a, b) => b.session_date.localeCompare(a.session_date));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">QR check-in</h1>
          <p className="mt-0.5 text-muted">{canRun ? 'Show the code in class. Students scan it or type six characters.' : 'Check-ins run in your department. You can look but not start one.'}</p>
        </div>
        <Select value={courseId ?? ''} onChange={(event) => setChosen(Number(event.target.value))} aria-label="Course" className="sm:w-64">
          {(courses.data?.courses ?? []).map((course) => (
            <option key={course.id} value={course.id}>
              {course.title}
            </option>
          ))}
        </Select>
      </div>

      {canRun ? (
        <DeepPanel className="aurora mt-5 flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <span className="glass grid h-16 w-16 shrink-0 place-items-center">
              <QrCode size={32} strokeWidth={1.5} aria-hidden />
            </span>
            <div>
              <p className="text-2xl font-semibold tracking-tight">{available.length ? 'Ready when your class is' : 'No class is waiting'}</p>
              <p className="text-sm text-[#c9d2f4]">{available.length ? 'Codes change every minute, so an old photo of one stops working.' : 'Add a class in the attendance register first.'}</p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => setStartOpen(true)} disabled={!available.length}>
            Start a check-in
          </Button>
        </DeepPanel>
      ) : null}

      {sessions.loading && !sessions.data ? <LoadingBlock /> : null}
      {sessions.error ? <Alert>{sessions.error}</Alert> : null}
      <h2 className="mb-3 mt-7 text-lg font-semibold">Earlier check-ins</h2>
      {sessions.data && rows.length === 0 ? <p className="text-muted">None for this course yet.</p> : null}
      <Reveal className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((row) => (
          <RevealItem key={row.id}>
            <button type="button" onClick={() => setActiveId(row.id)} className="sheet lift flex w-full items-center gap-4 p-5 text-left">
              <span className="text-3xl font-semibold tabular-nums tracking-tight">{row.checked_in}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{row.topic || 'Class'}</span>
                <span className="text-xs text-muted">
                  {formatDate(row.session_date)}, section {row.section_name}
                </span>
              </span>
              {isOpen(row) ? <span className="text-xs font-semibold text-green-ink">Open now</span> : null}
            </button>
          </RevealItem>
        ))}
      </Reveal>

      {startOpen ? (
        <StartSessionModal
          classSessions={available}
          onClose={() => setStartOpen(false)}
          onStarted={(id) => {
            setStartOpen(false);
            setActiveId(id);
          }}
        />
      ) : null}
    </div>
  );
}

function StartSessionModal({
  classSessions,
  onClose,
  onStarted,
}: {
  classSessions: ClassRow[];
  onClose: () => void;
  onStarted: (id: number) => void;
}) {
  const [classSessionId, setClassSessionId] = useState(String(classSessions[0]?.id ?? ''));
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
    <Modal open onClose={onClose} title="Start a check-in">
      <div className="space-y-3">
        {error ? <Alert>{error}</Alert> : null}
        <Field label="Class">
          <Select value={classSessionId} onChange={(event) => setClassSessionId(event.target.value)}>
            {classSessions.map((row) => (
              <option key={row.id} value={row.id}>
                {formatDate(row.session_date)} {row.start_time ?? ''}, section {row.section_name}
                {row.topic ? `, ${row.topic}` : ''}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Open for (minutes)">
          <Input type="number" min={1} max={120} value={duration} onChange={(event) => setDuration(Number(event.target.value))} />
        </Field>
        <p className="text-xs text-slate-500">
          When you finish, everyone who has not checked in is marked absent. You can correct that in the register.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void start()} loading={busy} disabled={!classSessionId}>Show the code</Button>
        </div>
      </div>
    </Modal>
  );
}

/** The screen to project: the code on one side, students arriving on the other. */
function LiveCheckIn({ sessionId, onClose }: { sessionId: number; onClose: () => void }) {
  const monitor = useAsync(() => api.get<MonitorData>(`/attendance-sessions/${sessionId}`), [sessionId]);
  const { user } = useAuth();
  const canRun = user?.role !== 'hod';
  const stage = useRef<HTMLDivElement>(null);
  const [token, setToken] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const refreshing = useRef(false);

  const running = canRun && monitor.data?.session.status === 'open';

  async function refreshToken() {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const result = await api.post<{ token: string; code: string; expires_at: string }>(`/attendance-sessions/${sessionId}/token`, {});
      setToken(result.token);
      setCode(result.code);
      setExpiresAt(result.expires_at);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      refreshing.current = false;
    }
  }

  useEffect(() => {
    if (!running) return;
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
  }, [sessionId, running]);

  useEffect(() => {
    if (!token) return;
    QRCode.toDataURL(token, { width: 640, margin: 1, color: { dark: '#0d1330' } }).then(setQrImage).catch(() => setQrImage(null));
  }, [token]);

  async function close() {
    if (!(await confirmAction({ title: 'Finish this check-in?', body: 'Everyone who has not checked in is marked absent. You can correct that in the register.', action: 'Finish check-in' }))) return;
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
  const data = monitor.data;
  if (!data) return monitor.error ? <Alert>{monitor.error}</Alert> : <LoadingBlock label="Opening the check-in" />;
  const inClass = data.checked_in.filter((row) => row.status !== 'absent');
  const absent = data.checked_in.filter((row) => row.status === 'absent');
  const total = data.checked_in.length + data.pending.length;

  return (
    <div>
      <button type="button" onClick={onClose} className="mb-3 inline-flex min-h-9 items-center text-sm text-muted hover:text-ink">
        Back to check-ins
      </button>
      {error ? <Alert>{error}</Alert> : null}
      <div ref={stage} className={cn('deep grid gap-8 rounded-3xl p-6 shadow-float sm:p-9', running && 'lg:grid-cols-[auto_1fr]')}>
        {running ? (
          <div className="mx-auto w-full max-w-sm">
            <div className="grid aspect-square place-items-center rounded-3xl bg-white p-4">
              {qrImage ? (
                <AnimatePresence mode="popLayout">
                  <motion.img key={qrImage} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} src={qrImage} alt="Check-in QR code" className="h-full w-full" />
                </AnimatePresence>
              ) : (
                <LoadingBlock label="Making the code" />
              )}
            </div>
            <p className="mt-5 text-center text-sm text-[#c9d2f4]">Or type this code</p>
            <p className="text-center text-5xl font-semibold tabular-nums tracking-[0.18em]" aria-label={code?.split('').join(' ')}>
              {code ?? '······'}
            </p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden>
              <div className="h-full rounded-full bg-[#ffcf5c] transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, (secondsLeft / 90) * 100)}%` }} />
            </div>
            <div className="mt-5 flex justify-center gap-2">
              <button type="button" onClick={() => void refreshToken()} className="glass flex min-h-11 items-center gap-2 px-4 text-sm hover:bg-white/20">
                <RefreshCw size={16} aria-hidden />
                New code
              </button>
              <button type="button" onClick={() => void stage.current?.requestFullscreen?.()} className="glass flex min-h-11 items-center gap-2 px-4 text-sm hover:bg-white/20">
                <Maximize2 size={16} aria-hidden />
                Full screen
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-col">
          <p className="text-sm text-[#c9d2f4]">
            {formatDate(data.class_session.session_date)}
            {data.class_session.start_time ? `, ${data.class_session.start_time}` : ''}
          </p>
          <p className="mt-1 text-6xl font-semibold tabular-nums leading-none tracking-tight">
            <CountUp value={inClass.length} />
            <span className="text-3xl font-normal text-[#b4c0ec]"> of {total} here</span>
          </p>
          <Meter percent={total ? (inClass.length / total) * 100 : 0} tone="green" className="mt-5 bg-white/15" />

          <ul className="mt-6 grid gap-2 sm:grid-cols-2" aria-live="polite">
            <AnimatePresence initial={false}>
              {[...inClass].reverse().map((row) => (
                <motion.li key={row.student_id} layout initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING} className="glass flex items-center gap-3 p-2.5">
                  <Avatar name={row.full_name} className="h-9 w-9" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.full_name}</span>
                  <Check size={18} strokeWidth={2.5} className="text-[#6fe0b2]" aria-label={row.verification_method === 'qr' ? 'Checked in' : 'Marked by teacher'} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {data.pending.length || absent.length ? (
            <p className="mt-6 text-sm text-[#c9d2f4]">
              {data.pending.length ? 'Not here yet: ' : 'Absent: '}
              {[...data.pending, ...absent].map((row) => row.full_name).join(', ')}
            </p>
          ) : null}
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-8">
            {running ? (
              <Button variant="secondary" onClick={() => void close()} loading={busy}>
                Finish check-in
              </Button>
            ) : (
              <p className="text-sm text-[#c9d2f4]">{data.session.status === 'open' ? 'This check-in is open.' : 'This check-in is finished.'}</p>
            )}
          </div>
        </div>
      </div>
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
      setMessage(formatDate(result.session_date));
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
      setCameraNote('This browser cannot scan QR codes. Type the six characters instead.');
      startingRef.current = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraOn(true);
    } catch {
      setCameraNote('Camera permission was refused or no camera is available. Type the six characters instead.');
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
        setCameraNote('The camera could not start. Type the six characters instead.');
        stopCamera();
      });
    return () => {
      stopped = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOn]);

  const typed = token.replace(/[\s-]/g, '').toUpperCase().slice(0, CODE_LENGTH);

  return (
    <div className="mx-auto max-w-5xl">
      <BackLink to="/">Today</BackLink>
      <div className="grid items-start gap-5 lg:grid-cols-[1.15fr_1fr]">
        <DeepPanel className="aurora">
          <AnimatePresence mode="wait" initial={false}>
            {message ? (
              <motion.div key="done" role="status" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING} className="py-10 text-center">
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 0.1 }} className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-[#35c98f] text-[#04331f]">
                  <Check size={48} strokeWidth={2.5} aria-hidden />
                </motion.span>
                <p className="mt-6 text-3xl font-semibold tracking-tight">You are present</p>
                <p className="mt-1 text-[#c9d2f4]">Recorded for {message}.</p>
              </motion.div>
            ) : (
              <motion.div key="form" exit={{ opacity: 0 }}>
                <h1 className="text-3xl font-semibold tracking-tight">Check in to class</h1>
                <p className="mt-1.5 text-[#c9d2f4]">Scan the code on the board, or type the six characters under it.</p>
                {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}

                <form
                  className="mt-7"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void checkIn(typed);
                  }}
                >
                  <label className="relative block">
                    <span className="sr-only">Six-character code</span>
                    <input
                      value={typed}
                      onChange={(event) => setToken(event.target.value)}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      className="peer absolute inset-0 h-full w-full cursor-text opacity-0"
                    />
                    {/* The boxes show what the field above holds. */}
                    <span className="grid grid-cols-6 gap-2 peer-focus:[&>*:nth-child(1)]:border-white/60" aria-hidden>
                      {Array.from({ length: CODE_LENGTH }, (_, index) => (
                        <span key={index} className={cn('glass grid aspect-[4/5] place-items-center text-3xl font-semibold transition', index === typed.length && 'border-white! bg-white/20', typed[index] && 'bg-white/20')}>
                          {typed[index] ?? ''}
                        </span>
                      ))}
                    </span>
                  </label>
                  <button
                    type="submit"
                    disabled={busy || typed.length < CODE_LENGTH}
                    className="mt-5 min-h-12 w-full rounded-xl bg-white font-semibold text-[#1b2a78] transition active:scale-[0.98] disabled:bg-white/15 disabled:text-[#c9d2f4]"
                  >
                    {busy ? 'Checking in' : 'Check in'}
                  </button>
                </form>

                <div className="mt-6 border-t border-white/15 pt-6">
                  {cameraOn ? (
                    <>
                      <div className="relative overflow-hidden rounded-2xl">
                        <video ref={videoRef} className="aspect-square w-full bg-black object-cover" muted playsInline />
                        <span className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80" aria-hidden />
                      </div>
                      <button type="button" onClick={stopCamera} className="glass mt-3 min-h-11 w-full hover:bg-white/20">
                        Stop camera
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => void startCamera()} className="glass flex min-h-12 w-full items-center justify-center gap-2.5 font-medium hover:bg-white/20">
                      <Camera size={19} aria-hidden />
                      Scan with the camera
                    </button>
                  )}
                  {cameraNote ? <p className="mt-3 text-sm text-[#ffcf5c]">{cameraNote}</p> : null}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </DeepPanel>

        <section className="sheet p-5" aria-label="Your latest classes">
          <h2 className="mb-2 font-semibold">Your latest classes</h2>
          {history.loading && !history.data ? <LoadingBlock /> : null}
          {history.error ? <Alert>{history.error}</Alert> : null}
          {history.data?.history.length === 0 ? <EmptyState title="No classes marked yet" /> : null}
          <ul>
            {(history.data?.history ?? []).slice(0, 7).map((row, index) => (
              <li key={index} className="flex items-center gap-4 border-b border-rule/70 py-3 last:border-0">
                <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-sm font-semibold', MARK_STYLE[row.status as Mark])} title={row.status}>
                  {MARK_LETTER[row.status as Mark]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{row.title}</span>
                  <span className="block truncate text-xs text-muted">{row.topic || row.code}</span>
                </span>
                <span className="text-xs text-muted">{formatDate(row.session_date)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
