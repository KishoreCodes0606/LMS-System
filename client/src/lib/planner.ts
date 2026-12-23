/** Plain arithmetic. Nothing here guesses: every number comes from a record or a slider. */

export function percentOf(part: number, whole: number): number | null {
  return whole > 0 ? (part / whole) * 100 : null;
}

/** One decimal, without hiding that a value is still under the line. */
export function show(percent: number | null, required?: number): string {
  if (percent === null) return 'None yet';
  let value = Math.round(percent * 10) / 10;
  if (required !== undefined && percent < required && value >= required) value = Math.floor(percent * 10) / 10;
  return `${value}%`;
}

export interface AttendancePlan {
  percent: number | null;
  reached: boolean;
  /** Fewest of the coming classes that reach the requirement, or null when none do. */
  need: number | null;
  best: number | null;
}

export function planAttendance(attended: number, marked: number, coming: number, going: number, required: number): AttendancePlan {
  const total = marked + coming;
  const percent = percentOf(attended + going, total);
  const least = Math.max(0, Math.ceil((required / 100) * total - attended - 1e-9));
  return {
    percent,
    reached: percent !== null && attended + going >= (required / 100) * total - 1e-9,
    need: least <= coming ? least : null,
    best: percentOf(attended + coming, total),
  };
}

export interface MarksPlan {
  percent: number | null;
  /** Marks needed across the coming exams, in half marks. Zero or less: already there. */
  need: number | null;
}

export function planMarks(marks: number, max: number, exams: Array<{ max: number; mark: number }>, target: number): MarksPlan {
  const extra = exams.reduce((sum, exam) => sum + exam.max, 0);
  const got = exams.reduce((sum, exam) => sum + exam.mark, 0);
  const need = Math.ceil(2 * ((target / 100) * (max + extra) - marks) - 1e-9) / 2;
  return { percent: percentOf(marks + got, max + extra), need: need > extra ? null : Math.max(0, need) };
}
