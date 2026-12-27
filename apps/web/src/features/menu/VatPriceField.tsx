import { useState, type JSX } from 'react';
import { addVat, splitVatInclusive } from '@nayaro/shared';
import { useSettings } from '@/features/management/hooks/useManagement';
import { formatPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';

/** How the restaurant charges VAT, from Settings. */
export interface MenuVat {
  /** VAT-registered: VAT is charged at all. */
  readonly enabled: boolean;
  readonly rateBp: number;
  /** Menu prices already include VAT. */
  readonly inclusive: boolean;
}

/** The restaurant's VAT setup, or null while settings load. */
export function useMenuVat(): MenuVat | null {
  const settings = useSettings();
  const f = settings.data?.financial;
  return f === undefined ? null : { enabled: f.vatEnabled, rateBp: f.vatRateBp, inclusive: f.pricesIncludeVat };
}

/** The VAT line under a price in the menu list. */
export function vatNote(pricePaisa: number, vat: MenuVat | null): string | null {
  if (vat === null || !vat.enabled || vat.rateBp === 0 || pricePaisa === 0) return null;
  if (vat.inclusive) return `incl. VAT ${formatPaisa(splitVatInclusive(pricePaisa, vat.rateBp).vatPaisa)}`;
  return `+ VAT = ${formatPaisa(addVat(pricePaisa, vat.rateBp))}`;
}

type Entry = 'TOTAL' | 'BASE';

/** "220", "220.5" -> paisa; anything else -> null. */
function toPaisa(text: string): number | null {
  if (text.trim() === '') return null;
  const rupees = Number(text);
  return Number.isFinite(rupees) && rupees >= 0 ? Math.round(rupees * 100) : null;
}

const rupees = (paisa: number): string => (paisa / 100).toFixed(2).replace(/\.00$/, '');

/**
 * A menu price with its VAT shown.
 *
 * The stored price is always what goes on the menu. With VAT-inclusive prices
 * that is what the guest pays, and an owner can type it either way:
 *   - "Customer pays" 100   -> VAT Rs 11.50 is inside it, base Rs 88.50
 *   - "Before VAT"    88.50 -> menu price Rs 100 is worked out
 * so an owner who priced a dish at an affordable round Rs 100 sees how much of
 * it is VAT, and one who costs dishes before tax gets the right menu price.
 */
export function VatPriceField({
  value,
  onChange,
  vat,
  label = 'Price (Rs)',
  autoFocus = false,
  className,
}: {
  /** The menu price in rupees, as typed. */
  value: string;
  onChange: (menuPriceRupees: string) => void;
  vat: MenuVat | null;
  label?: string;
  autoFocus?: boolean;
  className?: string;
}): JSX.Element {
  const inclusive = vat !== null && vat.enabled && vat.inclusive && vat.rateBp > 0;
  const [entry, setEntry] = useState<Entry>('TOTAL');
  const [baseText, setBaseText] = useState('');
  const menuPaisa = toPaisa(value);
  const ratePct = vat === null ? '' : `${String(vat.rateBp / 100)}%`;

  const input = 'bg-field border-border-3 focus:border-accent-hover w-28 rounded-lg border px-2 py-1.5 text-right font-mono text-[13px] outline-none';

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <span className="text-muted flex items-center gap-2 text-[11px] font-medium">
        {inclusive && entry === 'BASE' ? 'Price before VAT (Rs)' : label}
        {inclusive && (
          <span role="radiogroup" aria-label="Type the price as" className="bg-neutral-tint inline-flex rounded-[5px] p-0.5">
            {(['TOTAL', 'BASE'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={entry === option}
                className={cn(
                  'rounded-[4px] px-1.5 py-px text-[10.5px] font-semibold',
                  entry === option ? 'bg-surface text-text shadow-card' : 'text-muted',
                )}
                onClick={() => {
                  setEntry(option);
                  if (option === 'BASE' && menuPaisa !== null) {
                    setBaseText(rupees(splitVatInclusive(menuPaisa, vat.rateBp).basePaisa));
                  }
                }}
              >
                {option === 'TOTAL' ? 'Customer pays' : 'Before VAT'}
              </button>
            ))}
          </span>
        )}
      </span>
      {inclusive && entry === 'BASE' ? (
        <input
          aria-label="Price before VAT"
          inputMode="decimal"
          autoFocus={autoFocus}
          placeholder="194.69"
          value={baseText}
          onChange={(event) => {
            setBaseText(event.target.value);
            const base = toPaisa(event.target.value);
            onChange(base === null ? '' : rupees(addVat(base, vat.rateBp)));
          }}
          className={input}
        />
      ) : (
        <input
          aria-label={label}
          inputMode="decimal"
          autoFocus={autoFocus}
          placeholder="220"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={input}
        />
      )}
      {vat !== null && vat.enabled && menuPaisa !== null && menuPaisa > 0 && (
        <span className="text-muted-2 text-[11px] leading-snug">
          {inclusive ? (
            <>
              {formatPaisa(splitVatInclusive(menuPaisa, vat.rateBp).basePaisa)} + VAT {ratePct}{' '}
              {formatPaisa(splitVatInclusive(menuPaisa, vat.rateBp).vatPaisa)} ={' '}
              <strong className="text-text-2">{formatPaisa(menuPaisa)}</strong> guest pays
            </>
          ) : (
            <>
              + VAT {ratePct} at the till = <strong className="text-text-2">{formatPaisa(addVat(menuPaisa, vat.rateBp))}</strong>
            </>
          )}
        </span>
      )}
    </div>
  );
}
