import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

/**
 * Builds the Prisma client for a Postgres database.
 *
 * The URL is always an explicit argument - this package never reads
 * DATABASE_URL itself. The server resolves it from its environment and hands
 * it in, which keeps this package free of ambient state and easy to test.
 *
 * TRANSACTIONS ARE SERIALIZABLE. The service code was written against SQLite,
 * where only one write transaction runs at a time. Several rules lean on that:
 * "is this table free? then open an order on it" is only safe if no other
 * transaction can slip in between the check and the write. Postgres's default
 * (READ COMMITTED) would let two requests both pass the check. SERIALIZABLE
 * keeps the old guarantee: Postgres aborts one of two conflicting transactions
 * with a serialization failure, and the wrapper below runs it again from the
 * start, so the loser re-reads the winner's committed work.
 */
export interface CreatePrismaClientOptions {
  /** A postgres:// or postgresql:// connection URL. */
  readonly databaseUrl: string;
  /** Most connections this process opens. Keep it small on shared hosting. */
  readonly poolSize?: number;
}

export type NayaroPrismaClient = PrismaClient;

/** Attempts per transaction before a conflict is reported to the caller. */
const MAX_TRANSACTION_ATTEMPTS = 6;

export function createPrismaClient(options: CreatePrismaClientOptions): NayaroPrismaClient {
  const adapter = new PrismaPg({
    connectionString: options.databaseUrl,
    max: options.poolSize ?? 5,
  });
  const client = new PrismaClient({
    adapter,
    transactionOptions: { isolationLevel: 'Serializable', maxWait: 10_000, timeout: 20_000 },
  });
  return withTransactionRetries(client);
}

/**
 * Postgres reports a lost serialization race as SQLSTATE 40001 and a deadlock
 * as 40P01. Prisma surfaces both as P2034; the raw codes are matched too in
 * case a driver error arrives unwrapped.
 */
export function isTransactionConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'P2034' || code === '40001' || code === '40P01') return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && /\b(40001|40P01)\b|could not serialize access|deadlock detected/.test(message);
}

function pause(attempt: number): Promise<void> {
  const ms = Math.min(250, 10 * 2 ** attempt) * (0.5 + Math.random());
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wraps `$transaction` so a transaction that loses a serialization race runs
 * again. Only the transaction itself is repeated, and only database work is
 * inside it, so a retry cannot do anything twice that the database would not
 * also roll back.
 */
function withTransactionRetries(client: PrismaClient): PrismaClient {
  const original = client.$transaction.bind(client) as (...args: unknown[]) => Promise<unknown>;
  const retrying = async (...args: unknown[]): Promise<unknown> => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await original(...args);
      } catch (error: unknown) {
        if (attempt >= MAX_TRANSACTION_ATTEMPTS || !isTransactionConflict(error)) throw error;
        await pause(attempt);
      }
    }
  };
  return new Proxy(client, {
    get(target, property) {
      if (property === '$transaction') return retrying;
      // Read from and bind to the real client: its methods may use private
      // class state that a Proxy receiver cannot reach.
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
