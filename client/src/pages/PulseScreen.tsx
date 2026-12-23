import { Pause, Play } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PollBars, type Poll } from '../components/PollBars';
import { Alert, Button, LoadingBlock } from '../components/ui';
import { api } from '../lib/api';
import { useMyClasses } from '../lib/classes';
import { useShortcuts } from '../lib/shortcuts';
import { usePolling } from '../lib/usePolling';

interface Report {
  poll: Poll | null;
  counts: Record<string, number> | null;
  answered: number;
  enrolled: number;
}

const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

/** The clean window for the projector: no menu, no bell and no names. */
export default function PulseScreenPage() {
  const [params] = useSearchParams();
  const mayRun = useMyClasses().canMark({ course_id: Number(params.get('course_id')), section_id: Number(params.get('section_id')) });
  const query = `course_id=${params.get('course_id')}&section_id=${params.get('section_id')}`;
  const live = usePolling(() => api.get<Report>(`/polls/screen?${query}`), 1000, query);
  const [frozen, setFrozen] = useState<Report | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const lastSaid = useRef(0);
  const report = frozen ?? live.data;
  const poll = report?.poll ?? null;

  useEffect(() => {
    // A phone cannot open an address that only means "this computer".
    if (!LOCAL) QRCode.toDataURL(`${window.location.origin}/pulse`, { width: 480, margin: 1, color: { dark: '#0d1330' } }).then(setQr).catch(() => undefined);
  }, []);
  useEffect(() => setFrozen(null), [live.data?.poll?.id, live.data?.poll?.final]);
  // A screen reader hears the total at most every ten seconds, and once more at the end.
  useEffect(() => {
    if (!live.data?.poll) return;
    if (live.data.poll.status === 'open' && Date.now() - lastSaid.current < 10_000) return;
    lastSaid.current = Date.now();
    setSaid(`${live.data.answered} of ${live.data.enrolled} answered${live.data.poll.status === 'open' ? '' : ', closed'}`);
  }, [live.data]);

  async function reveal() {
    if (!poll || poll.final || !mayRun) return;
    await api.post(`/polls/${poll.id}/reveal`).catch(() => undefined);
    live.refresh();
  }
  useShortcuts([{ keys: 's', label: 'Show the answer', group: 'page', run: () => void reveal() }]);

  if (!report) return <div className="p-10">{live.error ? <Alert>{live.error}</Alert> : <LoadingBlock label="Opening the screen" />}</div>;
  return (
    <main className="flex min-h-screen flex-col p-6 sm:p-10">
      {poll ? (
        <>
          <div className="flex items-start justify-between gap-8">
            <div className="min-w-0 flex-1">
              <p className="text-2xl text-muted">{poll.course_title}</p>
              <h1 className="mt-2 text-4xl font-semibold leading-tight tracking-tight lg:text-5xl">{poll.prompt}</h1>
            </div>
            {qr && poll.status === 'open' ? (
              <figure className="m-0 shrink-0 text-center">
                <img src={qr} alt="QR code that opens the question" className="h-40 w-40 rounded-2xl bg-white p-2 shadow-lift" />
                <figcaption className="mt-2 text-lg font-medium">Scan to answer</figcaption>
              </figure>
            ) : null}
          </div>
          <div className="my-auto py-8">
            <PollBars poll={poll} counts={report.counts} large />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-3xl font-semibold tabular-nums">
              {report.answered} <span className="font-normal text-muted">of {report.enrolled} answered{poll.status === 'open' ? '' : '. Closed'}</span>
            </p>
            <p className="sr-only" role="status">{said}</p>
            {live.lostSince ? <p className="text-xl text-warning">Connection lost. Trying again.</p> : null}
            <span className="flex gap-2">
              {poll.status === 'open' ? (
                <Button variant="secondary" onClick={() => setFrozen(frozen ? null : live.data)}>
                  {frozen ? <Play size={17} aria-hidden /> : <Pause size={17} aria-hidden />}
                  {frozen ? 'Let the bars move' : 'Freeze the bars'}
                </Button>
              ) : null}
              {!poll.final && mayRun ? <Button onClick={() => void reveal()}>{poll.has_answer ? 'Show the answer' : 'Show the result'}</Button> : null}
            </span>
          </div>
        </>
      ) : (
        <p className="m-auto text-3xl text-muted">The next question appears here.</p>
      )}
    </main>
  );
}
