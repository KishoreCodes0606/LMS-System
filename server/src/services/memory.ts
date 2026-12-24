/**
 * Answers that thousands of requests need and that rarely change, kept for a short time. Each names the tables
 * it was read from, and a write to one of them through `db.ts` forgets it at once. The time limit is only for
 * changes from outside, such as a restored backup.
 */
interface Kept {
  tables: string[];
  clear: () => void;
}

const all: Kept[] = [];

export function remember<K, V>(tables: string[], ms: number, load: (key: K) => Promise<V>, limit = 20_000): (key: K) => Promise<V> {
  const kept = new Map<K, { until: number; value: Promise<V> }>();
  all.push({ tables, clear: () => kept.clear() });
  return (key) => {
    const now = Date.now();
    const hit = kept.get(key);
    if (hit && hit.until > now) return hit.value;
    if (kept.size >= limit) kept.clear();
    const value = load(key);
    kept.set(key, { until: now + ms, value });
    value.catch(() => kept.delete(key));
    return value;
  };
}

const WRITES = /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?([a-z_]+)/gi;

/** The tables a statement writes to. A SELECT is recognised without a search. */
export function writesTo(sql: string): string[] {
  if (/^\s*SELECT\b/i.test(sql)) return [];
  return [...sql.matchAll(WRITES)].map((match) => match[1].toLowerCase());
}

export function forget(tables: Iterable<string>): void {
  const changed = new Set(tables);
  if (!changed.size) return;
  for (const kept of all) if (kept.tables.some((table) => changed.has(table))) kept.clear();
}
