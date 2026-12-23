export type Mark = 'present' | 'absent' | 'late' | 'excused';

export const MARK_LETTER: Record<Mark, string> = { present: 'P', absent: 'A', late: 'L', excused: 'E' };

/** Colours for a mark. The letter always accompanies the colour. */
export const MARK_STYLE: Record<Mark, string> = {
  present: 'bg-green-soft text-green-ink',
  absent: 'bg-danger-fill text-white',
  late: 'bg-amber-solid text-[#4a2f00]',
  excused: 'bg-blue-soft text-blue-ink',
};

export const attended = (marks: Array<{ status: string }>): number =>
  marks.filter((mark) => mark.status === 'present' || mark.status === 'late').length;

/**
 * What the required percentage means in classes: how many can still be missed, or how
 * many must be attended in a row to get back to it.
 */
export function attendancePlan(present: number, total: number, required: number): string {
  if (!total) return 'No classes marked yet';
  const target = required / 100;
  if (present / total < target) {
    if (target >= 1) return `Every class must be attended to stay at ${required}%`;
    const need = Math.ceil((target * total - present) / (1 - target) - 1e-9);
    return need === 1 ? `Attend the next class to reach ${required}%` : `Attend the next ${need} classes to reach ${required}%`;
  }
  const spare = target > 0 ? Math.floor(present / target - total + 1e-9) : 0;
  if (spare === 0) return `Missing the next class takes you below ${required}%`;
  return `You can miss ${spare} more ${spare === 1 ? 'class' : 'classes'} and stay at ${required}%`;
}

/** Running attendance percentage after each class, across every course, in date order. */
export function attendanceTrend(marks: Array<{ date: string; status: string }>): Array<{ label: string; value: number }> {
  const sorted = [...marks].sort((a, b) => a.date.localeCompare(b.date));
  let present = 0;
  const points = sorted.map((mark, index) => {
    if (mark.status === 'present' || mark.status === 'late') present += 1;
    return {
      date: mark.date,
      label: new Date(`${mark.date}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      value: Math.round((present / (index + 1)) * 100),
    };
  });
  // One point per day: the value after the last class of that day.
  return points.filter((point, index) => point.date !== points[index + 1]?.date).map(({ label, value }) => ({ label, value }));
}
