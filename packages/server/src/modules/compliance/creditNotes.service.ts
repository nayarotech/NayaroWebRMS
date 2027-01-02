import type { NayaroPrismaClient } from '@nayaro/database';
import type { CreditNoteDto } from '@nayaro/shared';
import { z } from 'zod';
import { ApiError } from '../../utils/apiError';
import { resolveBusinessDate } from '../../utils/businessDate';
import { correctionSchema } from '../../utils/correction';
import {
  bsDateOfInstant,
  formatNepaliFiscalYear,
  resolveNepaliFiscalYear,
} from '../../utils/nepaliCalendar';
import { creditNoteDocumentNumber, invoiceDocumentNumber, taxBreakdown } from './documents';

type Tx = Parameters<Parameters<NayaroPrismaClient['$transaction']>[0]>[0];

/**
 * Credit notes: IRD's sales return.
 *
 * An issued, SETTLED tax invoice is never edited or deleted. When the sale has
 * to be undone - the wrong table was billed, the guest returned the food - a
 * credit note is issued against it. It has its own number series per fiscal
 * year, names the invoice it returns and why, and copies that invoice's
 * amounts (a full return: partial returns are not offered).
 *
 * An UNPAID bill is corrected by voiding it instead, which reopens the order.
 * Where the restaurant is connected to CBMS, IRD already holds that bill, so
 * the void also issues a credit note (see `issueCreditNoteInTx`, called from
 * billing.service voidInvoice).
 *
 * Returning the money is a separate act (a payment refund): the credit note is
 * the tax document, the refund is the cash.
 */

export async function issueCreditNoteInTx(
  tx: Tx,
  restaurantId: string,
  staffId: string,
  invoiceId: string,
  reason: string,
): Promise<string> {
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, restaurantId },
    select: {
      id: true,
      subtotalPaisa: true,
      discountPaisa: true,
      serviceChargePaisa: true,
      vatRateBp: true,
      vatPaisa: true,
      vatIncludedPaisa: true,
      roundingAdjustmentPaisa: true,
      grandTotalPaisa: true,
      creditNote: { select: { id: true } },
      restaurant: { select: { settings: { select: { businessDayStartsAtMinutes: true, timezone: true } } } },
    },
  });
  if (!invoice) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'That bill no longer exists.');
  if (invoice.creditNote) {
    throw new ApiError(409, 'CREDIT_NOTE_EXISTS', 'A credit note has already been issued for this bill.');
  }

  const settings = invoice.restaurant.settings;
  const now = new Date();
  const businessDate = resolveBusinessDate(
    now,
    settings?.businessDayStartsAtMinutes ?? 240,
    settings?.timezone ?? 'Asia/Kathmandu',
  );
  const fiscalYearStartBsYear = resolveNepaliFiscalYear(businessDate);
  const counterName = `CREDIT_NOTE:${String(fiscalYearStartBsYear)}`;
  const counter = await tx.restaurantCounter.upsert({
    where: { restaurantId_name: { restaurantId, name: counterName } },
    create: { restaurantId, name: counterName, nextValue: 2 },
    update: { nextValue: { increment: 1 } },
    select: { nextValue: true },
  });
  const t = taxBreakdown(invoice);
  const note = await tx.creditNote.create({
    data: {
      restaurantId,
      invoiceId,
      creditNoteNumber: counter.nextValue - 1,
      fiscalYearStartBsYear,
      issuedAt: now,
      businessDate,
      issuedByStaffId: staffId,
      reason,
      taxablePaisa: t.taxablePaisa,
      vatPaisa: t.vatPaisa,
      exemptPaisa: t.exemptPaisa,
      grandTotalPaisa: t.totalPaisa,
    },
    select: { id: true },
  });
  return note.id;
}

/** Issues a credit note against a settled invoice. */
export async function issueCreditNote(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  staffId: string,
  invoiceId: string,
  rawInput: unknown,
): Promise<CreditNoteDto> {
  const input = correctionSchema.parse(rawInput);
  const id = await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findFirst({
      where: { id: invoiceId, restaurantId },
      select: { status: true, order: { select: { status: true } } },
    });
    if (!invoice) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'That bill no longer exists.');
    if (invoice.status !== 'ACTIVE') {
      throw new ApiError(409, 'INVOICE_ALREADY_VOID', 'This bill was voided, so there is nothing to return.');
    }
    if (invoice.order.status !== 'PAID') {
      throw new ApiError(
        409,
        'INVOICE_NOT_SETTLED',
        'This bill has not been settled. Void it instead: that reopens the order for correction.',
      );
    }
    return issueCreditNoteInTx(tx, restaurantId, staffId, invoiceId, input.reason);
  });
  return getCreditNote(prisma, restaurantId, id);
}

const CREDIT_NOTE_SELECT = {
  id: true,
  creditNoteNumber: true,
  fiscalYearStartBsYear: true,
  issuedAt: true,
  businessDate: true,
  reason: true,
  taxablePaisa: true,
  vatPaisa: true,
  exemptPaisa: true,
  grandTotalPaisa: true,
  cbmsSyncedAt: true,
  cbmsLastError: true,
  issuedByStaff: { select: { id: true, name: true } },
  invoice: {
    select: {
      id: true,
      invoiceType: true,
      invoiceNumber: true,
      fiscalYearStartBsYear: true,
      issuedAt: true,
      sellerName: true,
      sellerAddress: true,
      sellerPan: true,
      buyerName: true,
      buyerPan: true,
      buyerAddress: true,
      discountPaisa: true,
      serviceChargePaisa: true,
      vatRateBp: true,
      roundingAdjustmentPaisa: true,
      lines: {
        orderBy: { lineNumber: 'asc' },
        select: { lineNumber: true, description: true, quantity: true, unitPricePaisa: true, lineTotalPaisa: true },
      },
    },
  },
} as const;

type CreditNoteRow = NonNullable<Awaited<ReturnType<typeof loadRow>>>;

function loadRow(prisma: NayaroPrismaClient, restaurantId: string, id: string) {
  return prisma.creditNote.findFirst({ where: { id, restaurantId }, select: CREDIT_NOTE_SELECT });
}

function toDto(row: CreditNoteRow): CreditNoteDto {
  const inv = row.invoice;
  return {
    id: row.id,
    creditNoteNumber: row.creditNoteNumber,
    documentNumber: creditNoteDocumentNumber(row.creditNoteNumber),
    fiscalYearStartBsYear: row.fiscalYearStartBsYear,
    fiscalYearLabel: formatNepaliFiscalYear(row.fiscalYearStartBsYear),
    issuedAt: row.issuedAt.toISOString(),
    issuedDateBs: bsDateOfInstant(row.issuedAt),
    businessDate: row.businessDate,
    reason: row.reason,
    issuedBy: row.issuedByStaff,
    invoice: {
      id: inv.id,
      documentNumber: invoiceDocumentNumber(inv.invoiceType, inv.invoiceNumber),
      fiscalYearLabel: formatNepaliFiscalYear(inv.fiscalYearStartBsYear),
      issuedAt: inv.issuedAt.toISOString(),
      issuedDateBs: bsDateOfInstant(inv.issuedAt),
    },
    seller: { name: inv.sellerName, address: inv.sellerAddress, pan: inv.sellerPan },
    buyer: { name: inv.buyerName, pan: inv.buyerPan, address: inv.buyerAddress },
    lines: inv.lines,
    discountPaisa: inv.discountPaisa,
    serviceChargePaisa: inv.serviceChargePaisa,
    vatRateBp: inv.vatRateBp,
    taxablePaisa: row.taxablePaisa,
    vatPaisa: row.vatPaisa,
    exemptPaisa: row.exemptPaisa,
    roundingAdjustmentPaisa: inv.roundingAdjustmentPaisa,
    grandTotalPaisa: row.grandTotalPaisa,
    cbms: { syncedAt: row.cbmsSyncedAt?.toISOString() ?? null, lastError: row.cbmsLastError },
  };
}

export async function getCreditNote(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  id: string,
): Promise<CreditNoteDto> {
  const row = await loadRow(prisma, restaurantId, id);
  if (!row) throw new ApiError(404, 'CREDIT_NOTE_NOT_FOUND', 'That credit note does not exist.');
  return toDto(row);
}

const listQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function listCreditNotes(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawQuery: unknown,
): Promise<{ creditNotes: CreditNoteDto[] }> {
  const q = listQuery.parse(rawQuery);
  const rows = await prisma.creditNote.findMany({
    where: {
      restaurantId,
      ...(q.from || q.to
        ? { businessDate: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } }
        : {}),
    },
    orderBy: { issuedAt: 'desc' },
    take: 500,
    select: CREDIT_NOTE_SELECT,
  });
  return { creditNotes: rows.map(toDto) };
}
