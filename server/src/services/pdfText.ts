import { Worker } from 'node:worker_threads';

/** A small file can unfold into gigabytes, so a PDF is read beside the server and stopped at these limits. */
const MAX_MS = 20_000;
const MAX_EXTRA_BYTES = 700 * 1024 * 1024;
const MAX_PAGES = 400;
const MAX_CHARS = 2_000_000;

const READER = `
const { parentPort, workerData } = require('node:worker_threads');
(async () => {
  const pdfjs = await import(workerData.library);
  const doc = await pdfjs.getDocument({ data: workerData.data, useSystemFonts: true, isEvalSupported: false, verbosity: 0 }).promise;
  const parts = [];
  let size = 0;
  for (let number = 1; number <= Math.min(doc.numPages, workerData.pages) && size < workerData.chars; number += 1) {
    const page = await doc.getPage(number);
    const content = await page.getTextContent();
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
    size += text.length;
    parts.push(text);
  }
  parentPort.postMessage(parts.join('\\n').slice(0, workerData.chars));
})().catch(() => parentPort.postMessage(null));
`;

function read(data: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(READER, {
      eval: true,
      // The library writes notes about bad files. They do not belong into the output of the server.
      stdout: true,
      stderr: true,
      execArgv: [],
      workerData: { library: import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'), data, pages: MAX_PAGES, chars: MAX_CHARS },
      resourceLimits: { maxOldGenerationSizeMb: 384 },
    });
    const before = process.memoryUsage().rss;
    const started = Date.now();
    const end = (finish: () => void) => {
      clearInterval(watch);
      void worker.terminate();
      finish();
    };
    const watch = setInterval(() => {
      if (Date.now() - started > MAX_MS || process.memoryUsage().rss - before > MAX_EXTRA_BYTES) end(() => reject(new Error('this PDF is too large to read')));
    }, 100);
    worker.on('message', (text: string | null) => end(() => (text === null ? reject(new Error('it is damaged, locked with a password, or not a PDF')) : resolve(text))));
    // Out of memory, for example.
    worker.on('error', () => end(() => reject(new Error('this PDF is too large to read'))));
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** One at a time, so several bad files cannot add up. */
export function pdfText(data: Uint8Array): Promise<string> {
  const mine = queue.then(() => read(data));
  queue = mine.catch(() => undefined);
  return mine;
}
