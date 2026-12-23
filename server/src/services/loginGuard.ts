/**
 * Slows down password guessing. Failures are counted per account, because students
 * on college Wi-Fi share one address. The counter lives in this process, which is
 * enough while a single API process runs.
 */
const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60_000;
const MAX_TRACKED = 10_000;

const failures = new Map<string, { count: number; resetAt: number }>();

/** Seconds until the account may try again, or 0 when it may try now. */
export function retryAfterSeconds(account: string): number {
  const entry = failures.get(account);
  if (!entry) return 0;
  const left = entry.resetAt - Date.now();
  if (left <= 0) {
    failures.delete(account);
    return 0;
  }
  return entry.count >= MAX_FAILURES ? Math.ceil(left / 1000) : 0;
}

export function recordFailure(account: string): void {
  const entry = failures.get(account);
  if (entry && entry.resetAt > Date.now()) {
    entry.count += 1;
    return;
  }
  // Made-up addresses must not grow the map without limit: drop the oldest entry.
  if (failures.size >= MAX_TRACKED) failures.delete(failures.keys().next().value!);
  failures.set(account, { count: 1, resetAt: Date.now() + WINDOW_MS });
}

export function clearFailures(account: string): void {
  failures.delete(account);
}
