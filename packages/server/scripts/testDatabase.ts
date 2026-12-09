import { randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * Disposable Postgres databases for the verify-* suites.
 *
 * TEST_DATABASE_URL points at any database on a Postgres server the tests may
 * create databases on (the default matches the docker command in README.md).
 * Each call creates a new, empty database and returns its URL; it is dropped
 * when the process finishes normally, and run-all.ts sweeps any leftovers.
 */
export const TEST_DATABASE_PREFIX = 'nayaro_test_';

export function testServerUrl(): string {
  return process.env['TEST_DATABASE_URL'] ?? 'postgresql://nayaro:nayaro@localhost:55432/nayaro';
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

async function admin<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: testServerUrl() });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function dropDatabase(client: pg.Client, name: string): Promise<void> {
  await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}

const created: string[] = [];
let cleanupRegistered = false;

/** Creates an empty database and returns its connection URL. */
export async function createTestDatabase(): Promise<string> {
  const name = `${TEST_DATABASE_PREFIX}${String(process.pid)}_${randomBytes(4).toString('hex')}`;
  await admin((client) => client.query(`CREATE DATABASE "${name}"`));
  created.push(name);
  if (!cleanupRegistered) {
    cleanupRegistered = true;
    process.once('beforeExit', () => {
      void admin(async (client) => {
        for (const database of created.splice(0)) await dropDatabase(client, database);
      }).catch(() => undefined);
    });
  }
  return withDatabase(testServerUrl(), name);
}

/** Drops every database a test run left behind. */
export async function dropAllTestDatabases(): Promise<number> {
  return admin(async (client) => {
    const rows = await client.query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE datname LIKE $1',
      [`${TEST_DATABASE_PREFIX}%`],
    );
    for (const row of rows.rows) await dropDatabase(client, row.datname);
    return rows.rows.length;
  });
}
