export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function relativeDue(value: string): string {
  const due = new Date(value).getTime();
  const diff = due - Date.now();
  const days = Math.round(diff / 86_400_000);
  if (Math.abs(diff) < 86_400_000) return diff < 0 ? 'Due passed' : 'Due today';
  if (days > 0) return `Due in ${days} day${days === 1 ? '' : 's'}`;
  return `Overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`;
}

export function percentTone(percent: number | null): string {
  if (percent === null) return 'text-slate-500';
  if (percent >= 85) return 'text-emerald-600';
  if (percent >= 75) return 'text-amber-600';
  return 'text-rose-600';
}

export function initials(name: string): string {
  return name
    .replace(/^(Mr\.|Ms\.|Dr\.|Mrs\.)\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A stored time as the value of a date and time field, in the time of this device. */
export function localInput(value: string): string {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
