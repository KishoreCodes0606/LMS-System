import { CircleAlert, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Avatar } from '../../components/Avatar';
import { Segmented } from '../../components/motion';
import { BackLink, DeepPanel, SearchField } from '../../components/parts';
import { Alert, Button, EmptyState, Field, Input, LoadingBlock, Select, cn, useAsync } from '../../components/ui';
import { api } from '../../lib/api';
import { confirmAction } from '../../lib/confirm';
import { formatDate } from '../../lib/format';

interface Semester {
  id: number;
  number: number;
  academic_year: string;
}
interface MoveData {
  batch: { id: number; name: string; programme_code: string };
  running: Semester[];
  past: Array<{ id: number; moved_at: string; undone_at: string | null; from_number: number; to_number: number | null; moved_by_name: string }>;
  from: Semester | null;
  sections: Array<{ id: number; name: string }>;
  students: Array<{ id: number; full_name: string; institutional_id: string; section_id: number; attendance_percent: number | null; exam_percent: number | null }>;
  blockers: Array<{ code: string; title: string; section: string; reason: string }>;
  unmarked: number;
  targets: Semester[];
  junior: Array<{ id: number; label: string }>;
  plan: Array<{ code: string; title: string; kind: string }>;
  last: boolean;
}

type Choice = 'moved' | 'held_back';

export default function SemesterEndPage() {
  const batchId = Number(useParams().id);
  const navigate = useNavigate();
  const [fromId, setFromId] = useState<number | null>(null);
  const { data, loading, error, reload } = useAsync(() => api.get<MoveData>(`/batches/${batchId}/move${fromId ? `?from=${fromId}` : ''}`), [batchId, fromId]);
  const [target, setTarget] = useState('');
  const [names, setNames] = useState('');
  const [held, setHeld] = useState<Record<number, number | null>>({});
  const [placed, setPlaced] = useState<Record<number, string>>({});
  const [query, setQuery] = useState('');
  const [acceptUnmarked, setAcceptUnmarked] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data?.from) return;
    setTarget(data.last ? 'finish' : String(data.targets[0]?.id ?? ''));
    setNames(data.sections.map((row) => row.name).join(', '));
    setHeld({});
    setPlaced({});
  }, [data]);

  if (loading && !data) return <LoadingBlock label="Collecting the batch" />;
  if (error || !data) return <Alert>{error}</Alert>;

  const finishing = target === 'finish';
  const sections = [...new Set(names.split(',').map((name) => name.trim()).filter(Boolean))];
  const oldName = (id: number) => data.sections.find((row) => row.id === id)?.name ?? '';
  // Section A stays section A unless that section no longer exists.
  const sectionOf = (student: MoveData['students'][number]) => {
    const name = placed[student.id] ?? oldName(student.section_id);
    return sections.includes(name) ? name : sections[0];
  };
  const heldCount = Object.keys(held).length;
  const going = data.students.length - heldCount;
  const shown = data.students.filter((row) => `${row.full_name} ${row.institutional_id}`.toLowerCase().includes(query.toLowerCase()));
  const toNumber = (data.from?.number ?? 0) + 1;
  const undoable = data.past.find((row) => !row.undone_at);

  async function finish() {
    const nobody = held;
    const sure = await confirmAction({
      title: `Finish semester ${data!.from!.number} for ${data!.batch.programme_code} ${data!.batch.name}?`,
      body: `${going} ${going === 1 ? 'student' : 'students'} ${finishing ? 'finish the programme' : `move to semester ${toNumber}`}, ${heldCount} ${heldCount === 1 ? 'stays' : 'stay'} behind. Marks and attendance of this semester are locked. You can undo this until the new semester has its first records.`,
      action: 'Finish the semester',
    });
    if (!sure) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.post<{ moved: number }>(`/batches/${batchId}/move`, {
        from_semester_id: data!.from!.id,
        to_semester_id: finishing ? null : Number(target),
        sections: finishing ? [] : sections,
        students: data!.students.map((row) =>
          row.id in nobody ? { id: row.id, outcome: 'held_back', junior_section_id: nobody[row.id] } : finishing ? { id: row.id, outcome: 'finished' } : { id: row.id, outcome: 'moved', section: sectionOf(row) },
        ),
        accept_unmarked: acceptUnmarked,
      });
      if (finishing) {
        setMessage({ tone: 'green', text: 'The batch has finished. Its records stay readable.' });
        setFromId(null);
        reload();
      } else {
        navigate('/setup', { state: { moved: result.moved } });
      }
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  async function undo(id: number) {
    if (!(await confirmAction({ title: 'Undo this semester change?', body: 'Everybody goes back to the earlier sections, and the new sections are deleted with their teachers, timetable and electives.', action: 'Undo', danger: true }))) return;
    try {
      await api.post(`/semester-moves/${id}/undo`);
      setMessage({ tone: 'green', text: 'Undone. The earlier semester is running again.' });
      setFromId(null);
      reload();
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
    }
  }

  return (
    <div>
      <BackLink to="/setup">All sections</BackLink>
      <DeepPanel>
        <h1 className="text-3xl font-semibold tracking-tight">{data.from ? `Finish semester ${data.from.number}` : 'No running semester'}</h1>
        <p className="mt-1 text-on-deep">
          {data.batch.programme_code} {data.batch.name}
          {data.from ? `, ${data.from.academic_year}` : ''}
        </p>
        {data.running.length > 1 ? (
          <div className="mt-4 text-ink">
            <Segmented id="from-semester" label="Semester to finish" value={String(data.from?.id)} onChange={(value) => setFromId(Number(value))} options={data.running.map((row) => ({ id: String(row.id), label: `Semester ${row.number}` }))} />
          </div>
        ) : null}
      </DeepPanel>
      {message ? <div className="mt-4"><Alert tone={message.tone}>{message.text}</Alert></div> : null}

      {data.from ? (
        <div className="mt-6 space-y-6">
          {data.blockers.length ? (
            <section className="sheet p-5">
              <h2 className="flex items-center gap-2.5 font-semibold">
                <CircleAlert size={19} className="text-orange-ink" aria-hidden />
                Settle these first
              </h2>
              <p className="mt-1 text-sm text-muted">After the semester is locked, students could never see marks that are still hidden now.</p>
              <ul className="mt-3 divide-y divide-rule/70">
                {data.blockers.map((row, index) => (
                  <li key={index} className="py-2.5 text-sm">
                    <span className="font-medium">
                      {row.code} {row.title}, section {row.section}
                    </span>
                    <span className="block text-xs text-muted">{row.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="sheet p-5">
            <h2 className="font-semibold">What comes next</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Next semester">
                <Select value={target} onChange={(event) => setTarget(event.target.value)}>
                  {data.targets.map((row) => (
                    <option key={row.id} value={row.id}>
                      Semester {row.number}, {row.academic_year}
                    </option>
                  ))}
                  {!data.targets.length && !data.last ? <option value="">Add semester {toNumber} under Academic setup</option> : null}
                  <option value="finish">None, the batch has finished the programme</option>
                </Select>
              </Field>
              {finishing ? null : (
                <Field label="Sections of the new semester" hint="Separate them with commas">
                  <Input value={names} onChange={(event) => setNames(event.target.value)} />
                </Field>
              )}
            </div>
            {finishing ? null : (
              <p className="mt-3 text-sm text-muted">
                {data.plan.length ? `They start with ${data.plan.map((row) => row.code).join(', ')} from the programme plan. Teachers and timetable come next in class setup.` : `The programme plan has no subjects for semester ${toNumber} yet. You can add them now or afterwards in class setup.`}
              </p>
            )}
          </section>

          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Who moves on</h2>
                <p className="text-sm text-muted">
                  {going} {finishing ? 'finish' : 'move'}, {heldCount} held back. Everybody moves unless you decide otherwise. The figures are facts from this semester, not advice.
                </p>
              </div>
              <SearchField aria-label="Search students" placeholder="Name or college ID" value={query} onChange={(event) => setQuery(event.target.value)} className="w-full sm:w-72" />
            </div>
            {data.students.length ? (
              <ul className="sheet divide-y divide-rule/70">
                {shown.map((student) => {
                  const back = student.id in held;
                  return (
                    <li key={student.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3', back && 'bg-orange-soft/50')}>
                      <Avatar name={student.full_name} />
                      <span className="min-w-40 flex-1">
                        <span className="block font-medium leading-tight">{student.full_name}</span>
                        <span className="text-xs text-muted">
                          {student.institutional_id}, section {oldName(student.section_id)}
                        </span>
                      </span>
                      <span className="w-40 text-xs text-muted">
                        Attendance {student.attendance_percent === null ? 'not marked' : `${student.attendance_percent}%`}
                        <br />
                        Exams {student.exam_percent === null ? 'none' : `${student.exam_percent}%`}
                      </span>
                      {back ? (
                        <Select aria-label={`Where ${student.full_name} repeats`} value={held[student.id] ?? ''} onChange={(event) => setHeld((now) => ({ ...now, [student.id]: Number(event.target.value) || null }))} className="w-full sm:w-64">
                          <option value="">Decide the section later</option>
                          {data.junior.map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.label}
                            </option>
                          ))}
                        </Select>
                      ) : !finishing && sections.length > 1 ? (
                        <Select aria-label={`New section of ${student.full_name}`} value={sectionOf(student)} onChange={(event) => setPlaced((now) => ({ ...now, [student.id]: event.target.value }))} className="w-32!">
                          {sections.map((name) => (
                            <option key={name} value={name}>
                              Section {name}
                            </option>
                          ))}
                        </Select>
                      ) : null}
                      <Segmented<Choice>
                        id={`choice-${student.id}`}
                        label={`What happens with ${student.full_name}`}
                        value={back ? 'held_back' : 'moved'}
                        onChange={(next) =>
                          setHeld((now) => {
                            const copy = { ...now };
                            if (next === 'held_back') copy[student.id] = null;
                            else delete copy[student.id];
                            return copy;
                          })
                        }
                        options={[
                          { id: 'moved', label: finishing ? 'Finishes' : 'Moves' },
                          { id: 'held_back', label: 'Held back' },
                        ]}
                      />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="sheet">
                <EmptyState title="No students in these sections" />
              </div>
            )}
          </section>

          {data.unmarked ? (
            <label className="sheet flex cursor-pointer items-start gap-3 p-5 text-sm">
              <input type="checkbox" checked={acceptUnmarked} onChange={(event) => setAcceptUnmarked(event.target.checked)} className="mt-0.5 h-5 w-5" />
              <span>
                <span className="block font-medium">
                  {data.unmarked} submitted {data.unmarked === 1 ? 'piece of work has' : 'pieces of work have'} no marks
                </span>
                <span className="text-muted">Finish anyway. They stay unmarked.</span>
              </span>
            </label>
          ) : null}
          <div className="flex justify-end">
            <Button onClick={() => void finish()} loading={busy} disabled={data.blockers.length > 0 || !target || (!finishing && !sections.length) || (data.unmarked > 0 && !acceptUnmarked)}>
              Finish semester {data.from.number}
            </Button>
          </div>
        </div>
      ) : null}

      {data.past.length ? (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Earlier changes</h2>
          <ul className="sheet divide-y divide-rule/70">
            {data.past.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    Semester {row.from_number} {row.to_number ? `to ${row.to_number}` : 'finished the programme'}
                  </span>
                  <span className="text-xs text-muted">
                    {formatDate(row.moved_at)}, {row.moved_by_name}
                    {row.undone_at ? `, undone ${formatDate(row.undone_at)}` : ''}
                  </span>
                </span>
                {row.id === undoable?.id ? (
                  <Button size="sm" variant="ghost" onClick={() => void undo(row.id)}>
                    <RotateCcw size={15} aria-hidden />
                    Undo
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
