import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'device';

const KEY = 'smartlearn.theme';
const device = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

export function themeChoice(): ThemeChoice {
  const saved = localStorage.getItem(KEY);
  return saved === 'dark' || saved === 'device' ? saved : 'light';
}

const isDark = () => document.documentElement.dataset.theme === 'dark';

function apply(): void {
  const choice = themeChoice();
  const root = document.documentElement;
  // Without this every surface would repaint for the length of its own transition.
  root.classList.add('theme-switching');
  root.dataset.theme = choice === 'dark' || (choice === 'device' && device.matches) ? 'dark' : 'light';
  void root.offsetHeight;
  window.setTimeout(() => root.classList.remove('theme-switching'), 50);
  listeners.forEach((listener) => listener());
}

device.addEventListener('change', apply);
// Another tab, such as the projector window, follows the change.
window.addEventListener('storage', (event) => {
  if (event.key === KEY) apply();
});

export function setTheme(choice: ThemeChoice): void {
  localStorage.setItem(KEY, choice);
  apply();
}

export const toggleTheme = (): void => setTheme(isDark() ? 'light' : 'dark');

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTheme(): { choice: ThemeChoice; dark: boolean } {
  return { choice: useSyncExternalStore(subscribe, themeChoice), dark: useSyncExternalStore(subscribe, isDark) };
}
