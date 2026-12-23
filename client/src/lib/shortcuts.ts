import { useEffect, useRef, useSyncExternalStore } from 'react';

export interface Shortcut {
  /** 'ctrl+k', '?', 'g t' (one after the other), or a list such as '1 to 4' with `match`. */
  keys: string;
  label: string;
  group: 'page' | 'everywhere' | 'go';
  /** Left out when the page handles the key itself and only the help screen needs to know. */
  run?: (key: string) => void;
  match?: (key: string) => boolean;
}

const OFF = 'smartlearn.single-keys-off';
const sets = new Set<{ current: Shortcut[] }>();
const listeners = new Set<() => void>();
let jumpsPaused = 0;
let waitingForGo = 0;
let version = 0;

function changed(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const singleKeysOn = (): boolean => localStorage.getItem(OFF) !== '1';

export function setSingleKeys(on: boolean): void {
  if (on) localStorage.removeItem(OFF);
  else localStorage.setItem(OFF, '1');
  changed();
}

export const useSingleKeys = (): boolean => useSyncExternalStore(subscribe, singleKeysOn);
/** True for a moment after G, while the next letter chooses the page. */
export const useGoHint = (): boolean => useSyncExternalStore(subscribe, () => waitingForGo > 0);

export function useShortcutList(): Shortcut[] {
  useSyncExternalStore(subscribe, () => version);
  const all = [...sets].flatMap((set) => set.current);
  return jumpsPaused ? all.filter((item) => item.group !== 'go') : all;
}

/** Keys that work while this component is on screen. */
export function useShortcuts(items: Shortcut[]): void {
  const latest = useRef(items);
  latest.current = items;
  useEffect(() => {
    sets.add(latest);
    changed();
    return () => {
      sets.delete(latest);
      changed();
    };
  }, []);
}

/**
 * Switch the G jumps off while this page is open. On the register the second letter could
 * also mark a student, and during a quiz a stray key must not leave the page.
 */
export function usePauseJumps(active = true): void {
  useEffect(() => {
    if (!active) return;
    jumpsPaused += 1;
    changed();
    return () => {
      jumpsPaused -= 1;
      changed();
    };
  }, [active]);
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['radio', 'checkbox', 'range', 'button'].includes(target.type);
}

function stopWaiting(): void {
  if (!waitingForGo) return;
  window.clearTimeout(waitingForGo);
  waitingForGo = 0;
  changed();
}

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing || event.repeat) return;
  const key = event.key.toLowerCase();
  // The newest page wins when two of them use the same key.
  const all = [...sets].reverse().flatMap((set) => set.current);
  const use = (item: Shortcut | undefined) => {
    if (!item?.run) return false;
    event.preventDefault();
    item.run(key);
    return true;
  };

  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    use(all.find((item) => item.keys === `ctrl+${key}`));
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || !singleKeysOn() || isTyping(event.target) || document.querySelector('[role=dialog]')) {
    stopWaiting();
    return;
  }
  if (waitingForGo) {
    stopWaiting();
    if (use(all.find((item) => item.keys === `g ${key}`))) event.stopImmediatePropagation();
    return;
  }
  if (key === 'g' && !jumpsPaused && all.some((item) => item.group === 'go')) {
    waitingForGo = window.setTimeout(stopWaiting, 1500);
    changed();
    return;
  }
  use(all.find((item) => (item.match ? item.match(key) : item.keys === key)));
});
