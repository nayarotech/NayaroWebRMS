/**
 * Standalone proof that the Nayaro RMS database layer works, independent of
 * Express and the web app.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... npm run db:verify --workspace @nayaro/database
 */
import {
  applyPendingMigrations,
  assertDatabaseIntegrity,
  createPrismaClient,
  isPostgresUrl,
} from '../src/index';

async function main(): Promise<void> {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl || !isPostgresUrl(databaseUrl)) {
    throw new Error('Set DATABASE_URL to a postgresql:// connection URL.');
  }

  console.log('Nayaro RMS - database verification');
  console.log('  runtime      :', `node ${process.versions.node}`);

  const report = await applyPendingMigrations({ databaseUrl });
  console.log('  applied      :', report.applied.length ? report.applied.join(', ') : '(none)');
  console.log('  already done :', report.skipped.length ? report.skipped.join(', ') : '(none)');

  const prisma = createPrismaClient({ databaseUrl });
  try {
    await assertDatabaseIntegrity(prisma);
    const versionRows = await prisma.$queryRaw<{ version: string }[]>`SELECT version() AS version`;
    console.log('  postgres     :', versionRows[0]?.version ?? 'unknown');
    console.log('  constraints  :', 'ok');
  } finally {
    await prisma.$disconnect();
  }

  console.log('DATABASE OK');
}

main().catch((error: unknown) => {
  console.error('DATABASE FAILED:', error);
  process.exitCode = 1;
});
