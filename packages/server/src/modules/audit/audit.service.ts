import type { NayaroPrismaClient } from '@nayaro/database';
import type { Request } from 'express';
import { z } from 'zod';
import type { Logger } from '../../utils/logger';
import { clientAddress } from '../../utils/clientAddress';
import { buildXlsx } from '../../utils/xlsx';

export type AuditAction =
  | 'AUTH_LOGIN'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOGOUT'
  | 'AUTH_PASSWORD_CHANGED'
  | 'TENANT_REGISTERED'
  | 'PLATFORM_ACCOUNT_CHANGED'
  | 'SUPPORT_VIEW_STARTED'
  | 'STAFF_CREATED'
  | 'STAFF_UPDATED'
  | 'STAFF_PASSWORD_RESET'
  | 'SETTINGS_RESTAURANT_UPDATED'
  | 'SETTINGS_FINANCIAL_UPDATED'
  | 'SETTINGS_OPERATIONAL_UPDATED'
  | 'INVOICE_VOIDED'
  | 'ORDER_VOIDED'
  | 'PAYMENT_REFUNDED'
  | 'DATA_EXPORTED'
  | 'CREDIT_NOTE_ISSUED'
  | 'INVOICE_PRINTED'
  | 'CBMS_SETTINGS_UPDATED'
  | 'BACKUP_DOWNLOADED';

export interface AuditEntry {
  readonly restaurantId: string;
  readonly staffId?: string | null;
  readonly action: AuditAction;
  readonly summary: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly metadata?: Record<string, string | number | boolean | null>;
  readonly ipAddress?: string | null;
}

type AuditWriter = Pick<NayaroPrismaClient, 'auditLog'>;

/**
 * Writes one audit row. A failed audit write is logged but never fails the
 * operation it describes: the business action has already committed, and
 * reporting it as failed would invite a duplicate retry.
 */
export async function recordAudit(
  prisma: AuditWriter,
  entry: AuditEntry,
  logger?: Logger,
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        restaurantId: entry.restaurantId,
        staffId: entry.staffId ?? null,
        action: entry.action,
        summary: entry.summary.slice(0, 500),
        entityType: entry.entityType ?? null,
        entityId: entry.entityId ?? null,
        metadata: entry.metadata === undefined ? null : JSON.stringify(entry.metadata),
        ipAddress: entry.ipAddress ?? null,
      },
    });
  } catch (error: unknown) {
    logger?.error(`Could not record audit event ${entry.action}`, error);
  }
}

/** Audit entry for the authenticated caller of a request. */
export function auditFromRequest(
  prisma: AuditWriter,
  req: Request,
  entry: Omit<AuditEntry, 'restaurantId' | 'staffId' | 'ipAddress'>,
  logger?: Logger,
): Promise<void> {
  if (!req.auth) return Promise.resolve();
  return recordAudit(
    prisma,
    {
      ...entry,
      restaurantId: req.auth.staff.restaurantId,
      staffId: req.auth.staff.id,
      ipAddress: clientAddress(req),
    },
    logger,
  );
}

const listQuerySchema = z.object({
  action: z.string().trim().max(64).optional(),
  before: z.string().trim().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function listAuditLog(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawQuery: unknown,
) {
  const query = listQuerySchema.parse(rawQuery);
  const rows = await prisma.auditLog.findMany({
    where: {
      restaurantId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.before ? { createdAt: { lt: new Date(query.before) } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: query.limit + 1,
    select: {
      id: true,
      action: true,
      summary: true,
      entityType: true,
      entityId: true,
      ipAddress: true,
      createdAt: true,
      staff: { select: { name: true, username: true, role: true } },
    },
  });
  const hasMore = rows.length > query.limit;
  const entries = rows.slice(0, query.limit).map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  }));
  return { entries, hasMore };
}

const exportQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * The audit trail for a date range (Nepal time) as an Excel workbook, for
 * IRD's "audit trail report". Every row, oldest first; nothing is filtered.
 */
export async function auditLogXlsx(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawQuery: unknown,
): Promise<{ filename: string; body: Buffer }> {
  const { from, to } = exportQuerySchema.parse(rawQuery);
  // Nepal is UTC+05:45 all year.
  const start = new Date(`${from}T00:00:00+05:45`);
  const end = new Date(`${to}T23:59:59.999+05:45`);
  const rows = await prisma.auditLog.findMany({
    where: { restaurantId, createdAt: { gte: start, lte: end } },
    orderBy: { createdAt: 'asc' },
    take: 50_000,
    select: {
      createdAt: true,
      action: true,
      summary: true,
      entityType: true,
      entityId: true,
      metadata: true,
      ipAddress: true,
      staff: { select: { name: true, username: true, role: true } },
    },
  });
  const when = (d: Date): string => d.toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', hour12: false });
  return {
    filename: `audit-trail_${from}_${to}.xlsx`,
    body: buildXlsx([
      {
        name: 'Audit Trail',
        header: ['Date & time (NPT)', 'User', 'Username', 'Role', 'Action', 'Summary', 'Record type', 'Record id', 'Details', 'IP address'],
        widths: [20, 18, 14, 10, 24, 48, 14, 28, 40, 16],
        rows: rows.map((r) => [
          when(r.createdAt),
          r.staff?.name ?? '',
          r.staff?.username ?? '',
          r.staff?.role ?? '',
          r.action,
          r.summary,
          r.entityType ?? '',
          r.entityId ?? '',
          r.metadata ?? '',
          r.ipAddress ?? '',
        ]),
      },
    ]),
  };
}
