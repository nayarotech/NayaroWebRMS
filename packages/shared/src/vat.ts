/**
 * VAT arithmetic for VAT-INCLUSIVE prices, in integer paisa and basis points.
 *
 * In Nepal a VAT-registered restaurant's menu price is the price the customer
 * pays: the 13% VAT sits inside it rather than being added at the till. So a
 * menu price of Rs 100 is Rs 88.50 of food and Rs 11.50 of VAT
 * (100 x 13 / 113 = 11.504...).
 *
 * Used by the bill calculation on the server and by the menu editor, so the
 * VAT an owner sees beside a price is the VAT the bill will show.
 */

/** Nepal's standard VAT rate: 13%. */
export const NEPAL_VAT_RATE_BP = 1300;

export interface VatSplit {
  /** The price without VAT: the taxable amount. */
  readonly basePaisa: number;
  /** The VAT inside the price. */
  readonly vatPaisa: number;
}

/**
 * Splits a VAT-inclusive amount into its base and its VAT.
 *
 * base = round(gross x 10000 / (10000 + rate)), half up, and VAT is whatever is
 * left, so base + VAT is always exactly the gross: the customer pays the menu
 * price to the paisa.
 */
export function splitVatInclusive(grossPaisa: number, rateBp: number): VatSplit {
  if (!Number.isSafeInteger(grossPaisa) || grossPaisa < 0) throw new RangeError('grossPaisa must be a non-negative integer');
  if (!Number.isSafeInteger(rateBp) || rateBp < 0) throw new RangeError('rateBp must be a non-negative integer');
  if (rateBp === 0) return { basePaisa: grossPaisa, vatPaisa: 0 };
  const divisor = 10000 + rateBp;
  const basePaisa = Math.floor((grossPaisa * 10000 + Math.floor(divisor / 2)) / divisor);
  return { basePaisa, vatPaisa: grossPaisa - basePaisa };
}

/** A base price plus VAT, rounded half up: what the customer pays. */
export function addVat(basePaisa: number, rateBp: number): number {
  if (!Number.isSafeInteger(basePaisa) || basePaisa < 0) throw new RangeError('basePaisa must be a non-negative integer');
  return basePaisa + Math.floor((basePaisa * rateBp + 5000) / 10000);
}
