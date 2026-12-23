import { ArrowDown, ArrowUp, FileText, Link2, Plus, Send, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from '../components/parts';
import { Alert, Button, EmptyState, Input, Modal, Select, cn } from '../components/ui';
import { api } from '../lib/api';
import { confirmAction } from '../lib/confirm';
import type { MapConcept, MapData, MapUnit, MapVersion } from './CourseMap';

type Links = Array<[number, number]>;

/** Everything that builds on a concept, directly or through others. Linking back to one of these makes a circle. */
function buildsOn(links: Links, start: number): Set<number> {
  const found = new Set<number>();
  const open = [start];
  while (open.length) {
    const id = open.pop()!;
    for (const [first, then] of links) {
      if (first === id && !found.has(then)) {
        found.add(then);
        open.push(then);
      }
    }
  }
  return found;
}

export function MapEditor({ courseId, data, onClose, onChanged }: { courseId: number; data: MapData; onClose: () => void; onChanged: () => void }) {
  const start = data.draft ?? data.approved;
  const [units, setUnits] = useState<MapUnit[]>(start?.units.length ? start.units : [{ title: 'Unit 1', concepts: [] }]);
  const [links, setLinks] = useState<Links>(start?.links ?? []);
  const [revision, setRevision] = useState(data.draft?.revision ?? 0);
  const [dirty, setDirty] = useState(false);
  const [linking, setLinking] = useState<MapConcept | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const temporary = useRef(-1);
  const concepts = units.flatMap((unit) => unit.concepts);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function change(next: MapUnit[], nextLinks: Links = links) {
    setUnits(next);
    setLinks(nextLinks);
    setDirty(true);
    setMessage(null);
  }
  const editUnit = (index: number, unit: MapUnit) => change(units.map((row, at) => (at === index ? unit : row)));
  const editConcept = (id: number, patch: Partial<MapConcept>) => change(units.map((unit) => ({ ...unit, concepts: unit.concepts.map((row) => (row.id === id ? { ...row, ...patch } : row)) })));
  const without = (ids: number[]) => links.filter(([first, then]) => !ids.includes(first) && !ids.includes(then));

  function addConcept(index: number, name: string) {
    if (concepts.some((row) => row.name.toLowerCase() === name.toLowerCase())) return setMessage({ tone: 'red', text: `"${name}" is in the map already.` });
    editUnit(index, { ...units[index], concepts: [...units[index].concepts, { id: temporary.current--, name, resource_id: null }] });
  }

  /** One step up or down, also across the border of a unit. */
  function move(unitIndex: number, at: number, step: -1 | 1) {
    const next = units.map((unit) => ({ ...unit, concepts: [...unit.concepts] }));
    const [row] = next[unitIndex].concepts.splice(at, 1);
    const target = at + step;
    if (target < 0 && unitIndex > 0) next[unitIndex - 1].concepts.push(row);
    else if (target > units[unitIndex].concepts.length - 1 && unitIndex < units.length - 1) next[unitIndex + 1].concepts.unshift(row);
    else next[unitIndex].concepts.splice(Math.max(0, target), 0, row);
    change(next);
  }

  async function save(): Promise<number | null> {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await api.put<{ revision: number; draft: MapVersion }>(`/courses/${courseId}/map/draft`, { revision, units, links });
      setRevision(saved.revision);
      setUnits(saved.draft.units);
      setLinks(saved.draft.links);
      setDirty(false);
      setMessage({ tone: 'green', text: 'Draft saved. Students do not see it yet.' });
      onChanged();
      return saved.revision;
    } catch (err) {
      setMessage({ tone: 'red', text: `Not saved. ${(err as Error).message}` });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!(await confirmAction({ title: 'Publish this map?', body: 'Every section of this subject sees it. You can change it again at any time.', action: 'Publish' }))) return;
    const current = dirty || !revision ? await save() : revision;
    if (!current) return;
    setBusy(true);
    try {
      await api.post(`/courses/${courseId}/map/approve`, { revision: current });
      onClose();
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
      setBusy(false);
    }
  }

  async function discard() {
    if (!(await confirmAction({ title: 'Discard this draft?', body: data.approved ? 'The published map stays as it is.' : 'The outline is deleted.', action: 'Discard', danger: true }))) return;
    try {
      if (revision) await api.del(`/courses/${courseId}/map/draft`);
      onClose();
    } catch (err) {
      setMessage({ tone: 'red', text: (err as Error).message });
    }
  }

  async function leave() {
    if (dirty && !(await confirmAction({ title: 'Leave without saving?', body: 'Your latest changes to the map are lost.', action: 'Leave', danger: true }))) return;
    onClose();
  }

  return (
    <div>
      <div className="sticky top-[3.75rem] z-10 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sheet p-3 shadow-lift">
        <p className="px-2 text-sm text-muted" role="status">
          {concepts.length} {concepts.length === 1 ? 'concept' : 'concepts'}, {links.length} {links.length === 1 ? 'link' : 'links'}
          {dirty ? '. Not saved' : ''}
        </p>
        <span className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void leave()}>
            Close
          </Button>
          {revision || dirty ? (
            <Button variant="ghost" onClick={() => void discard()}>
              Discard draft
            </Button>
          ) : null}
          <Button variant="secondary" onClick={() => void save()} loading={busy} disabled={!dirty}>
            Save draft
          </Button>
          <Button onClick={() => void publish()} disabled={busy || !concepts.length}>
            <Send size={16} aria-hidden />
            Publish
          </Button>
        </span>
      </div>
      {message ? <div className="mb-4"><Alert tone={message.tone}>{message.text}</Alert></div> : null}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted">Write the units in teaching order. Under each concept, say what a student should know first.</p>
        {data.notes.length ? (
          <Button variant="secondary" onClick={() => setNotesOpen(true)}>
            <FileText size={16} aria-hidden />
            Start from note headings
          </Button>
        ) : null}
      </div>

      <ol className="space-y-5">
        {units.map((unit, unitIndex) => (
          <li key={unitIndex} className="sheet p-5">
            <div className="flex items-center gap-2">
              <Input aria-label={`Title of unit ${unitIndex + 1}`} value={unit.title} onChange={(event) => editUnit(unitIndex, { ...unit, title: event.target.value })} className="font-semibold" />
              <IconButton label={`Move ${unit.title} up`} icon={ArrowUp} disabled={unitIndex === 0} onClick={() => change(units.map((row, at) => (at === unitIndex - 1 ? unit : at === unitIndex ? units[unitIndex - 1] : row)))} />
              <IconButton label={`Move ${unit.title} down`} icon={ArrowDown} disabled={unitIndex === units.length - 1} onClick={() => change(units.map((row, at) => (at === unitIndex + 1 ? unit : at === unitIndex ? units[unitIndex + 1] : row)))} />
              <IconButton label={`Remove ${unit.title}`} icon={Trash2} danger disabled={units.length === 1} onClick={() => change(units.filter((_, at) => at !== unitIndex), without(unit.concepts.map((row) => row.id)))} />
            </div>
            <ol className="mt-3 divide-y divide-rule/60">
              {unit.concepts.map((concept, at) => {
                const first = links.filter(([, then]) => then === concept.id).map(([id]) => concepts.find((row) => row.id === id)!).filter(Boolean);
                return (
                  <li key={concept.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <Input aria-label="Concept" value={concept.name} onChange={(event) => editConcept(concept.id, { name: event.target.value })} className="min-w-0 flex-1" />
                      <Select aria-label={`Note for ${concept.name}`} value={concept.resource_id ?? ''} onChange={(event) => editConcept(concept.id, { resource_id: Number(event.target.value) || null })} className="w-full sm:w-52!">
                        <option value="">No note</option>
                        {data.notes.map((note) => (
                          <option key={note.id} value={note.id}>
                            {note.title}
                          </option>
                        ))}
                      </Select>
                      <span className="ml-auto flex">
                        <IconButton label={`Move ${concept.name} up`} icon={ArrowUp} disabled={unitIndex === 0 && at === 0} onClick={() => move(unitIndex, at, -1)} />
                        <IconButton label={`Move ${concept.name} down`} icon={ArrowDown} disabled={unitIndex === units.length - 1 && at === unit.concepts.length - 1} onClick={() => move(unitIndex, at, 1)} />
                        <IconButton label={`Remove ${concept.name}`} icon={Trash2} danger onClick={() => change(units.map((row, index) => (index === unitIndex ? { ...row, concepts: row.concepts.filter((item) => item.id !== concept.id) } : row)), without([concept.id]))} />
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-1">
                      {first.length ? <span className="text-xs text-muted">Builds on</span> : null}
                      {first.map((row) => (
                        <span key={row.id} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-blue-soft pl-2.5 text-xs font-medium text-blue-ink">
                          {row.name}
                          <button type="button" aria-label={`${concept.name} no longer builds on ${row.name}`} onClick={() => change(units, links.filter(([a, b]) => !(a === row.id && b === concept.id)))} className="grid h-8 w-7 place-items-center">
                            <X size={13} aria-hidden />
                          </button>
                        </span>
                      ))}
                      {concepts.length > 1 ? (
                        <button type="button" onClick={() => setLinking(concept)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-muted transition hover:bg-ink/5 hover:text-ink">
                          <Link2 size={14} aria-hidden />
                          {first.length ? 'Change' : 'Choose what comes before'}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
            <AddLine label={`Add a concept to ${unit.title}`} placeholder="Add a concept" onAdd={(name) => addConcept(unitIndex, name)} />
          </li>
        ))}
      </ol>
      <Button variant="secondary" className="mt-4" onClick={() => change([...units, { title: `Unit ${units.length + 1}`, concepts: [] }])}>
        <Plus size={16} aria-hidden />
        Add a unit
      </Button>

      {linking ? (
        <Prerequisites
          concept={linking}
          units={units}
          links={links}
          onClose={() => setLinking(null)}
          onSave={(ids) => {
            change(units, [...links.filter(([, then]) => then !== linking.id), ...ids.map((id): [number, number] => [id, linking.id])]);
            setLinking(null);
          }}
        />
      ) : null}
      {notesOpen ? (
        <FromNotes
          courseId={courseId}
          notes={data.notes}
          onClose={() => setNotesOpen(false)}
          onAdd={(found) => {
            const have = new Set(concepts.map((row) => row.name.toLowerCase()));
            const fresh = found
              .map((unit) => ({ title: unit.title, concepts: unit.concepts.filter((row) => !have.has(row.name.toLowerCase())).map((row) => ({ ...row, id: temporary.current-- })) }))
              .filter((unit) => unit.concepts.length);
            const kept = units.filter((unit) => unit.concepts.length);
            change([...kept, ...fresh].length ? [...kept, ...fresh] : units);
            setNotesOpen(false);
            setMessage({ tone: 'green', text: fresh.length ? 'Taken from your headings. Check the names, remove what is not a concept, and add what builds on what.' : 'Every heading is in the map already.' });
          }}
        />
      ) : null}
    </div>
  );
}

function AddLine({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (value: string) => void }) {
  const [value, setValue] = useState('');
  const add = () => {
    const name = value.trim();
    if (name.length < 2) return;
    onAdd(name);
    setValue('');
  };
  return (
    <div className="mt-3 flex gap-2">
      <Input
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={90}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          add();
        }}
      />
      <Button variant="secondary" onClick={add} disabled={value.trim().length < 2}>
        Add
      </Button>
    </div>
  );
}

function Prerequisites({ concept, units, links, onClose, onSave }: { concept: MapConcept; units: MapUnit[]; links: Links; onClose: () => void; onSave: (ids: number[]) => void }) {
  const [chosen, setChosen] = useState(links.filter(([, then]) => then === concept.id).map(([first]) => first));
  const later = buildsOn(links, concept.id);
  return (
    <Modal open onClose={onClose} title={`What comes before ${concept.name}?`}>
      <div className="space-y-4">
        <p className="text-sm text-muted">Choose only what a student really needs first. One or two are usually enough.</p>
        <div className="max-h-80 space-y-4 overflow-y-auto p-1">
          {units.map((unit, index) => {
            const rows = unit.concepts.filter((row) => row.id !== concept.id);
            return rows.length ? (
              <fieldset key={index}>
                <legend className="mb-1 text-xs text-muted">{unit.title}</legend>
                {rows.map((row) => {
                  const circle = later.has(row.id);
                  return (
                    <label key={row.id} className={cn('flex min-h-10 items-center gap-3 rounded-lg px-2 text-sm', circle ? 'text-muted' : 'cursor-pointer hover:bg-ink/4')}>
                      <input type="checkbox" className="h-4 w-4" disabled={circle} checked={chosen.includes(row.id)} onChange={(event) => setChosen((now) => (event.target.checked ? [...now, row.id] : now.filter((id) => id !== row.id)))} />
                      <span className="flex-1">{row.name}</span>
                      {circle ? <span className="text-xs">builds on this one</span> : null}
                    </label>
                  );
                })}
              </fieldset>
            ) : null;
          })}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onSave(chosen)}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}

interface FoundUnit {
  title: string;
  concepts: Array<{ name: string; resource_id: number | null }>;
}

function FromNotes({ courseId, notes, onClose, onAdd }: { courseId: number; notes: MapData['notes']; onClose: () => void; onAdd: (units: FoundUnit[]) => void }) {
  const [chosen, setChosen] = useState(notes.map((note) => note.id));
  const [found, setFound] = useState<FoundUnit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function read() {
    setBusy(true);
    setError(null);
    try {
      setFound((await api.post<{ units: FoundUnit[] }>(`/courses/${courseId}/map/from-notes`, { resource_ids: chosen })).units);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="Start from note headings">
      <div className="space-y-4">
        {error ? <Alert>{error}</Alert> : null}
        {found ? (
          <>
            {found.length ? <p className="text-sm text-muted">Taken from your headings. Nothing is saved yet, and no order of learning is assumed.</p> : <EmptyState title="No headings found" description="Headings are lines such as “Unit 3: Transformers” or “2. Attention”. You can type the concepts yourself." />}
            <ul className="max-h-80 space-y-4 overflow-y-auto">
              {found.map((unit, index) => (
                <li key={index}>
                  <p className="text-sm font-medium">{unit.title}</p>
                  <p className="text-sm text-muted">{unit.concepts.map((row) => row.name).join(', ')}</p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <fieldset>
            <legend className="mb-2 text-sm text-muted">Which notes should be read? Faculty-only files are left out.</legend>
            {notes.map((note) => (
              <label key={note.id} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-ink/4">
                <input type="checkbox" className="h-4 w-4" checked={chosen.includes(note.id)} onChange={(event) => setChosen((now) => (event.target.checked ? [...now, note.id] : now.filter((id) => id !== note.id)))} />
                {note.title}
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={found ? () => setFound(null) : onClose}>
            {found ? 'Choose other notes' : 'Cancel'}
          </Button>
          {found ? (
            <Button onClick={() => onAdd(found)} disabled={!found.length}>
              Add to the draft
            </Button>
          ) : (
            <Button onClick={() => void read()} loading={busy} disabled={!chosen.length}>
              Read the headings
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
