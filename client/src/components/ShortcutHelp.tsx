import { motion } from 'motion/react';
import { setSingleKeys, useGoHint, useShortcutList, useSingleKeys, type Shortcut } from '../lib/shortcuts';
import { SPRING } from './motion';
import { Modal } from './ui';

const GROUPS: Array<[Shortcut['group'], string]> = [
  ['page', 'On this page'],
  ['everywhere', 'Everywhere'],
  ['go', 'Go to a page'],
];

/** 'ctrl+k' is pressed together, 'g t' one after the other. */
function Keys({ keys }: { keys: string }) {
  if (keys.includes(' to ')) {
    const [from, to] = keys.split(' to ');
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted">
        <kbd className="keycap">{from}</kbd> to <kbd className="keycap">{to}</kbd>
      </span>
    );
  }
  const names: Record<string, string> = { ctrl: 'Ctrl', esc: 'Esc', left: '←', right: '→' };
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted">
      {keys.split(keys.includes('+') ? '+' : ' ').map((key, index) => (
        <span key={index} className="flex items-center gap-1.5">
          {index && !keys.includes('+') ? 'then' : null}
          <kbd className="keycap">{names[key] ?? key.toUpperCase()}</kbd>
        </span>
      ))}
    </span>
  );
}

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const items = useShortcutList();
  const on = useSingleKeys();
  return (
    <Modal open onClose={onClose} title="Keyboard shortcuts" width="max-w-2xl">
      <label className="flex cursor-pointer items-center justify-between gap-5 rounded-xl well p-4">
        <span>
          <span className="block font-medium">Single-key shortcuts</span>
          <span className="block text-sm text-muted">Turn off if you use speech input or press keys by accident. Ctrl K and Ctrl / still work.</span>
        </span>
        <input type="checkbox" role="switch" checked={on} onChange={(event) => setSingleKeys(event.target.checked)} className="peer sr-only" />
        <span className="track relative h-8 w-14 shrink-0 rounded-full transition-colors peer-checked:bg-action-fill peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-action" aria-hidden>
          <motion.span animate={{ x: on ? 24 : 0 }} transition={SPRING} className="absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow-[0_2px_4px_rgb(0_0_0/0.35)]" />
        </span>
      </label>
      <div className="mt-5 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {GROUPS.map(([group, title]) => {
          const rows = items.filter((item) => item.group === group);
          return rows.length ? (
            <section key={group} aria-label={title}>
              <h3 className="mb-1 font-semibold">{title}</h3>
              <ul>
                {rows.map((item) => (
                  <li key={item.keys + item.label} className={`flex min-h-11 items-center justify-between gap-4 border-b border-rule/70 text-sm last:border-0 ${on || item.keys.startsWith('ctrl') || item.keys === 'esc' ? '' : 'opacity-50'}`}>
                    {item.label}
                    <Keys keys={item.keys} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
      </div>
    </Modal>
  );
}

/** After G, a short reminder of what the next key can be. */
export function GoHint() {
  const waiting = useGoHint();
  const items = useShortcutList().filter((item) => item.group === 'go');
  if (!waiting) return null;
  return (
    <div className="overlay fixed inset-x-0 bottom-8 z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] flex-wrap justify-center gap-x-5 gap-y-2 rounded-2xl px-5 py-3 text-sm" role="status">
      {items.map((item) => (
        <span key={item.keys} className="flex items-center gap-2">
          <kbd className="keycap">{item.keys.slice(2).toUpperCase()}</kbd>
          {item.label}
        </span>
      ))}
    </div>
  );
}
