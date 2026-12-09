import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { BUNDLED_MIGRATIONS } from './migrations.generated';

/**
 * Applies Prisma-authored migrations at application startup.
 *
 * Why not `prisma migrate deploy`? It is a CLI with its own engine, and the
 * deployed bundle should not need either. Migrations are still *authored* with
 * Prisma in development; this runner only *applies* the resulting SQL, which
 * scripts/bundle-migrations.mjs compiles into the build.
 *
 * It writes to Prisma's OWN `_prisma_migrations` ledger, in Prisma's row
 * format, so `prisma migrate status` still reports the truth.
 *
 * Postgres runs DDL inside transactions, so each migration and its ledger row
 * commit together or not at all: a crash mid-migration leaves the database
 * exactly as it was before that migration. A session-level advisory lock makes
 * a second process that starts at the same moment wait instead of applying the
 * same migration twice.
 */

const LEDGER_TABLE = '_prisma_migrations';
/** Arbitrary constant shared by every Nayaro process: "migrations in progress". */
const MIGRATION_LOCK_KEY = 4_172_026_001;

/** Prisma's exact DDL for Postgres. */
const LEDGER_DDL = `
CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum"              VARCHAR(64) NOT NULL,
    "finished_at"           TIMESTAMPTZ,
    "migration_name"        VARCHAR(255) NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        TIMESTAMPTZ,
    "started_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count"   INTEGER NOT NULL DEFAULT 0
);
`;

export interface MigrationReport {
  /** Migrations applied during this call. */
  readonly applied: readonly string[];
  /** Migrations already recorded as applied before this call. */
  readonly skipped: readonly string[];
}

export interface ApplyMigrationsOptions {
  readonly databaseUrl: string;
}

interface LedgerRow {
  migration_name: string;
  checksum: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

export async function applyPendingMigrations(
  options: ApplyMigrationsOptions,
): Promise<MigrationReport> {
  const client = new pg.Client({ connectionString: options.databaseUrl });
  await client.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(LEDGER_DDL);

    const ledger = await client.query<LedgerRow>(
      `SELECT migration_name, checksum, finished_at, rolled_back_at FROM "${LEDGER_TABLE}"`,
    );

    // Only a ledger written by the Prisma CLI can hold one of these; this
    // runner commits a migration and its finished row together.
    const interrupted = ledger.rows.find((row) => row.finished_at === null && row.rolled_back_at === null);
    if (interrupted) {
      throw new Error(
        `Migration "${interrupted.migration_name}" did not finish on a previous run. ` +
          'The database may be inconsistent and needs inspection before Nayaro RMS can start.',
      );
    }

    const appliedChecksums = new Map<string, string>();
    for (const row of ledger.rows) {
      if (row.rolled_back_at !== null) continue;
      appliedChecksums.set(row.migration_name, row.checksum);
    }

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const migration of BUNDLED_MIGRATIONS) {
      const recorded = appliedChecksums.get(migration.name);

      if (recorded !== undefined) {
        // An edited migration that has already run is a silent data bug
        // waiting to happen, so refuse to start instead of ignoring it.
        if (recorded !== migration.checksum) {
          throw new Error(
            `Migration "${migration.name}" has already been applied but its contents have ` +
              `changed since (checksum ${recorded} in the database vs ${migration.checksum} in ` +
              'this build). Applied migrations must never be edited - add a new migration instead.',
          );
        }
        skipped.push(migration.name);
        continue;
      }

      await runMigration(client, migration.name, migration.checksum, migration.sql);
      applied.push(migration.name);
    }

    return { applied, skipped };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    await client.end();
  }
}

async function runMigration(client: pg.Client, name: string, checksum: string, sql: string): Promise<void> {
  await client.query('BEGIN');
  try {
    // Simple-query protocol (no parameters) runs a whole multi-statement file.
    await client.query(sql);
    await client.query(
      `INSERT INTO "${LEDGER_TABLE}" (id, checksum, migration_name, started_at, finished_at, applied_steps_count) ` +
        'VALUES ($1, $2, $3, now(), now(), 1)',
      [randomUUID(), checksum, name],
    );
    await client.query('COMMIT');
  } catch (error: unknown) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw new Error(`Migration "${name}" failed and was rolled back: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}
