import { z } from 'zod';

export const DEFAULT_SERVER_HOST = '0.0.0.0';
export const DEFAULT_SERVER_PORT = 4000;

/**
 * Explicit server configuration. The package itself never reads the
 * environment; scripts/start.ts maps environment variables onto this, so tests
 * can start a server with exactly the configuration they need.
 */
const serverConfigSchema = z.object({
  host: z.string().min(1).default(DEFAULT_SERVER_HOST),
  port: z.int().min(0).max(65535).default(DEFAULT_SERVER_PORT),
  /** Postgres connection URL (postgres:// or postgresql://). */
  databaseUrl: z.string().regex(/^postgres(?:ql)?:\/\//i, 'must be a postgres:// URL'),
  /** Most database connections this process opens. */
  databasePoolSize: z.int().min(1).max(100).default(5),
  /** Public mount point; standalone deployments keep their existing root routes. */
  apiBasePath: z
    .string()
    .regex(/^(?:\/[a-zA-Z0-9_-]+)*$/)
    .default(''),
  /** Browser origins allowed to call the API, e.g. https://app.nayaro.tech */
  webOrigins: z.array(z.string().min(1)).default([]),
  trustProxy: z.union([z.boolean(), z.number(), z.string()]).default(false),
  hsts: z.boolean().default(false),
  apiRequestsPerMinute: z.int().min(1).default(600),
  registrationsPerHour: z.int().min(1).default(5),
  /** One-step sign-up without email verification. Tests and the demo seed only. */
  allowDirectRegistration: z.boolean().default(false),
  silent: z.boolean().default(false),
  /** Encrypts restaurants' IRD CBMS passwords. Without it only the CBMS test server can be used. */
  cbmsSecretKey: z.string().min(16).nullable().default(null),
  /** IRD CBMS API host. Tests point this at a fake. */
  cbmsBaseUrl: z.string().url().nullable().default(null),
});

export type ServerConfigInput = z.input<typeof serverConfigSchema>;

export type ResolvedServerConfig = z.output<typeof serverConfigSchema> & {
  readonly baseUrl: string;
};

export function resolveServerConfig(input: ServerConfigInput): ResolvedServerConfig {
  const parsed = serverConfigSchema.parse(input);
  const localHost = parsed.host === '0.0.0.0' || parsed.host === '::' ? '127.0.0.1' : parsed.host;
  return { ...parsed, baseUrl: `http://${localHost}:${String(parsed.port)}` };
}
