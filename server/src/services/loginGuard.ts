/**
 * Slows down password guessing. An attempt is counted before the password is checked and given back when
 * it was right, so guesses sent at the same moment count too.
 *
 * One device gets few wrong tries for one account. The account as a whole gets more, so that nobody can lock
 * out a classmate from a single phone. One address gets many, because a college may share one address.
 * The counters live in this process, which is enough while a single API process runs.
 */
const WINDOW_MS = 15 * 60_000;
const MAX_TRACKED = 20_000;
export const LIMITS = { device: 8, account: 40, address: 200 };

const tries = new Map<string, { count: number; resetAt: number }>();

const keysFor = (account: string, address: string): Array<[string, number]> => [
  [`d ${address} ${account}`, LIMITS.device],
  [`a ${account}`, LIMITS.account],
  [`n ${address}`, LIMITS.address],
];

/** Counts one attempt. Returns the seconds to wait, or 0 when the password may be checked now. */
export function beginAttempt(account: string, address: string): number {
  const now = Date.now();
  const keys = keysFor(account, address);
  for (const [key, limit] of keys) {
    const entry = tries.get(key);
    if (entry && entry.resetAt <= now) tries.delete(key);
    else if (entry && entry.count >= limit) return Math.ceil((entry.resetAt - now) / 1000);
  }
  for (const [key] of keys) {
    const entry = tries.get(key);
    if (entry) entry.count += 1;
    else {
      // Made-up addresses must not grow the map without limit: drop the oldest entry.
      if (tries.size >= MAX_TRACKED) tries.delete(tries.keys().next().value!);
      tries.set(key, { count: 1, resetAt: now + WINDOW_MS });
    }
  }
  return 0;
}

/** The password was right: the account starts afresh, and the address gets this one attempt back. */
export function attemptWasRight(account: string, address: string): void {
  const [device, whole, network] = keysFor(account, address);
  tries.delete(device[0]);
  tries.delete(whole[0]);
  const entry = tries.get(network[0]);
  if (entry) entry.count = Math.max(0, entry.count - 1);
}
