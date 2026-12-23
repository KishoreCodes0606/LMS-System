export interface MapConcept {
  id: number;
  name: string;
  resource_id: number | null;
}
export interface MapUnit {
  title: string;
  concepts: MapConcept[];
}
export type MapLink = [first: number, then: number];

/**
 * A loop in "learn this first" would leave no place to start. Returns the names around the loop,
 * starting and ending with the same concept, or null.
 */
export function findLoop(concepts: Array<{ id: number; name: string }>, links: MapLink[]): string[] | null {
  const next = new Map<number, number[]>();
  for (const [first, then] of links) next.set(first, [...(next.get(first) ?? []), then]);
  const state = new Map<number, 'open' | 'done'>();
  const path: number[] = [];
  const walk = (id: number): number[] | null => {
    state.set(id, 'open');
    path.push(id);
    for (const child of next.get(id) ?? []) {
      if (state.get(child) === 'open') return [...path.slice(path.indexOf(child)), child];
      if (!state.has(child)) {
        const loop = walk(child);
        if (loop) return loop;
      }
    }
    path.pop();
    state.set(id, 'done');
    return null;
  };
  for (const { id } of concepts) {
    if (state.has(id)) continue;
    const loop = walk(id);
    if (loop) return loop.map((step) => concepts.find((concept) => concept.id === step)?.name ?? '');
  }
  return null;
}

const UNIT = /\b(?:unit|module|chapter)\s+(?:\d+|[ivx]+)\s*[:.–—-]\s*(.{3,90})$/i;
const NUMBERED = /^\d{1,2}(?:\.\d{1,2})*[.)]?\s+([A-Za-z].{2,69})$/;
const MARKDOWN = /^(#{1,3})\s+(.{3,90})$/;

/**
 * Units and concepts from the headings a teacher wrote in the notes. It copies headings and
 * guesses nothing: a numbered sentence is not a heading, and no order of learning is assumed.
 */
export function headingsOf(title: string, text: string): { title: string; concepts: string[] }[] {
  const units: { title: string; concepts: string[] }[] = [];
  const current = () => {
    if (!units.length) units.push({ title, concepts: [] });
    return units[units.length - 1];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.length > 120) continue;
    const markdown = MARKDOWN.exec(line);
    const plain = markdown ? markdown[2].trim() : line;
    const unit = UNIT.exec(plain);
    if (unit) {
      units.push({ title: unit[1].trim(), concepts: [] });
      continue;
    }
    if (markdown?.[1] === '#') {
      units.push({ title: plain, concepts: [] });
      continue;
    }
    const heading = markdown ? plain.replace(/^\d{1,2}(?:\.\d{1,2})*[.)]?\s+/, '') : NUMBERED.exec(plain)?.[1]?.trim();
    if (!heading || /[.;,:?!]$/.test(heading) || heading.split(/\s+/).length > 9) continue;
    const unitNow = current();
    if (!unitNow.concepts.some((name) => name.toLowerCase() === heading.toLowerCase())) unitNow.concepts.push(heading);
  }
  return units.filter((unit) => unit.concepts.length);
}

const COMMON = new Set('the and for with from that this which what when where why how are was were has have not its into than then does used uses using use can will may each one two all any more most between'.split(' '));
const stems = (text: string): Set<string> =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2 && !COMMON.has(word))
      .map((word) => word.replace(/(?:ies|es|s|ing|ed|isation|ization)$/, '')),
  );

/** The concept that shares the most words with a question. A suggestion for the teacher, never saved by itself. */
export function suggestConcept(question: string, concepts: Array<{ id: number; name: string }>): number | null {
  const words = stems(question);
  let best: { id: number; score: number } | null = null;
  for (const concept of concepts) {
    const name = stems(concept.name);
    const shared = [...name].filter((word) => words.has(word)).length;
    const score = name.size ? shared / name.size : 0;
    if (shared && score >= 0.34 && (!best || score > best.score)) best = { id: concept.id, score };
  }
  return best?.id ?? null;
}
