import type { NayaroPrismaClient } from '@nayaro/database';
import type { SalesRegisterResponse, SalesRegisterRow } from '@nayaro/shared';
import { z } from 'zod';
import { ApiError } from '../../utils/apiError';
import { bsDateOfInstant, formatNepaliFiscalYear } from '../../utils/nepaliCalendar';
import { buildXlsx, type Sheet } from '../../utils/xlsx';
import { creditNoteDocumentNumber, invoiceDocumentNumber, taxBreakdown } from './documents';

/**
 * The sales register - what IRD's e-billing procedure calls the
 * "materialized view": every bill and every sales return in a period, with the
 * columns IRD lists (fiscal year, bill no, customer, PAN, date, amount,
 * discount, taxable, tax, total, synced with IRD, printed, active, printed
 * time, entered by, printed by, real-time, payment method).
 *
 * Voided bills are INCLUDED, marked inactive: a number that was issued stays
 * accounted for. Figures come from the frozen documents only.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const querySchema = z.object({
  from: z.string().regex(ISO_DATE, 'from must be YYYY-MM-DD'),
  to: z.string().regex(ISO_DATE, 'to must be YYYY-MM-DD'),
});
const MAX_DAYS = 400;

export async function getSalesRegister(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawQuery: unknown,
): Promise<SalesRegisterResponse> {
  const { from, to } = querySchema.parse(rawQuery);
  if (from > to) throw new ApiError(400, 'BAD_RANGE', 'The start date is after the end date.');
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days > MAX_DAYS) throw new ApiError(400, 'RANGE_TOO_LONG', 'Choose at most about a year at a time.');

  const cbms = await prisma.cbmsSettings.findUnique({
    where: { restaurantId },
    select: { enabled: true, enabledAt: true },
  });
  const since = cbms?.enabled && cbms.enabledAt ? cbms.enabledAt : null;
  const expected = (issuedAt: Date): boolean => since !== null && issuedAt >= since;

  const [invoices, notes] = await Promise.all([
    prisma.invoice.findMany({
      where: { restaurantId, businessDate: { gte: from, lte: to } },
      orderBy: [{ fiscalYearStartBsYear: 'asc' }, { invoiceType: 'asc' }, { invoiceNumber: 'asc' }],
      select: {
        id: true,
        invoiceType: true,
        invoiceNumber: true,
        fiscalYearStartBsYear: true,
        issuedAt: true,
        status: true,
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
        cbmsRealtime: true,
        voidReason: true,
        issuedByStaff: { select: { name: true } },
        prints: {
          orderBy: { copySequence: 'asc' },
          take: 1,
          select: { printedAt: true, printedByStaff: { select: { name: true } } },
        },
        payments: { where: { voidedAt: null }, select: { method: true, reference: true } },
      },
    }),
    prisma.creditNote.findMany({
      where: { restaurantId, businessDate: { gte: from, lte: to } },
      orderBy: [{ fiscalYearStartBsYear: 'asc' }, { creditNoteNumber: 'asc' }],
      select: {
        id: true,
        creditNoteNumber: true,
        fiscalYearStartBsYear: true,
        issuedAt: true,
        reason: true,
        taxablePaisa: true,
        vatPaisa: true,
        exemptPaisa: true,
        grandTotalPaisa: true,
        cbmsSyncedAt: true,
        cbmsRealtime: true,
        issuedByStaff: { select: { name: true } },
        invoice: {
          select: {
            invoiceType: true,
            invoiceNumber: true,
            buyerName: true,
            buyerPan: true,
            subtotalPaisa: true,
            vatIncludedPaisa: true,
            serviceChargePaisa: true,
            discountPaisa: true,
            issuedAt: true,
          },
        },
      },
    }),
  ]);

  const rows: SalesRegisterRow[] = [];
  for (const inv of invoices) {
    const t = taxBreakdown(inv);
    const first = inv.prints[0];
    const methods = [...new Set(inv.payments.map((p) => p.method))];
    rows.push({
      kind: 'INVOICE',
      id: inv.id,
      fiscalYear: formatNepaliFiscalYear(inv.fiscalYearStartBsYear),
      billNo: invoiceDocumentNumber(inv.invoiceType, inv.invoiceNumber),
      refBillNo: null,
      customerName: inv.buyerName ?? '',
      customerPan: inv.buyerPan ?? '',
      billDateBs: bsDateOfInstant(inv.issuedAt) ?? '',
      billDateAd: inv.issuedAt.toISOString(),
      amountPaisa: t.grossPaisa,
      discountPaisa: t.discountPaisa,
      taxablePaisa: t.taxablePaisa,
      vatPaisa: t.vatPaisa,
      exemptPaisa: t.exemptPaisa,
      totalPaisa: t.totalPaisa,
      syncWithIrd: inv.cbmsSyncedAt !== null,
      syncExpected: expected(inv.issuedAt),
      isPrinted: first !== undefined,
      isActive: inv.status === 'ACTIVE',
      printedTime: first?.printedAt.toISOString() ?? null,
      enteredBy: inv.issuedByStaff.name,
      printedBy: first?.printedByStaff.name ?? null,
      isRealtime: inv.cbmsRealtime,
      paymentMethod: methods.length === 0 ? '' : methods.join('+'),
      reason: inv.status === 'VOID' ? inv.voidReason : null,
    });
  }
  for (const note of notes) {
    const inv = note.invoice;
    rows.push({
      kind: 'CREDIT_NOTE',
      id: note.id,
      fiscalYear: formatNepaliFiscalYear(note.fiscalYearStartBsYear),
      billNo: creditNoteDocumentNumber(note.creditNoteNumber),
      refBillNo: invoiceDocumentNumber(inv.invoiceType, inv.invoiceNumber),
      customerName: inv.buyerName ?? '',
      customerPan: inv.buyerPan ?? '',
      billDateBs: bsDateOfInstant(note.issuedAt) ?? '',
      billDateAd: note.issuedAt.toISOString(),
      amountPaisa: inv.subtotalPaisa - inv.vatIncludedPaisa + inv.serviceChargePaisa,
      discountPaisa: inv.discountPaisa,
      taxablePaisa: note.taxablePaisa,
      vatPaisa: note.vatPaisa,
      exemptPaisa: note.exemptPaisa,
      totalPaisa: note.grandTotalPaisa,
      syncWithIrd: note.cbmsSyncedAt !== null,
      syncExpected: expected(note.issuedAt) && expected(note.invoice.issuedAt),
      isPrinted: false,
      isActive: true,
      printedTime: null,
      enteredBy: note.issuedByStaff.name,
      printedBy: null,
      isRealtime: note.cbmsRealtime,
      paymentMethod: '',
      reason: note.reason,
    });
  }

  const active = rows.filter((r) => r.kind === 'INVOICE' && r.isActive);
  const returns = rows.filter((r) => r.kind === 'CREDIT_NOTE');
  const sum = (list: SalesRegisterRow[], key: 'taxablePaisa' | 'vatPaisa' | 'exemptPaisa' | 'totalPaisa') =>
    list.reduce((total, r) => total + r[key], 0);

  return {
    from,
    to,
    rows,
    totals: {
      bills: active.length,
      returns: returns.length,
      taxablePaisa: sum(active, 'taxablePaisa'),
      vatPaisa: sum(active, 'vatPaisa'),
      exemptPaisa: sum(active, 'exemptPaisa'),
      totalPaisa: sum(active, 'totalPaisa'),
      returnTaxablePaisa: sum(returns, 'taxablePaisa'),
      returnVatPaisa: sum(returns, 'vatPaisa'),
      returnTotalPaisa: sum(returns, 'totalPaisa'),
      notSynced: rows.filter((r) => r.syncExpected && !r.syncWithIrd).length,
    },
    cbms: { enabled: since !== null, since: since?.toISOString() ?? null },
  };
}

const rs = (paisa: number): number => Math.round(paisa) / 100;
const yesNo = (value: boolean | null): string => (value === null ? '' : value ? 'Yes' : 'No');
const local = (iso: string | null): string =>
  iso === null
    ? ''
    : new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', hour12: false });

/** The register as an Excel workbook: bills, sales returns, and a summary. */
export async function salesRegisterXlsx(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawQuery: unknown,
): Promise<{ filename: string; body: Buffer }> {
  const register = await getSalesRegister(prisma, restaurantId, rawQuery);
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: { name: true, panNumber: true },
  });

  const bills = register.rows.filter((r) => r.kind === 'INVOICE');
  const returns = register.rows.filter((r) => r.kind === 'CREDIT_NOTE');

  const billSheet: Sheet = {
    name: 'Sales (Materialized View)',
    header: [
      'Fiscal_Year', 'Bill_No', 'Customer_Name', 'Customer_PAN', 'Bill_Date (BS)', 'Bill_Date (AD)',
      'Amount', 'Discount', 'Taxable_Amount', 'Tax_Amount', 'Tax_Exempt_Amount', 'Total_Amount',
      'Sync_With_IRD', 'Is_Bill_Printed', 'Is_Bill_Active', 'Printed_Time', 'Entered_By', 'Printed_By',
      'Is_Realtime', 'Payment_Method', 'Void_Reason',
    ],
    widths: [11, 9, 22, 13, 13, 20, 11, 10, 14, 11, 16, 12, 13, 14, 13, 20, 16, 16, 11, 15, 26],
    rows: bills.map((r) => [
      r.fiscalYear, r.billNo, r.customerName, r.customerPan, r.billDateBs, local(r.billDateAd),
      rs(r.amountPaisa), rs(r.discountPaisa), rs(r.taxablePaisa), rs(r.vatPaisa), rs(r.exemptPaisa), rs(r.totalPaisa),
      r.syncExpected || r.syncWithIrd ? yesNo(r.syncWithIrd) : 'N/A', yesNo(r.isPrinted), yesNo(r.isActive), local(r.printedTime), r.enteredBy, r.printedBy ?? '',
      yesNo(r.isRealtime), r.paymentMethod, r.reason ?? '',
    ]),
  };
  const returnSheet: Sheet = {
    name: 'Sales Return (Credit Notes)',
    header: [
      'Fiscal_Year', 'Credit_Note_No', 'Ref_Bill_No', 'Customer_Name', 'Customer_PAN', 'Date (BS)', 'Date (AD)',
      'Taxable_Amount', 'Tax_Amount', 'Tax_Exempt_Amount', 'Total_Amount', 'Reason', 'Entered_By',
      'Sync_With_IRD', 'Is_Realtime',
    ],
    widths: [11, 14, 11, 22, 13, 12, 20, 14, 11, 16, 12, 30, 16, 13, 11],
    rows: returns.map((r) => [
      r.fiscalYear, r.billNo, r.refBillNo ?? '', r.customerName, r.customerPan, r.billDateBs, local(r.billDateAd),
      rs(r.taxablePaisa), rs(r.vatPaisa), rs(r.exemptPaisa), rs(r.totalPaisa), r.reason ?? '', r.enteredBy,
      r.syncExpected || r.syncWithIrd ? yesNo(r.syncWithIrd) : 'N/A', yesNo(r.isRealtime),
    ]),
  };
  const t = register.totals;
  const summary: Sheet = {
    name: 'Summary',
    header: ['Item', 'Value'],
    widths: [34, 24],
    rows: [
      ['Seller', restaurant.name],
      ['Seller PAN', restaurant.panNumber],
      ['Period (business dates)', `${register.from} to ${register.to}`],
      ['Active bills', t.bills],
      ['Taxable sales (Rs)', rs(t.taxablePaisa)],
      ['VAT (Rs)', rs(t.vatPaisa)],
      ['Tax-exempt sales (Rs)', rs(t.exemptPaisa)],
      ['Total sales (Rs)', rs(t.totalPaisa)],
      ['Sales returns (credit notes)', t.returns],
      ['Returned taxable (Rs)', rs(t.returnTaxablePaisa)],
      ['Returned VAT (Rs)', rs(t.returnVatPaisa)],
      ['Returned total (Rs)', rs(t.returnTotalPaisa)],
      ['Net taxable (Rs)', rs(t.taxablePaisa - t.returnTaxablePaisa)],
      ['Net VAT (Rs)', rs(t.vatPaisa - t.returnVatPaisa)],
      ['Documents not yet synced with IRD', t.notSynced],
      ['Generated', local(new Date().toISOString())],
      ['Software', 'Nayaro RMS'],
    ],
  };
  return {
    filename: `sales-register_${register.from}_${register.to}.xlsx`,
    body: buildXlsx([billSheet, returnSheet, summary]),
  };
}
