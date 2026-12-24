import { db, transaction } from '../db.js';
import { remember } from './memory.js';

export interface AppSettings {
  institution_name: string;
  institution_short: string;
  institution_location: string;
  attendance_warning_percent: number;
  default_exam_duration: number;
  default_exam_max_marks: number;
}

const DEFAULTS: AppSettings = {
  institution_name: 'Bengal College of Engineering and Technology',
  institution_short: 'BCET, Durgapur',
  institution_location: 'Durgapur, West Bengal',
  attendance_warning_percent: 75,
  default_exam_duration: 120,
  default_exam_max_marks: 100,
};

const NUMERIC_KEYS = new Set([
  'attendance_warning_percent',
  'default_exam_duration',
  'default_exam_max_marks',
]);

/** Settings stored in the database, with the packaged defaults as fallback. */
export const loadSettings = (): Promise<AppSettings> => kept('all').then((settings) => ({ ...settings }));

const kept = remember(['settings'], 30_000, readSettings);

async function readSettings(): Promise<AppSettings> {
  const rows = await db.all<{ key: string; value: string | null }>('SELECT key, value FROM settings');
  const merged: Record<string, string | number> = { ...DEFAULTS };
  for (const row of rows) {
    if (!(row.key in DEFAULTS)) continue;
    if (NUMERIC_KEYS.has(row.key)) {
      const parsed = Number(row.value);
      if (Number.isFinite(parsed)) merged[row.key] = parsed;
    } else if (typeof row.value === 'string') {
      merged[row.key] = row.value;
    }
  }
  return merged as unknown as AppSettings;
}

/** Write only the keys that were sent, in one transaction. */
export async function saveSettings(
  patch: Partial<Record<keyof AppSettings, string | number>>,
  actorId: number,
): Promise<void> {
  const entries = Object.entries(patch).filter(([key]) => key in DEFAULTS);
  if (!entries.length) return;
  await transaction(async (tx) => {
    for (const [key, value] of entries) {
      await tx.exec(
        `INSERT INTO settings (key, value, updated_by, updated_at)
         VALUES (?, ?, ?, now())
         ON CONFLICT (key) DO UPDATE SET value = excluded.value,
           updated_by = excluded.updated_by, updated_at = now()`,
        [key, String(value), actorId],
      );
    }
  });
}
