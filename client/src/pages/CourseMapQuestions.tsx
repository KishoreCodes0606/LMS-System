import { Check } from 'lucide-react';
import { useState } from 'react';
import { Segmented } from '../components/motion';
import { Alert, Button, EmptyState, LoadingBlock, Select, useAsync } from '../components/ui';
import { api } from '../lib/api';
import type { MapUnit } from './CourseMap';

interface Row {
  id: number;
  prompt: string;
  concept_ids: number[];
  suggested: number | null;
}

/** Say which practice question checks which concept. A suggestion counts only once it is accepted. */
export function QuestionTags({ courseId, units, onClose }: { courseId: number; units: MapUnit[]; onClose: () => void }) {
  const { data, loading, error, reload } = useAsync(() => api.get<{ questions: Row[] }>(`/courses/${courseId}/map/questions`), [courseId]);
  const [view, setView] = useState<'open' | 'all'>('open');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const concepts = units.flatMap((unit) => unit.concepts);
  const nameOf = (id: number | null) => concepts.find((concept) => concept.id === id)?.name;
  const rows = data?.questions ?? [];
  const linked = (row: Row) => row.concept_ids.filter((id) => nameOf(id));
  const open = rows.filter((row) => !linked(row).length);
  const suggested = open.filter((row) => nameOf(row.suggested));

  async function tag(pairs: Array<[number, number[]]>) {
    setBusy(true);
    setProblem(null);
    try {
      for (const [id, ids] of pairs) await api.put(`/practice-questions/${id}/concepts`, { concept_ids: ids });
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
      reload();
    }
  }

  if (loading && !data) return <LoadingBlock label="Collecting the questions" />;
  if (error) return <Alert>{error}</Alert>;
  const shown = view === 'open' ? open : rows;
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented id="tag-view" label="Show" value={view} onChange={setView} options={[{ id: 'open', label: 'Not linked', count: open.length }, { id: 'all', label: 'All questions', count: rows.length }]} />
        <span className="flex flex-wrap gap-2">
          {suggested.length > 1 ? (
            <Button variant="secondary" loading={busy} onClick={() => void tag(suggested.map((row) => [row.id, [row.suggested!]]))}>
              Accept {suggested.length} suggestions
            </Button>
          ) : null}
          <Button onClick={onClose}>Done</Button>
        </span>
      </div>
      {problem ? <div className="mb-4"><Alert>{problem}</Alert></div> : null}
      {!shown.length ? (
        <div className="sheet">
          <EmptyState title={rows.length ? 'Every question is linked' : 'No practice questions yet'} description={rows.length ? 'Students can practise each concept on its own.' : 'Approve question drafts, or finish a quiz. Those questions come here.'} />
        </div>
      ) : null}
      <ul className="space-y-3">
        {shown.map((row) => (
          <li key={row.id} className="sheet flex flex-wrap items-center gap-3 p-4">
            <p className="min-w-60 flex-1 text-sm font-medium leading-snug">{row.prompt}</p>
            {!linked(row).length && nameOf(row.suggested) ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void tag([[row.id, [row.suggested!]]])}>
                <Check size={15} aria-hidden />
                {nameOf(row.suggested)}?
              </Button>
            ) : null}
            <Select aria-label={`Concept of: ${row.prompt}`} value={linked(row)[0] ?? ''} disabled={busy} onChange={(event) => void tag([[row.id, event.target.value ? [Number(event.target.value)] : []]])} className="w-full sm:w-64!">
              <option value="">Not linked</option>
              {units.map((unit, index) => (
                <optgroup key={index} label={unit.title}>
                  {unit.concepts.map((concept) => (
                    <option key={concept.id} value={concept.id}>
                      {concept.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </li>
        ))}
      </ul>
    </div>
  );
}
