/**
 * Each colour has one job in the whole app: blue for classes, orange for work due,
 * green for attendance, violet for the tutor, pink for examinations, amber for marks,
 * sky for notices and people.
 */
export type Tone = 'blue' | 'orange' | 'green' | 'violet' | 'pink' | 'amber' | 'sky';

/** Solid chip with a contrasting icon. */
export const SOLID: Record<Tone, string> = {
  blue: 'bg-blue-solid text-white',
  orange: 'bg-orange-solid text-white',
  green: 'bg-green-solid text-white',
  violet: 'bg-violet-solid text-white',
  pink: 'bg-pink-solid text-white',
  amber: 'bg-amber-solid text-[#4a2f00]',
  sky: 'bg-sky-solid text-white',
};

/** Pale tint with dark text of the same colour. */
export const SOFT: Record<Tone, string> = {
  blue: 'bg-blue-soft text-blue-ink',
  orange: 'bg-orange-soft text-orange-ink',
  green: 'bg-green-soft text-green-ink',
  violet: 'bg-violet-soft text-violet-ink',
  pink: 'bg-pink-soft text-pink-ink',
  amber: 'bg-amber-soft text-amber-ink',
  sky: 'bg-sky-soft text-sky-ink',
};

const each = (part: string) =>
  Object.fromEntries((Object.keys(SOLID) as Tone[]).map((tone) => [tone, `var(--color-${tone}-${part})`])) as Record<Tone, string>;

/** For icons, lines, dots and glows. Changes with the theme. */
export const MARK = each('mark');

/** For bars and arcs. The same in both themes. */
export const FILL = each('solid');
