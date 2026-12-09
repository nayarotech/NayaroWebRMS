import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI configuration - development only.
 *
 * The running application never reads this file: the server passes its
 * Postgres URL to `createPrismaClient({ databaseUrl })` explicitly. The CLI
 * (`prisma migrate diff`, `prisma studio`) reads DATABASE_URL, from the
 * environment or the repository's .env.
 */
const packageDir = dirname(fileURLToPath(import.meta.url));
const repoEnv = resolve(packageDir, '..', '..', '.env');
if (!process.env['DATABASE_URL'] && existsSync(repoEnv)) process.loadEnvFile(repoEnv);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'] ?? 'postgresql://localhost:5432/nayaro',
  },
});
