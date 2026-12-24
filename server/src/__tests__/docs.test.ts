import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';

const server = path.resolve(import.meta.dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(server, file), 'utf8');

it('docs/API.md names every route, and no route that is gone', () => {
  const app = read('app.ts');
  const real = new Set<string>();
  for (const [, name, file] of app.matchAll(/import \{ (\w+) \} from '\.\/routes\/([\w.]+)\.js'/g)) {
    const base = new RegExp(`app\\.use\\('/api([^']*)', ${name}\\)`).exec(app)?.[1] ?? '';
    for (const [, method, route] of read(`routes/${file}.ts`).matchAll(/Router\.(get|post|put|patch|delete)\(\s*'([^']*)'/g)) {
      real.add(`${method.toUpperCase()} ${base}${route === '/' ? '' : route}`);
    }
  }
  assert.ok(real.size > 150, 'the routes were found');
  const written = new Set([...read('../../docs/API.md').split('## AI service')[0].matchAll(/^\| `([A-Z]+ [^`]+)` \|/gm)].map((match) => match[1]));
  assert.deepEqual([...real].filter((route) => !written.has(route)), [], 'missing in docs/API.md');
  assert.deepEqual([...written].filter((route) => !real.has(route)), [], 'no longer in the code');
});
