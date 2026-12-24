import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { config } from '../config.js';

/**
 * Checking a password is slow on purpose. On the thread that answers requests, a class that signs in would hold
 * up everybody, so it happens on a few threads of its own.
 */
const THREADS = Math.max(1, Math.min(config.passwordThreads, os.availableParallelism() - 1));

const CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const ready = import(workerData.library).then((module) => module.default);
parentPort.on('message', async ({ plain, hash }) => {
  try {
    const bcrypt = await ready;
    parentPort.postMessage({ value: hash === null ? bcrypt.hashSync(plain, 10) : bcrypt.compareSync(plain, hash) });
  } catch (error) {
    parentPort.postMessage({ error: String(error && error.message) });
  }
});
`;

interface Job {
  plain: string;
  hash: string | null;
  done: (value: never) => void;
  fail: (error: Error) => void;
}

const waiting: Job[] = [];
const idle: Worker[] = [];
let running = 0;

function start(): Worker {
  const worker = new Worker(CODE, { eval: true, execArgv: [], workerData: { library: import.meta.resolve('bcryptjs') } });
  running += 1;
  // An idle thread does not keep a script or a test from ending.
  worker.unref();
  // Without somebody listening, an error of a thread would end the whole server.
  worker.on('error', () => undefined);
  worker.once('exit', () => {
    running -= 1;
    const at = idle.indexOf(worker);
    if (at >= 0) idle.splice(at, 1);
  });
  return worker;
}

function next(): void {
  while (waiting.length) {
    const worker = idle.pop() ?? (running < THREADS ? start() : null);
    if (!worker) return;
    const job = waiting.shift()!;
    const finish = (settle: () => void, alive: boolean) => {
      worker.off('message', onMessage);
      worker.off('exit', onExit);
      worker.unref();
      if (alive) idle.push(worker);
      settle();
      next();
    };
    const onMessage = (reply: { value?: never; error?: string }) =>
      finish(() => (reply.error === undefined ? job.done(reply.value!) : job.fail(new Error(reply.error))), true);
    const onExit = () => finish(() => job.fail(new Error('The password check stopped')), false);
    worker.on('message', onMessage);
    worker.on('exit', onExit);
    worker.ref();
    worker.postMessage({ plain: job.plain, hash: job.hash });
  }
}

const work = <T>(plain: string, hash: string | null): Promise<T> =>
  new Promise<T>((done, fail) => {
    waiting.push({ plain, hash, done: done as (value: never) => void, fail });
    next();
  });

export const hashAside = (plain: string): Promise<string> => work<string>(plain, null);
export const verifyAside = (plain: string, hash: string): Promise<boolean> => work<boolean>(plain, hash);
