import { config } from '../config.js';
import { HttpError } from '../http.js';

/** One model serves everybody, so nobody may keep it busy alone. */
const AT_ONCE = config.aiAtOnce;
const WINDOW_MS = 10 * 60_000;
const IN_WINDOW = config.aiInTenMinutes;

const usage = new Map<number, { running: number; started: number[] }>();

export async function withAi<T>(userId: number, work: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const mine = usage.get(userId) ?? { running: 0, started: [] };
  mine.started = mine.started.filter((at) => at > now - WINDOW_MS);
  if (mine.running >= AT_ONCE) throw new HttpError(429, 'Your last request to the AI is still running. Wait for it first.');
  if (mine.started.length >= IN_WINDOW) throw new HttpError(429, 'You have asked the AI a lot in a short time. Try again in a few minutes.');
  mine.running += 1;
  mine.started.push(now);
  usage.set(userId, mine);
  try {
    return await work();
  } finally {
    mine.running -= 1;
  }
}
