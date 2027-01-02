/**
 * IRD compliance: credit notes (sales returns), the sales register IRD calls
 * the "materialized view", CBMS connection settings and data backup.
 */

export interface CreditNoteLineDto {
  readonly lineNumber: number;
  readonly description: string;
  readonly quantity: number;
  readonly unitPricePaisa: number;
  readonly lineTotalPaisa: number;
}

export interface CreditNoteDto {
  readonly id: string;
  readonly creditNoteNumber: number;
  /** "CN-3": as printed and sent to IRD. */
  readonly documentNumber: string;
  readonly fiscalYearStartBsYear: number;
  readonly fiscalYearLabel: string;
  readonly issuedAt: string;
  readonly issuedDateBs: string | null;
  readonly businessDate: string;
  readonly reason: string;
  readonly issuedBy: { readonly id: string; readonly name: string };
  readonly invoice: {
    readonly id: string;
    readonly documentNumber: string;
    readonly fiscalYearLabel: string;
    readonly issuedAt: string;
    readonly issuedDateBs: string | null;
  };
  readonly seller: { readonly name: string | null; readonly address: string | null; readonly pan: string | null };
  readonly buyer: { readonly name: string | null; readonly pan: string | null; readonly address: string | null };
  readonly lines: readonly CreditNoteLineDto[];
  readonly discountPaisa: number;
  readonly serviceChargePaisa: number;
  readonly vatRateBp: number;
  readonly taxablePaisa: number;
  readonly vatPaisa: number;
  readonly exemptPaisa: number;
  readonly roundingAdjustmentPaisa: number;
  readonly grandTotalPaisa: number;
  readonly cbms: { readonly syncedAt: string | null; readonly lastError: string | null };
}

export interface IssueCreditNoteRequest {
  readonly reason: string;
}

/** One row of IRD's materialized view: a bill, or a sales return (credit note). */
export interface SalesRegisterRow {
  readonly kind: 'INVOICE' | 'CREDIT_NOTE';
  readonly id: string;
  readonly fiscalYear: string;
  readonly billNo: string;
  /** For a credit note, the bill it returns. */
  readonly refBillNo: string | null;
  readonly customerName: string;
  readonly customerPan: string;
  readonly billDateBs: string;
  readonly billDateAd: string;
  readonly amountPaisa: number;
  readonly discountPaisa: number;
  readonly taxablePaisa: number;
  readonly vatPaisa: number;
  readonly exemptPaisa: number;
  readonly totalPaisa: number;
  readonly syncWithIrd: boolean;
  /** False when CBMS was off when this was issued: "not synced" means nothing then. */
  readonly syncExpected: boolean;
  readonly isPrinted: boolean;
  readonly isActive: boolean;
  readonly printedTime: string | null;
  readonly enteredBy: string;
  readonly printedBy: string | null;
  readonly isRealtime: boolean | null;
  readonly paymentMethod: string;
  readonly reason: string | null;
}

export interface SalesRegisterTotals {
  readonly bills: number;
  readonly returns: number;
  readonly taxablePaisa: number;
  readonly vatPaisa: number;
  readonly exemptPaisa: number;
  readonly totalPaisa: number;
  readonly returnTaxablePaisa: number;
  readonly returnVatPaisa: number;
  readonly returnTotalPaisa: number;
  readonly notSynced: number;
}

export interface SalesRegisterResponse {
  readonly from: string;
  readonly to: string;
  readonly rows: readonly SalesRegisterRow[];
  readonly totals: SalesRegisterTotals;
  /** Documents issued before `since` were never meant for CBMS. */
  readonly cbms: { readonly enabled: boolean; readonly since: string | null };
}

export interface CbmsSettingsDto {
  readonly enabled: boolean;
  readonly environment: 'TEST' | 'LIVE';
  readonly username: string | null;
  readonly sellerPan: string | null;
  readonly hasPassword: boolean;
  readonly enabledAt: string | null;
  readonly liveAllowed: boolean;
  readonly secretConfigured: boolean;
  readonly restaurantPan: string;
  readonly queue: {
    readonly pendingInvoices: number;
    readonly pendingCreditNotes: number;
    readonly lastError: string | null;
  };
}

export interface SaveCbmsSettingsRequest {
  readonly enabled: boolean;
  readonly environment: 'TEST' | 'LIVE';
  readonly username?: string;
  readonly password?: string;
  readonly sellerPan?: string;
}
