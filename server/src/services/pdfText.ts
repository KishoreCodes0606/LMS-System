import { spawn } from 'node:child_process';

/**
 * A small file can unfold into gigabytes, so a PDF is read in a process of its own and stopped at these limits.
 * Not in a thread: the library loads native code, and stopping such a thread now and then ends the whole server.
 */
const MAX_MS = 20_000;
const MAX_BYTES = 900 * 1024 * 1024;
const MAX_PAGES = 400;
const MAX_CHARS = 2_000_000;

const READER = `
const { Worker } = require('node:worker_threads');
// Reading may keep this thread busy, so another one looks after the memory.
new Worker('setInterval(() => { if (process.memoryUsage.rss() > ${MAX_BYTES}) process.kill(process.pid, "SIGKILL"); }, 100)', { eval: true }).unref();
(async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const pdfjs = await import(process.argv[1]);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(Buffer.concat(chunks)), useSystemFonts: true, isEvalSupported: false, verbosity: 0 }).promise;
  const parts = [];
  let size = 0;
  for (let number = 1; number <= Math.min(doc.numPages, ${MAX_PAGES}) && size < ${MAX_CHARS}; number += 1) {
    const page = await doc.getPage(number);
    const content = await page.getTextContent();
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
    size += text.length;
    parts.push(text);
  }
  process.stdout.write(JSON.stringify({ text: parts.join('\\n').slice(0, ${MAX_CHARS}) }), () => process.exit(0));
})().catch(() => process.stdout.write('{"broken":true}', () => process.exit(0)));
`;

const TOO_LARGE = 'this PDF is too large to read';

function read(data: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    // It gets neither the secrets nor the settings of the server.
    const reader = spawn(process.execPath, ['--max-old-space-size=512', '-e', READER, import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, HOME: process.env.HOME },
    });
    const parts: Buffer[] = [];
    const timer = setTimeout(() => reader.kill('SIGKILL'), MAX_MS);
    reader.stdout.on('data', (part: Buffer) => parts.push(part));
    // The reader may be gone before it has taken the whole file.
    reader.stdin.on('error', () => undefined);
    reader.on('error', () => {
      clearTimeout(timer);
      reject(new Error('the PDF reader did not start'));
    });
    reader.on('close', () => {
      clearTimeout(timer);
      try {
        const answer = JSON.parse(Buffer.concat(parts).toString('utf8')) as { text?: string; broken?: boolean };
        if (answer.broken || answer.text === undefined) reject(new Error('it is damaged, locked with a password, or not a PDF'));
        else resolve(answer.text);
      } catch {
        reject(new Error(TOO_LARGE));
      }
    });
    reader.stdin.end(Buffer.from(data));
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** One at a time, so several bad files cannot add up. */
export function pdfText(data: Uint8Array): Promise<string> {
  const mine = queue.then(() => read(data));
  queue = mine.catch(() => undefined);
  return mine;
}
