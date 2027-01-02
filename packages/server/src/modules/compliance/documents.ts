/**
 * How an issued invoice splits for tax reporting, from its FROZEN figures
 * only. One function, used by CBMS, credit notes and the sales register, so
 * the three can never disagree about the same bill.
 */
export interface FrozenInvoiceMoney {
  readonly subtotalPaisa: number;
  readonly discountPaisa: number;
  readonly serviceChargePaisa: number;
  readonly vatRateBp: number;
  readonly vatPaisa: number;
  readonly vatIncludedPaisa: number;
  readonly roundingAdjustmentPaisa: number;
  readonly grandTotalPaisa: number;
}

export interface TaxBreakdown {
  /** Menu value before discount, VAT removed when prices included it. */
  readonly grossPaisa: number;
  readonly discountPaisa: number;
  /** Sales that carry VAT, before VAT. 0 when VAT was not charged. */
  readonly taxablePaisa: number;
  readonly vatPaisa: number;
  /** Sales with no VAT (restaurant not VAT-registered, or 0% rate). */
  readonly exemptPaisa: number;
  readonly roundingPaisa: number;
  /** What the customer was billed: the printed grand total. */
  readonly totalPaisa: number;
}

export function taxBreakdown(inv: FrozenInvoiceMoney): TaxBreakdown {
  const netOfVat =
    inv.subtotalPaisa - inv.discountPaisa - inv.vatIncludedPaisa + inv.serviceChargePaisa;
  const vatCharged = inv.vatRateBp > 0;
  return {
    grossPaisa: inv.subtotalPaisa - inv.vatIncludedPaisa + inv.serviceChargePaisa,
    discountPaisa: inv.discountPaisa,
    taxablePaisa: vatCharged ? netOfVat : 0,
    vatPaisa: vatCharged ? inv.vatPaisa : 0,
    exemptPaisa: vatCharged ? 0 : netOfVat,
    roundingPaisa: inv.roundingAdjustmentPaisa,
    totalPaisa: inv.grandTotalPaisa,
  };
}

/**
 * The invoice number as printed and as sent to IRD. Abbreviated invoices
 * have their own series, so they carry a prefix: without it, standard #12
 * and abbreviated #12 of the same year would collide in CBMS.
 */
export function invoiceDocumentNumber(invoiceType: string, invoiceNumber: number): string {
  return invoiceType === 'ABBREVIATED' ? `AB-${String(invoiceNumber)}` : String(invoiceNumber);
}

export function creditNoteDocumentNumber(creditNoteNumber: number): string {
  return `CN-${String(creditNoteNumber)}`;
}
