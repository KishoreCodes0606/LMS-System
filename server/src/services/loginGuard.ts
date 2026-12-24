/**
 * Slows down password guessing. An attempt is counted before the password is checked and given back when
 * it was right, so guesses sent at the same moment count too.
 *
 * One device gets few wrong tries for one account. The account as a whole gets more, so that nobody can lock
 * out a classmate from a single phone. One address gets many, because a college may share one address, and
 * there only passwords that proved wrong count: a few hundred people may well sign in at the same moment.
 * The counters live in this process, which is enough while a single API process runs.
 */
const WINDOW_MS = 15 * 60_000;
const MAX_TRACKED = 20_000;
export const LIMITS = { device: 8, account: 40, address: 200, addressAtOnce: 1000 };

const tries = new Map<string, { count: number; resetAt: number }>();

/** Attempts of an address that are being checked now. */
const open = new Map<string, number>();

const keysFor = (account: string, address: string): Array<[string, number]> => [
  [`d ${address} ${account}`, LIMITS.device],
  [`a ${account}`, LIMITS.account],
  [`n ${address}`, LIMITS.address + (open.get(address) ?? 0)],
];

/** Counts one attempt. Returns the seconds to wait, or 0 when the password may be checked now. */
export function beginAttempt(account: string, address: string): number {
  const now = Date.now();
  if ((open.get(address) ?? 0) >= LIMITS.addressAtOnce) return 60;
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
  open.set(address, (open.get(address) ?? 0) + 1);
  return 0;
}

/** Has to follow every attempt that was begun. A right password gives the account a fresh start. */
export function endAttempt(account: string, address: string, right: boolean): void {
  const left = (open.get(address) ?? 1) - 1;
  if (left > 0) open.set(address, left);
  else open.delete(address);
  if (!right) return;
  const [device, whole, network] = keysFor(account, address);
  tries.delete(device[0]);
  tries.delete(whole[0]);
  const entry = tries.get(network[0]);
  if (entry) entry.count = Math.max(0, entry.count - 1);
}
