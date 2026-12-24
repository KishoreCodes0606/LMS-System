import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, Select, useAsync } from '../components/ui';
import { api } from './api';
import { useAuth } from './auth';

/** Which part of the college a list shows. 0 means every one. */
interface Choice {
  branch: number;
  batch: number;
  section: number;
}

interface Catalog {
  programmes: Array<{ id: number; code: string; name: string; department_id: number }>;
  batches: Array<{ id: number; name: string; programme_id: number }>;
  sections: Array<{ id: number; name: string; programme_id: number; batch_id: number; semester_number: number; closed_at: string | null }>;
}

const KEY = 'smartlearn.scope';
const listeners = new Set<() => void>();
const read = () => sessionStorage.getItem(KEY);
/** The choice belongs to the tab, so every page follows it. */
function save(choice: Choice): void {
  sessionStorage.setItem(KEY, JSON.stringify(choice));
  listeners.forEach((listener) => listener());
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const SMALL = 6;
export const yearOf = (semester: number) => Math.ceil(semester / 2);

/**
 * Branch, year and section for the people who see a whole branch or college. Teachers and students see only
 * their own classes, so for them everything matches and there is no bar.
 */
export function useScope() {
  const { user } = useAuth();
  const wide = user?.role === 'admin' || user?.role === 'hod';
  const stored = useSyncExternalStore(subscribe, read);
  const { data, loading } = useAsync(() => (wide ? api.get<Catalog>('/catalog') : Promise.resolve(null)), [wide]);

  const branches = (data?.programmes ?? []).filter((row) => user?.role === 'admin' || row.department_id === user?.department_id);
  const running = (data?.sections ?? []).filter((row) => !row.closed_at && branches.some((branch) => branch.id === row.programme_id));
  /** The years of a branch that run now, first year first. */
  const yearsOf = (branch: number) =>
    [...new Map(running.filter((row) => row.programme_id === branch).map((row) => [row.batch_id, row])).values()].sort((a, b) => a.semester_number - b.semester_number);

  let choice: Choice = { branch: 0, batch: 0, section: 0 };
  if (data) {
    const kept = stored ? (JSON.parse(stored) as Choice) : null;
    if (kept && (!kept.branch || branches.some((row) => row.id === kept.branch))) choice = kept;
    // A whole college in one list helps nobody, so a large one starts with the first year of the first branch.
    else if (running.length > SMALL) {
      const branch = branches.find((row) => yearsOf(row.id).length)?.id ?? 0;
      choice = { branch, batch: yearsOf(branch)[0]?.batch_id ?? 0, section: 0 };
    }
  }

  const years = yearsOf(choice.branch);
  const semester = years.find((row) => row.batch_id === choice.batch)?.semester_number ?? null;
  const sections = running.filter((row) => row.batch_id === choice.batch).sort((a, b) => a.name.localeCompare(b.name));
  const chosen = sections.find((row) => row.id === choice.section);
  const known = new Map((data?.sections ?? []).map((row) => [row.id, row]));
  const branch = branches.find((row) => row.id === choice.branch);

  /** Rows of a class, also of a finished semester: then the section of the same name counts. */
  const has = (sectionId: number): boolean => {
    if (!wide || !choice.branch) return true;
    const row = known.get(sectionId);
    return Boolean(row && row.programme_id === choice.branch && (!choice.batch || row.batch_id === choice.batch) && (!chosen || row.name === chosen.name));
  };
  const hasSubject = (row: { department_id: number; semester_number: number }): boolean =>
    !wide || !branch || (row.department_id === branch.department_id && (semester === null || row.semester_number === semester));

  const pickBranch = (id: number) => {
    // Going from CSE to ECE keeps the year.
    const same = yearsOf(id).find((row) => row.semester_number === semester);
    save({ branch: id, batch: same?.batch_id ?? 0, section: 0 });
  };

  const bar: ReactNode =
    wide && data && running.length > 1 ? (
      <div role="group" aria-label="Which part of the college" className="mt-5 flex flex-wrap gap-2">
        {branches.length > 1 ? (
          <Select aria-label="Branch" value={choice.branch} onChange={(event) => pickBranch(Number(event.target.value))} className="w-full sm:w-64!">
            <option value={0}>Every branch</option>
            {branches.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
        ) : (
          <Select aria-label="Branch" value={choice.branch} onChange={(event) => pickBranch(Number(event.target.value))} className="w-full sm:w-64!">
            <option value={0}>All my classes</option>
            {branches.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
        )}
        {choice.branch ? (
          <Select aria-label="Year" value={choice.batch} onChange={(event) => save({ ...choice, batch: Number(event.target.value), section: 0 })} className="min-w-0 flex-1 sm:w-48! sm:flex-none">
            <option value={0}>Every year</option>
            {years.map((row) => (
              <option key={row.batch_id} value={row.batch_id}>
                Year {yearOf(row.semester_number)}, semester {row.semester_number}
              </option>
            ))}
          </Select>
        ) : null}
        {choice.batch ? (
          <Select aria-label="Section" value={chosen ? choice.section : 0} onChange={(event) => save({ ...choice, section: Number(event.target.value) })} className="min-w-0 flex-1 sm:w-40! sm:flex-none">
            <option value={0}>Every section</option>
            {sections.map((row) => (
              <option key={row.id} value={row.id}>
                Section {row.name}
              </option>
            ))}
          </Select>
        ) : null}
      </div>
    ) : null;

  return {
    bar,
    has,
    hasSubject,
    /** The lists wait for this, so that the whole college is not drawn first. */
    ready: !wide || Boolean(data) || !loading,
    sectionId: chosen?.id ?? 0,
    /** For lists of people that the server filters. */
    people: branch ? `&department_id=${branch.department_id}${choice.batch ? `&batch_id=${choice.batch}` : ''}${chosen ? `&section_id=${chosen.id}` : ''}` : '',
    key: `${choice.branch}-${choice.batch}-${choice.section}`,
  };
}

/** The first part of a long list, and a button for the rest. */
export function useMore<T>(rows: T[], key: string, step = 60) {
  const [shown, setShown] = useState({ key, count: step });
  const count = shown.key === key ? shown.count : step;
  return {
    rows: rows.slice(0, count),
    button:
      rows.length > count ? (
        <p className="mt-6 flex flex-wrap items-center justify-center gap-4 text-sm text-muted">
          {count} of {rows.length}
          <Button variant="secondary" onClick={() => setShown({ key, count: count + step })}>
            Show {Math.min(step, rows.length - count)} more
          </Button>
        </p>
      ) : null,
  };
}
