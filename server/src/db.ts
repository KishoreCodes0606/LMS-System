import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// COUNT(*) and SUM(...) come back as bigint and numeric (strings) by default.
// The client expects numbers, so parse both as Number.
pg.types.setTypeParser(20, (value: string) => Number(value));
pg.types.setTypeParser(1700, (value: string) => Number(value));

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
pool.on('error', (err) => {
  console.error('PostgreSQL pool error:', err.message);
});

export type Params = ReadonlyArray<unknown>;

export interface Row {
  [key: string]: unknown;
}

/** Rewrites the familiar `?` placeholders into PostgreSQL `$1..$n` form. */
function toPostgres(text: string): string {
  let index = 0;
  return text.replace(/\?/g, () => `$${++index}`);
}

interface Runner {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Row[]; rowCount: number | null }>;
}

export interface Queryable {
  /** All rows of a SELECT. */
  all<T = Row>(text: string, params?: Params): Promise<T[]>;
  /** First row of a SELECT, or undefined. */
  one<T = Row>(text: string, params?: Params): Promise<T | undefined>;
  /** Run a statement; returns the number of affected rows. */
  exec(text: string, params?: Params): Promise<number>;
  /** Run an INSERT and return the new id (the statement must not add RETURNING). */
  insert(text: string, params?: Params): Promise<number>;
}

function wrap(runner: Runner): Queryable {
  return {
    async all(text, params = []) {
      const result = await runner.query(toPostgres(text), [...params]);
      return result.rows as never[];
    },
    async one(text, params = []) {
      const result = await runner.query(toPostgres(text), [...params]);
      return result.rows[0] as never;
    },
    async exec(text, params = []) {
      const result = await runner.query(toPostgres(text), [...params]);
      return result.rowCount ?? 0;
    },
    async insert(text, params = []) {
      const result = await runner.query(`${toPostgres(text)} RETURNING id`, [...params]);
      return Number(result.rows[0]?.id ?? 0);
    },
  };
}

export const db = wrap(pool as unknown as Runner);

/** Run a set of statements in one transaction. */
export async function transaction<T>(work: (client: Queryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(wrap(client as unknown as Runner));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** A unique value that already exists. */
export const isDuplicate = (err: unknown): boolean => (err as { code?: string })?.code === '23505';

export async function applySchema(): Promise<void> {
  const schemaPath = path.resolve(here, 'db', 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(schema);
}

export async function resetDatabase(): Promise<void> {
  // Drop the tables, not the schema: extensions such as pgvector are installed in
  // schema public, and DROP SCHEMA would remove them as well.
  await pool.query(`
    DO $$
    DECLARE t RECORD;
    BEGIN
      FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
      LOOP
        EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', t.tablename);
      END LOOP;
    END
    $$;
  `);
  await applySchema();
}

export async function closePool(): Promise<void> {
  await pool.end();
}
