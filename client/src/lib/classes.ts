import { useAsync } from '../components/ui';
import { api } from './api';

/** One subject in one running section, and what the signed-in person may do there. */
export interface ClassInfo {
  course_id: number;
  section_id: number;
  code: string;
  title: string;
  section_name: string;
  section_label: string;
  teaches: boolean;
  can_mark: boolean;
  can_set_up: boolean;
  /** Finished, but open for corrections. */
  correcting: boolean;
}

export const classKey = (row: { course_id: number; section_id: number }) => `${row.course_id}-${row.section_id}`;

export function useMyClasses() {
  const { data, loading, error, reload } = useAsync(() => api.get<{ classes: ClassInfo[] }>('/my-classes'), []);
  const classes = data?.classes ?? [];
  const find = (row: { course_id: number; section_id: number }) => classes.find((item) => classKey(item) === classKey(row));
  return { classes, loading, error, reload, canMark: (row: { course_id: number; section_id: number }) => find(row)?.can_mark ?? false };
}

/** The date of a weekday (1 Monday to 6 Saturday) in the week of today. */
export function dateThisWeek(weekday: number, weeks = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + (weekday - (date.getDay() || 7)) + weeks * 7);
  return date.toLocaleDateString('en-CA');
}
