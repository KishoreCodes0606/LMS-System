import { useEffect, useRef, useState } from 'react';

/**
 * Ask again after each answer, never two at once. Stops while the tab is hidden, waits longer
 * after each failure, and keeps the last good data so a dropped connection never empties a chart.
 */
export function usePolling<T>(load: () => Promise<T>, everyMs: number, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [lostSince, setLostSince] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(load);
  latest.current = load;
  const now = useRef<() => void>(() => undefined);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let failures = 0;
    let running = false;
    let lastGood = new Date();
    async function tick() {
      window.clearTimeout(timer);
      if (stopped || running || document.hidden) return;
      running = true;
      try {
        const result = await latest.current();
        if (stopped) return;
        setData(result);
        setLostSince(null);
        setError(null);
        lastGood = new Date();
        failures = 0;
      } catch (err) {
        if (stopped) return;
        failures += 1;
        setLostSince(lastGood);
        setError((err as Error).message);
      } finally {
        running = false;
      }
      timer = window.setTimeout(() => void tick(), failures ? Math.min(8000, 1000 * 2 ** (failures - 1)) : everyMs);
    }
    now.current = () => void tick();
    const wake = () => void tick();
    document.addEventListener('visibilitychange', wake);
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [everyMs, key]);

  return { data, lostSince, error, refresh: () => now.current() };
}
