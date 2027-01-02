import type { NayaroPrismaClient } from '@nayaro/database';
import type { CbmsSettingsDto } from '@nayaro/shared';
import { z } from 'zod';
import { ApiError } from '../../utils/apiError';
import type { Logger } from '../../utils/logger';
import { bsDateOfInstant, formatCbmsFiscalYear } from '../../utils/nepaliCalendar';
import {
  CBMS_DEFAULT_BASE_URL,
  CBMS_TEST_ACCOUNT,
  postToCbms,
  rupees,
  type CbmsBillPayload,
  type CbmsBillReturnPayload,
  type CbmsResult,
  type FetchLike,
} from './cbms.client';
import { decryptSecret, encryptSecret } from './cbms.crypto';
import { creditNoteDocumentNumber, invoiceDocumentNumber, taxBreakdown } from './documents';

/**
 * CBMS sync: every tax invoice and credit note a connected restaurant issues
 * is posted to IRD's Central Billing Monitoring System.
 *
 * NEVER IN THE WAY OF A SALE. Sync runs after the document has committed and
 * is fire-and-forget from the request; a slow or unreachable IRD server must
 * not stop a cashier handing over a bill. What fails is retried by the sweep
 * (see `sweepCbms`), and the sales register shows each document's sync state,
 * so nothing is silently lost.
 *
 * Bills issued before CBMS was switched on are never back-filled
 * (`CbmsSettings.enabledAt`).
 */
export interface CbmsRuntime {
  /** Encrypts stored taxpayer passwords. Null: LIVE cannot be configured. */
  readonly secretKey: string | null;
  readonly baseUrl: string;
  readonly fetchImpl?: FetchLike;
  readonly logger: Logger;
}

export function createCbmsRuntime(input: {
  secretKey?: string | null;
  baseUrl?: string | null;
  fetchImpl?: FetchLike;
  logger: Logger;
}): CbmsRuntime {
  return {
    secretKey: input.secretKey && input.secretKey.length > 0 ? input.secretKey : null,
    baseUrl: input.baseUrl && input.baseUrl.length > 0 ? input.baseUrl : CBMS_DEFAULT_BASE_URL,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    logger: input.logger,
  };
}

/** A bill posted within this long of issue is reported to IRD as real-time. */
const REALTIME_WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 60;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const saveSchema = z
  .object({
    enabled: z.boolean(),
    environment: z.enum(['TEST', 'LIVE']),
    username: z.string().trim().max(100).optional(),
    password: z.string().max(200).optional(),
    sellerPan: z
      .string()
      .trim()
      .regex(/^\d{9}$/, 'A PAN is 9 digits.')
      .optional(),
  })
  .strict();

async function liveAllowed(prisma: NayaroPrismaClient, restaurantId: string): Promise<boolean> {
  const activation = await prisma.complianceActivation.findUnique({
    where: { restaurantId_kind: { restaurantId, kind: 'CBMS' } },
    select: { status: true },
  });
  return activation?.status === 'ACTIVE';
}

export async function getCbmsSettings(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  restaurantId: string,
): Promise<CbmsSettingsDto> {
  const [row, restaurant, allowed] = await Promise.all([
    prisma.cbmsSettings.findUnique({ where: { restaurantId } }),
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { panNumber: true } }),
    liveAllowed(prisma, restaurantId),
  ]);
  const since = row?.enabled && row.enabledAt ? row.enabledAt : null;
  const [pendingInvoices, pendingCreditNotes, lastFailed] = since
    ? await Promise.all([
        prisma.invoice.count({ where: { restaurantId, cbmsSyncedAt: null, issuedAt: { gte: since } } }),
        prisma.creditNote.count({ where: { restaurantId, cbmsSyncedAt: null, issuedAt: { gte: since } } }),
        prisma.invoice.findFirst({
          where: { restaurantId, cbmsSyncedAt: null, cbmsLastError: { not: null }, issuedAt: { gte: since } },
          orderBy: { cbmsLastAttemptAt: 'desc' },
          select: { cbmsLastError: true },
        }),
      ])
    : [0, 0, null];
  return {
    enabled: row?.enabled ?? false,
    environment: row?.environment === 'LIVE' ? 'LIVE' : 'TEST',
    username: row?.username ?? null,
    sellerPan: row?.sellerPan ?? null,
    hasPassword: (row?.passwordCipher ?? '').length > 0,
    enabledAt: row?.enabledAt?.toISOString() ?? null,
    liveAllowed: allowed,
    secretConfigured: runtime.secretKey !== null,
    restaurantPan: restaurant.panNumber,
    queue: { pendingInvoices, pendingCreditNotes, lastError: lastFailed?.cbmsLastError ?? null },
  };
}

export async function saveCbmsSettings(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  restaurantId: string,
  staffId: string,
  rawInput: unknown,
): Promise<CbmsSettingsDto> {
  const input = saveSchema.parse(rawInput);
  const existing = await prisma.cbmsSettings.findUnique({ where: { restaurantId } });

  let username: string;
  let passwordCipher: string;
  let sellerPan: string;

  if (input.environment === 'TEST') {
    // IRD's public test account. Nothing secret is stored for it.
    username = CBMS_TEST_ACCOUNT.username;
    passwordCipher = '';
    sellerPan = CBMS_TEST_ACCOUNT.sellerPan;
  } else {
    if (!(await liveAllowed(prisma, restaurantId))) {
      throw new ApiError(
        409,
        'CBMS_LIVE_NOT_ACTIVATED',
        'Live CBMS is not activated for this restaurant yet. It is switched on once IRD has approved Nayaro RMS and your own user permission.',
      );
    }
    if (runtime.secretKey === null) {
      throw new ApiError(
        503,
        'CBMS_SECRET_MISSING',
        'The server is not configured to store CBMS passwords (CBMS_SECRET_KEY). Contact Nayaro support.',
      );
    }
    const keepPassword =
      existing?.environment === 'LIVE' && existing.passwordCipher.length > 0 && !input.password;
    if (!input.username || !input.sellerPan || (!input.password && !keepPassword)) {
      throw new ApiError(
        400,
        'CBMS_CREDENTIALS_REQUIRED',
        'Enter your IRD taxpayer portal username, password and PAN.',
      );
    }
    username = input.username;
    sellerPan = input.sellerPan;
    passwordCipher = input.password
      ? encryptSecret(input.password, runtime.secretKey)
      : (existing?.passwordCipher ?? '');
  }

  // A fresh start whenever sync is switched on or moved between ledgers.
  const restart =
    input.enabled && (!existing?.enabled || existing.environment !== input.environment);
  const enabledAt = input.enabled ? (restart ? new Date() : (existing?.enabledAt ?? new Date())) : null;

  await prisma.cbmsSettings.upsert({
    where: { restaurantId },
    create: {
      restaurantId,
      enabled: input.enabled,
      environment: input.environment,
      username,
      passwordCipher,
      sellerPan,
      enabledAt,
      updatedByStaffId: staffId,
    },
    update: {
      enabled: input.enabled,
      environment: input.environment,
      username,
      passwordCipher,
      sellerPan,
      enabledAt,
      updatedByStaffId: staffId,
    },
  });
  return getCbmsSettings(prisma, runtime, restaurantId);
}

interface Credentials {
  readonly username: string;
  readonly password: string;
  readonly sellerPan: string;
  readonly enabledAt: Date;
}

async function activeCredentials(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  restaurantId: string,
): Promise<Credentials | null> {
  const row = await prisma.cbmsSettings.findUnique({ where: { restaurantId } });
  if (!row?.enabled || !row.enabledAt) return null;
  if (row.environment !== 'LIVE') {
    return { ...CBMS_TEST_ACCOUNT, enabledAt: row.enabledAt };
  }
  if (runtime.secretKey === null || row.passwordCipher.length === 0) return null;
  if (!(await liveAllowed(prisma, restaurantId))) return null;
  try {
    return {
      username: row.username,
      password: decryptSecret(row.passwordCipher, runtime.secretKey),
      sellerPan: row.sellerPan,
      enabledAt: row.enabledAt,
    };
  } catch {
    runtime.logger.error(`CBMS password for restaurant ${restaurantId} could not be decrypted`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

const INVOICE_FOR_CBMS = {
  id: true,
  restaurantId: true,
  invoiceType: true,
  invoiceNumber: true,
  fiscalYearStartBsYear: true,
  issuedAt: true,
  buyerName: true,
  buyerPan: true,
  subtotalPaisa: true,
  discountPaisa: true,
  serviceChargePaisa: true,
  vatRateBp: true,
  vatPaisa: true,
  vatIncludedPaisa: true,
  roundingAdjustmentPaisa: true,
  grandTotalPaisa: true,
  cbmsSyncedAt: true,
  cbmsAttempts: true,
} as const;

type InvoiceForCbms = {
  id: string;
  restaurantId: string;
  invoiceType: string;
  invoiceNumber: number;
  fiscalYearStartBsYear: number;
  issuedAt: Date;
  buyerName: string | null;
  buyerPan: string | null;
  subtotalPaisa: number;
  discountPaisa: number;
  serviceChargePaisa: number;
  vatRateBp: number;
  vatPaisa: number;
  vatIncludedPaisa: number;
  roundingAdjustmentPaisa: number;
  grandTotalPaisa: number;
};

function amounts(invoice: InvoiceForCbms) {
  const t = taxBreakdown(invoice);
  return {
    total_sales: rupees(t.totalPaisa),
    taxable_sales_vat: rupees(t.taxablePaisa),
    vat: rupees(t.vatPaisa),
    excisable_amount: 0,
    excise: 0,
    taxable_sales_hst: 0,
    hst: 0,
    amount_for_esf: 0,
    esf: 0,
    export_sales: 0,
    tax_exempted_sales: rupees(t.exemptPaisa),
  };
}

export function buildBillPayload(
  invoice: InvoiceForCbms,
  credentials: Omit<Credentials, 'enabledAt'>,
  now: Date,
): CbmsBillPayload {
  return {
    username: credentials.username,
    password: credentials.password,
    seller_pan: credentials.sellerPan,
    buyer_pan: invoice.buyerPan ?? '',
    buyer_name: invoice.buyerName ?? '',
    fiscal_year: formatCbmsFiscalYear(invoice.fiscalYearStartBsYear),
    invoice_number: invoiceDocumentNumber(invoice.invoiceType, invoice.invoiceNumber),
    invoice_date: bsDateOfInstant(invoice.issuedAt) ?? '',
    ...amounts(invoice),
    isrealtime: now.getTime() - invoice.issuedAt.getTime() <= REALTIME_WINDOW_MS,
    datetimeClient: now.toISOString(),
  };
}

export function buildBillReturnPayload(
  creditNote: { creditNoteNumber: number; issuedAt: Date; reason: string },
  invoice: InvoiceForCbms,
  credentials: Omit<Credentials, 'enabledAt'>,
  now: Date,
): CbmsBillReturnPayload {
  return {
    username: credentials.username,
    password: credentials.password,
    seller_pan: credentials.sellerPan,
    buyer_pan: invoice.buyerPan ?? '',
    buyer_name: invoice.buyerName ?? '',
    // The original bill's year: CBMS finds the bill by year and number.
    fiscal_year: formatCbmsFiscalYear(invoice.fiscalYearStartBsYear),
    ref_invoice_number: invoiceDocumentNumber(invoice.invoiceType, invoice.invoiceNumber),
    credit_note_number: creditNoteDocumentNumber(creditNote.creditNoteNumber),
    credit_note_date: bsDateOfInstant(creditNote.issuedAt) ?? '',
    reason_for_return: creditNote.reason.slice(0, 250),
    ...amounts(invoice),
    isrealtime: now.getTime() - creditNote.issuedAt.getTime() <= REALTIME_WINDOW_MS,
    datetimeClient: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

export type SyncOutcome = 'SYNCED' | 'FAILED' | 'SKIPPED';

/** Posts one invoice. Safe to call twice: CBMS 101 (already exists) counts as done. */
export async function syncInvoice(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  invoiceId: string,
  now = new Date(),
): Promise<SyncOutcome> {
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: INVOICE_FOR_CBMS });
  if (!invoice || invoice.cbmsSyncedAt) return 'SKIPPED';
  const credentials = await activeCredentials(prisma, runtime, invoice.restaurantId);
  if (!credentials || invoice.issuedAt < credentials.enabledAt) return 'SKIPPED';

  const payload = buildBillPayload(invoice, credentials, now);
  const result = await postToCbms(runtime.baseUrl, 'api/bill', payload, runtime.fetchImpl);
  const accepted = result.ok || result.code === 101;
  await prisma.invoice.update({
    where: { id: invoice.id },
    data: {
      cbmsAttempts: { increment: 1 },
      cbmsLastAttemptAt: now,
      ...(accepted
        ? {
            cbmsSyncedAt: now,
            cbmsReference: String(result.code),
            cbmsRealtime: payload.isrealtime,
            cbmsLastError: null,
          }
        : { cbmsLastError: describe(result) }),
    },
  });
  if (!accepted) runtime.logger.warn(`CBMS bill ${payload.invoice_number} not accepted: ${describe(result)}`);
  return accepted ? 'SYNCED' : 'FAILED';
}

/** Posts one credit note, sending its invoice first if CBMS does not have it yet. */
export async function syncCreditNote(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  creditNoteId: string,
  now = new Date(),
): Promise<SyncOutcome> {
  const note = await prisma.creditNote.findUnique({
    where: { id: creditNoteId },
    select: {
      id: true,
      restaurantId: true,
      creditNoteNumber: true,
      issuedAt: true,
      reason: true,
      cbmsSyncedAt: true,
      invoice: { select: INVOICE_FOR_CBMS },
    },
  });
  if (!note || note.cbmsSyncedAt) return 'SKIPPED';
  const credentials = await activeCredentials(prisma, runtime, note.restaurantId);
  if (!credentials || note.issuedAt < credentials.enabledAt) return 'SKIPPED';

  // A return of a bill issued before CBMS was connected has nothing to
  // refer to in CBMS; it is recorded in the register, not posted.
  if (note.invoice.issuedAt < credentials.enabledAt) return 'SKIPPED';
  if (!note.invoice.cbmsSyncedAt) {
    const first = await syncInvoice(prisma, runtime, note.invoice.id, now);
    if (first !== 'SYNCED') return 'FAILED';
  }

  const payload = buildBillReturnPayload(note, note.invoice, credentials, now);
  const result = await postToCbms(runtime.baseUrl, 'api/billreturn', payload, runtime.fetchImpl);
  await prisma.creditNote.update({
    where: { id: note.id },
    data: {
      cbmsAttempts: { increment: 1 },
      cbmsLastAttemptAt: now,
      ...(result.ok
        ? { cbmsSyncedAt: now, cbmsRealtime: payload.isrealtime, cbmsLastError: null }
        : { cbmsLastError: describe(result) }),
    },
  });
  if (!result.ok) {
    runtime.logger.warn(`CBMS return ${payload.credit_note_number} not accepted: ${describe(result)}`);
  }
  return result.ok ? 'SYNCED' : 'FAILED';
}

/** Fire-and-forget from a request handler. Never throws. */
export function syncInvoiceSoon(prisma: NayaroPrismaClient, runtime: CbmsRuntime, invoiceId: string): void {
  void syncInvoice(prisma, runtime, invoiceId).catch((error: unknown) => {
    runtime.logger.error('CBMS invoice sync crashed', error);
  });
}

export function syncCreditNoteSoon(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  creditNoteId: string,
): void {
  void syncCreditNote(prisma, runtime, creditNoteId).catch((error: unknown) => {
    runtime.logger.error('CBMS credit note sync crashed', error);
  });
}

/**
 * Retries what has not reached CBMS, oldest first, backing off per document
 * (1, 4, 9 ... minutes, at most an hour apart). Restricted to one restaurant
 * when `restaurantId` is given ("Sync now").
 */
export async function sweepCbms(
  prisma: NayaroPrismaClient,
  runtime: CbmsRuntime,
  options: { restaurantId?: string; force?: boolean; limit?: number } = {},
  now = new Date(),
): Promise<{ synced: number; failed: number }> {
  const connected = await prisma.cbmsSettings.findMany({
    where: { enabled: true, enabledAt: { not: null }, ...(options.restaurantId ? { restaurantId: options.restaurantId } : {}) },
    select: { restaurantId: true, enabledAt: true },
  });
  let synced = 0;
  let failed = 0;
  const limit = options.limit ?? 100;
  const due = (attempts: number, last: Date | null): boolean =>
    options.force === true ||
    last === null ||
    now.getTime() - last.getTime() >= Math.min(attempts * attempts, 60) * 60 * 1000;

  for (const { restaurantId, enabledAt } of connected) {
    if (!enabledAt) continue;
    const invoices = await prisma.invoice.findMany({
      where: {
        restaurantId,
        cbmsSyncedAt: null,
        issuedAt: { gte: enabledAt },
        ...(options.force ? {} : { cbmsAttempts: { lt: MAX_ATTEMPTS } }),
      },
      orderBy: { issuedAt: 'asc' },
      take: limit,
      select: { id: true, cbmsAttempts: true, cbmsLastAttemptAt: true },
    });
    for (const inv of invoices) {
      if (!due(inv.cbmsAttempts, inv.cbmsLastAttemptAt)) continue;
      const outcome = await syncInvoice(prisma, runtime, inv.id, now);
      if (outcome === 'SYNCED') synced += 1;
      if (outcome === 'FAILED') failed += 1;
    }
    const notes = await prisma.creditNote.findMany({
      where: {
        restaurantId,
        cbmsSyncedAt: null,
        issuedAt: { gte: enabledAt },
        ...(options.force ? {} : { cbmsAttempts: { lt: MAX_ATTEMPTS } }),
      },
      orderBy: { issuedAt: 'asc' },
      take: limit,
      select: { id: true, cbmsAttempts: true, cbmsLastAttemptAt: true },
    });
    for (const note of notes) {
      if (!due(note.cbmsAttempts, note.cbmsLastAttemptAt)) continue;
      const outcome = await syncCreditNote(prisma, runtime, note.id, now);
      if (outcome === 'SYNCED') synced += 1;
      if (outcome === 'FAILED') failed += 1;
    }
  }
  return { synced, failed };
}

function describe(result: CbmsResult): string {
  return result.code === null ? result.message : `${String(result.code)}: ${result.message}`;
}
