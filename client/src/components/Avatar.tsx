import { initials } from '../lib/format';
import { cn } from './ui';

const SHADES = [
  'from-[#6f93ff] to-[#2550e0]',
  'from-[#a98bff] to-[#5b32d6]',
  'from-[#45c3e6] to-[#0a6d8c]',
  'from-[#35c98f] to-[#0a6e49]',
  'from-[#ff7fae] to-[#b8245a]',
];

/** Initials on a shade that stays the same for the same person. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const shade = [...name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % SHADES.length;
  return (
    <span
      aria-hidden
      className={cn(
        'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-linear-to-br text-xs font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_2px_6px_-1px_rgb(19_27_51/0.3)]',
        SHADES[shade],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
