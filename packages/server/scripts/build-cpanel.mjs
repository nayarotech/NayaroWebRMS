// Builds a self-contained API package for cPanel ("Setup Node.js App").
//
//   npm run build:cpanel
//
// Output: packages/server/cpanel/nayaro-api-cpanel.zip, containing
//   app.js           the startup file cPanel runs (CommonJS, loads the bundle)
//   dist/server.mjs  the whole API - server, database layer, shared contracts
//   package.json     only the runtime packages; cPanel's "Run NPM Install" fetches them
//   .env.example, README.txt
//
// Everything written in this repository is bundled. Third-party packages stay
// external so npm installs them on the server itself.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(serverDir, '..', '..');
const outDir = join(serverDir, 'cpanel');
const stageDir = join(outDir, 'nayaro-api');
const zipPath = join(outDir, 'nayaro-api-cpanel.zip');

const EXTERNAL = [
  '@prisma/adapter-pg',
  '@prisma/client',
  'bikram-sambat',
  'cors',
  'express',
  'pg',
  'socket.io',
  'zod',
];

/** Version npm installed for a workspace, read from node_modules (some packages hide package.json from require). */
function installedVersion(name) {
  for (const base of [serverDir, join(repoRoot, 'packages', 'database'), repoRoot]) {
    const manifest = join(base, 'node_modules', name, 'package.json');
    if (existsSync(manifest)) return JSON.parse(readFileSync(manifest, 'utf8')).version;
  }
  throw new Error(`Cannot find the installed version of ${name}. Run npm install first.`);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(stageDir, 'dist'), { recursive: true });

await build({
  entryPoints: [join(serverDir, 'scripts', 'start.ts')],
  outfile: join(stageDir, 'dist', 'server.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: EXTERNAL,
  logLevel: 'warning',
});

const engines = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).engines;
const dependencies = Object.fromEntries(EXTERNAL.map((name) => [name, installedVersion(name)]));
writeFileSync(
  join(stageDir, 'package.json'),
  `${JSON.stringify(
    {
      name: 'nayaro-rms-api',
      version: '0.1.0',
      private: true,
      description: 'Nayaro RMS Cloud API (bundled for cPanel).',
      main: 'app.js',
      engines,
      scripts: { start: 'node app.js' },
      dependencies,
    },
    null,
    2,
  )}\n`,
);

writeFileSync(
  join(stageDir, 'app.js'),
  `// cPanel "Application startup file". Passenger loads this CommonJS file,
// which starts the bundled ES-module server.
import('./dist/server.mjs').catch((error) => {
  console.error('Nayaro API failed to start:', error);
  process.exit(1);
});
`,
);

writeFileSync(
  join(stageDir, '.env.example'),
  `# Copy to .env (or set these in cPanel > Setup Node.js App > Environment variables).
NODE_ENV=production

# PostgreSQL connection (required). For a cPanel database:
#   postgresql://<cpanel-user>_<dbuser>:<password>@localhost:5432/<cpanel-user>_<dbname>
# URL-encode special characters in the password (@ -> %40, # -> %23, / -> %2F).
DATABASE_URL=postgresql://user:password@localhost:5432/database

# Most database connections this app opens. Keep it low on shared hosting.
DATABASE_POOL_SIZE=3

# Fewer Node worker threads: shared hosting counts threads against its process limit.
UV_THREADPOOL_SIZE=2

# Comma-separated web app origin(s) allowed to call this API. Required in production.
WEB_ORIGINS=https://rms.nayaro.tech

# cPanel sits behind a proxy: trust one hop so rate limits see real client IPs.
TRUST_PROXY=1

# Email for sign-up verification codes (Resend). Without it, sign-up is refused.
# RESEND_API_KEY=
# EMAIL_FROM=Nayaro RMS <noreply@nayaro.tech>

# Quote / demo requests forwarded to the central Nayaro inbox.
# NAYARO_HUB_URL=
# NAYARO_HUB_KEY=

# PORT is set by cPanel automatically; do not set it.
`,
);

writeFileSync(
  join(stageDir, 'README.txt'),
  `Nayaro RMS API - cPanel deployment (PostgreSQL)
===============================================

1. Database: cPanel > PostgreSQL Databases
     - Create a database        (e.g. nayaro   -> becomes <cpaneluser>_nayaro)
     - Create a user + password (e.g. api      -> becomes <cpaneluser>_api)
     - "Add User to Database" so the user has all privileges on it.

2. Upload this zip with File Manager (e.g. into /home/<user>/nayaro-api) and extract it.
   Updating an existing app: extract over the old files. Nothing in this folder holds data;
   all data lives in PostgreSQL.

3. cPanel > Setup Node.js App > Create Application (or edit the existing one):
     Node.js version:          22 or newer (required)
     Application mode:         Production
     Application root:         nayaro-api
     Application URL:          api-rms.nayaro.tech
     Application startup file: app.js

4. Environment variables (see .env.example), at least:
     NODE_ENV=production
     DATABASE_URL=postgresql://<cpaneluser>_api:<password>@localhost:5432/<cpaneluser>_nayaro
     WEB_ORIGINS=https://rms.nayaro.tech
     TRUST_PROXY=1
     DATABASE_POOL_SIZE=3
     UV_THREADPOOL_SIZE=2
   (Or copy .env.example to .env and edit it.)

5. Click "Run NPM Install", then "Restart".
   The first start creates all tables (migrations run automatically).

6. Check https://api-rms.nayaro.tech/health  -> {"status":"ok","database":"connected",...}

Troubleshooting (see the app's stderr.log):
  - "DATABASE_URL must be set"        -> the variable is missing or not a postgresql:// URL.
  - "password authentication failed"  -> wrong user/password, or the user was not added to the database.
  - "permission denied for schema public" -> ask the host to run:
        GRANT ALL ON SCHEMA public TO <cpaneluser>_api;
  - Special characters in the password must be URL-encoded inside DATABASE_URL.

API routes have no /api prefix. Build the web app with VITE_API_URL=https://api-rms.nayaro.tech
`,
);

execFileSync('zip', ['-rqX', zipPath, '.', '-x', '.DS_Store'], { cwd: stageDir });
console.log(`Built ${zipPath}`);
console.log('Runtime packages:', Object.entries(dependencies).map(([n, v]) => `${n}@${v}`).join(', '));
