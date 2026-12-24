import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

/**
 *   npm run backup                 copies the database and every uploaded file into backups/<date>
 *   npm run restore -- <folder>    puts a copy back. It first makes a new copy of what is there now.
 */
const root = path.resolve(import.meta.dirname, '..', '..');
const home = process.env.BACKUP_DIR ?? path.join(root, 'backups');
const [command, folder, sure] = process.argv.slice(2);

/** The PostgreSQL tools: PG_BIN, the usual folder on Windows, or the PATH. */
function tool(name: string): string {
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  const base = 'C:\\Program Files\\PostgreSQL';
  const versions = fs.existsSync(base) ? fs.readdirSync(base).sort((a, b) => Number(b) - Number(a)) : [];
  const places = [process.env.PG_BIN, ...versions.map((version) => path.join(base, version, 'bin'))].filter((place): place is string => Boolean(place));
  return places.map((place) => path.join(place, file)).find((place) => fs.existsSync(place)) ?? file;
}

function run(name: string, args: string[]): void {
  // The address holds a password, so it goes into the environment and not into the command line.
  const target = new URL(config.databaseUrl);
  const env = {
    ...process.env,
    PGHOST: target.hostname,
    PGPORT: target.port || '5432',
    PGUSER: decodeURIComponent(target.username),
    PGPASSWORD: decodeURIComponent(target.password),
    PGDATABASE: target.pathname.slice(1),
  };
  const result = spawnSync(tool(name), args, { env, encoding: 'utf8' });
  if (result.error) throw new Error(`${name} was not found. Install the PostgreSQL tools or set PG_BIN to their folder.`);
  if (result.status !== 0) throw new Error(`${name} failed: ${result.stderr.trim().slice(0, 800)}`);
  if (name === 'pg_restore' && args.includes('--list')) fs.writeFileSync(args[args.length - 1] + '.list', result.stdout);
}

function backup(): string {
  const now = new Date();
  const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  const target = path.join(home, stamp);
  // The name ends in .part until everything is in it, so half a copy is never taken for a whole one.
  const part = `${target}.part`;
  fs.mkdirSync(part, { recursive: true });
  run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${path.join(part, 'database.dump')}`]);
  fs.cpSync(config.uploadDir, path.join(part, 'uploads'), { recursive: true });
  const files = fs.readdirSync(path.join(part, 'uploads')).length;
  fs.writeFileSync(path.join(part, 'about.json'), JSON.stringify({ made: now.toISOString(), database: new URL(config.databaseUrl).pathname.slice(1), files }, null, 2));
  fs.renameSync(part, target);
  console.log(`Saved the database and ${files} files in ${target}`);
  return target;
}

/** A folder, or just the name of a backup. */
function find(given: string): string {
  const named = path.join(home, path.basename(given));
  const asPath = path.resolve(root, given);
  return !fs.existsSync(asPath) && fs.existsSync(named) ? named : asPath;
}

function restore(from: string): void {
  const dump = path.join(from, 'database.dump');
  if (!fs.existsSync(dump) || !fs.existsSync(path.join(from, 'about.json'))) throw new Error(`${from} is not a complete backup`);
  if (sure !== '--yes') throw new Error(`This replaces everything in the database "${new URL(config.databaseUrl).pathname.slice(1)}". Stop the app, then run it again with --yes at the end.`);
  console.log('First a copy of what is there now:');
  backup();
  // The vector extension belongs to the server and is there already. Only an administrator may replace it.
  run('pg_restore', ['--list', dump]);
  const list = `${dump}.list`;
  fs.writeFileSync(list, fs.readFileSync(list, 'utf8').split('\n').filter((line) => !/ EXTENSION /.test(line)).join('\n'));
  try {
    run('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--single-transaction', `--use-list=${list}`, `--dbname=${new URL(config.databaseUrl).pathname.slice(1)}`, dump]);
  } finally {
    fs.rmSync(list, { force: true });
  }
  fs.cpSync(path.join(from, 'uploads'), config.uploadDir, { recursive: true });
  console.log(`Restored ${from}. Start the app again.`);
}

try {
  if (command === 'backup') backup();
  else if (command === 'restore' && folder) restore(find(folder));
  else throw new Error('Usage: npm run backup    or    npm run restore -- backups/<folder> --yes');
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
