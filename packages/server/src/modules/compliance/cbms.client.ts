/**
 * The wire format of IRD's Central Billing Monitoring System API, exactly as
 * IRD documents it (CBMS API Documentation, updated 2079 Ashoj 28). Test and
 * live use the same host; only the credentials and seller PAN differ.
 */

export const CBMS_DEFAULT_BASE_URL = 'https://cbapi.ird.gov.np';

/** IRD's published test account. Bills sent with it never reach a real ledger. */
export const CBMS_TEST_ACCOUNT = {
  username: 'Test_CBMS',
  password: 'test@321',
  sellerPan: '999999999',
} as const;

interface CbmsAmounts {
  total_sales: number;
  taxable_sales_vat: number;
  vat: number;
  excisable_amount: number;
  excise: number;
  taxable_sales_hst: number;
  hst: number;
  amount_for_esf: number;
  esf: number;
  export_sales: number;
  tax_exempted_sales: number;
}

interface CbmsCommon extends CbmsAmounts {
  username: string;
  password: string;
  seller_pan: string;
  buyer_pan: string;
  fiscal_year: string;
  buyer_name: string;
  isrealtime: boolean;
  datetimeClient: string;
}

export interface CbmsBillPayload extends CbmsCommon {
  invoice_number: string;
  invoice_date: string;
}

export interface CbmsBillReturnPayload extends CbmsCommon {
  ref_invoice_number: string;
  credit_note_number: string;
  credit_note_date: string;
  reason_for_return: string;
}

export const CBMS_CODES: Readonly<Record<number, string>> = {
  200: 'Accepted by CBMS',
  100: 'CBMS rejected the username or password',
  101: 'CBMS already has this bill (or, for a return, cannot find the bill)',
  102: 'CBMS could not save the bill: check the amounts and fields',
  103: 'CBMS reported an unknown error: check the URL and fields',
  104: 'CBMS said the request was invalid',
  105: 'CBMS cannot find the original bill for this return',
};

export interface CbmsResult {
  /** The numeric code IRD returned, or null when no code came back. */
  readonly code: number | null;
  readonly ok: boolean;
  readonly message: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export async function postToCbms(
  baseUrl: string,
  path: 'api/bill' | 'api/billreturn',
  payload: CbmsBillPayload | CbmsBillReturnPayload,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 15_000,
): Promise<CbmsResult> {
  const url = `${baseUrl.replace(/\/+$/, '')}/${path}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    return { code: null, ok: false, message: `Could not reach CBMS: ${reason}` };
  }
  const text = (await response.text().catch(() => '')).trim();
  if (!response.ok) {
    return { code: null, ok: false, message: `CBMS answered HTTP ${String(response.status)}` };
  }
  // IRD returns the code as the whole body, sometimes JSON-quoted.
  const code = Number(text.replace(/^"|"$/g, ''));
  if (!Number.isInteger(code)) {
    return { code: null, ok: false, message: `Unexpected CBMS reply: ${text.slice(0, 120)}` };
  }
  return { code, ok: code === 200, message: CBMS_CODES[code] ?? `CBMS code ${String(code)}` };
}

/** Paisa to the rupee double CBMS expects, without float drift. */
export function rupees(paisa: number): number {
  return Math.round(paisa) / 100;
}
