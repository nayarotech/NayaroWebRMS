import { applyPendingMigrations } from '@nayaro/database';
import { loadEnvironment, resolveDatabaseUrl } from './env';

loadEnvironment();
const report = await applyPendingMigrations({ databaseUrl: resolveDatabaseUrl() });
console.log(
  report.applied.length === 0
    ? 'Database is up to date.'
    : `Applied ${String(report.applied.length)} migration(s):\n  ${report.applied.join('\n  ')}`,
);
