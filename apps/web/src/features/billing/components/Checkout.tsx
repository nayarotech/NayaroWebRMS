import { useEffect, useState, type JSX, type ReactNode } from 'react';
import {
  canSplitByItem,
  itemPaymentShares,
  selectedItemAmount,
  type InvoiceDto,
  type InvoiceType,
  type PaymentMethod,
  type PreBillDto,
} from '@nayaro/shared';
import { Banknote, CreditCard, Delete, HandCoins, Printer, QrCode, Split, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CustomerEditor } from '@/features/credit/CustomerEditor';
import { useCreditActions, useCustomers } from '@/features/credit/useCredit';
import { useHasFeature } from '@/features/subscription/hooks/useSubscription';
import { formatPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';
import { radioGroupKeys } from '@/lib/radioGroup';
import type { BillingActions, PayInput } from '../hooks/useBilling';

/**
 * The checkout workspace: amount due, how it is being paid, what was handed
 * over, and the change, with the settle actions pinned underneath.
 *
 * NOTHING here computes what is owed. The server returns the due amount; this
 * only works out the change on the cash in the cashier's hand and sends what
 * the cashier chose. Every action is safe to repeat: issuing checks the order
 * version, and payments carry a request key, so a double tap or a dropped
 * connection records the money once.
 *
 * Shortcuts that REPLACE the cash received (exact, the next round notes) are
 * kept apart from the ones that ADD a note to it, and say so.
 */

const METHOD_TILES: readonly {
  method: PaymentMethod;
  label: string;
  hint: string;
  icon: LucideIcon;
  feature: 'payments.cash' | 'payments.digital' | 'payments.card' | 'customers.crm';
}[] = [
  { method: 'CASH', label: 'Cash', hint: 'Change worked out', icon: Banknote, feature: 'payments.cash' },
  { method: 'QR', label: 'Digital / QR', hint: 'Record a received payment', icon: QrCode, feature: 'payments.digital' },
  { method: 'CARD', label: 'Card', hint: 'Your own terminal', icon: CreditCard, feature: 'payments.card' },
  { method: 'CREDIT', label: 'Credit', hint: 'Customer account', icon: HandCoins, feature: 'customers.crm' },
];

const ADD_NOTES = [50, 100, 200, 500, 1000] as const;

/** Round notes a guest is likely to hand over for this amount: Rs 554 → 600, 1,000. */
export function cashSuggestions(duePaisa: number): number[] {
  const rupees = Math.ceil(duePaisa / 100);
  const out = new Set<number>();
  for (const step of [50, 100, 500, 1000]) {
    const value = Math.ceil(rupees / step) * step;
    if (value > rupees) out.add(value);
  }
  return [...out].sort((a, b) => a - b).slice(0, 3);
}

function toPaisa(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export interface CheckoutProps {
  readonly preBill: PreBillDto | null;
  readonly invoice: InvoiceDto | null;
  readonly actions: BillingActions;
  /** Opens the print dialog for the bill now on screen. */
  readonly onPrint: () => void;
}

export function Checkout({ preBill, invoice, actions, onPrint }: CheckoutProps): JSX.Element {
  const allowed = {
    'payments.cash': useHasFeature('payments.cash', true),
    'payments.digital': useHasFeature('payments.digital', true),
    'payments.card': useHasFeature('payments.card', true),
    'customers.crm': useHasFeature('customers.crm', true),
  };
  const splitAllowed = useHasFeature('payments.split', true);
  const tiles = METHOD_TILES.filter((tile) => allowed[tile.feature]);

  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [receiptConfirmed, setReceiptConfirmed] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [split, setSplit] = useState(false);
  const [splitMode, setSplitMode] = useState<'AMOUNT' | 'ITEMS'>('AMOUNT');
  const [splitAmount, setSplitAmount] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('STANDARD');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPan, setBuyerPan] = useState('');
  const [buyerOpen, setBuyerOpen] = useState(false);

  const customers = useCustomers('', method === 'CREDIT');
  const customerActions = useCreditActions();

  const due = invoice !== null ? invoice.settlement.remainingPaisa : (preBill?.grandTotalPaisa ?? 0);
  const nothingToBill = invoice === null && (preBill === null || preBill.lines.length === 0);
  const shares = invoice === null ? [] : itemPaymentShares(invoice);
  const itemSplitAvailable = invoice !== null && canSplitByItem(invoice);

  const payAmount = !split
    ? due
    : splitMode === 'ITEMS'
      ? shares.reduce((sum, share) => sum + selectedItemAmount(share, quantities[share.invoiceLineId] ?? 0), 0)
      : toPaisa(splitAmount);
  const tenderedPaisa = method === 'CASH' ? toPaisa(tendered) : null;
  const amountValid = payAmount !== null && payAmount >= 0 && payAmount <= due && (payAmount > 0 || due === 0);
  const cashShort = tenderedPaisa !== null && payAmount !== null && tenderedPaisa < payAmount;
  const change = tenderedPaisa !== null && payAmount !== null && !cashShort ? tenderedPaisa - payAmount : null;
  const selectedCustomer = customers.data?.customers.find((row) => row.id === customerId && row.isActive);
  const creditValid = method !== 'CREDIT' || selectedCustomer !== undefined;
  const receiptValid = method === 'CASH' ? tenderedPaisa !== null : method === 'CREDIT' || receiptConfirmed;
  const canSettle = !actions.isSaving && !nothingToBill && amountValid && !cashShort && creditValid && (due === 0 || receiptValid);

  // Cash can be typed on a keyboard as well as the keypad, when no field has focus.
  useEffect(() => {
    if (method !== 'CASH') return;
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target !== null && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^[0-9]$/.test(event.key)) {
        setTendered((value) => (value.length >= 8 ? value : value + event.key));
      } else if (event.key === 'Backspace') {
        setTendered((value) => value.slice(0, -1));
      } else if (event.key === 'Escape') {
        setTendered('');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [method]);

  /** Issues the invoice if there is none yet, and returns the one to pay against. */
  const ensureInvoice = async (): Promise<InvoiceDto | null> => {
    if (invoice !== null) return invoice;
    return actions.issue({ invoiceType, buyerName: buyerName.trim(), buyerPan: buyerPan.trim() });
  };

  const settle = async (print: boolean): Promise<void> => {
    if (!canSettle || payAmount === null) return;
    const target = await ensureInvoice();
    if (target === null) return;
    let paid: InvoiceDto | null;
    if (target.grandTotalPaisa === 0) {
      paid = await actions.settleZero(target);
    } else {
      const input: PayInput = {
        method,
        amountPaisa: payAmount,
        ...(split && splitMode === 'ITEMS'
          ? {
              items: shares.flatMap((share) => {
                const quantity = quantities[share.invoiceLineId] ?? 0;
                return quantity > 0 ? [{ invoiceLineId: share.invoiceLineId, quantity }] : [];
              }),
            }
          : {}),
        ...(method === 'CASH' && tenderedPaisa !== null ? { tenderedPaisa } : {}),
        ...(reference.trim() && (method === 'QR' || method === 'CARD') ? { reference: reference.trim() } : {}),
        ...(method === 'CREDIT' ? { customerId } : {}),
      };
      paid = await actions.payInvoice(target, input);
    }
    if (paid === null) return;
    setTendered('');
    setReference('');
    setSplitAmount('');
    setQuantities({});
    setSplit(false);
    setReceiptConfirmed(false);
    if (print) onPrint();
  };

  const printBill = async (): Promise<void> => {
    const target = await ensureInvoice();
    if (target !== null) onPrint();
  };

  const openSplit = async (): Promise<void> => {
    // Paying part of a bill needs the numbered invoice to record against.
    const target = await ensureInvoice();
    if (target === null) return;
    setSplit(true);
    setSplitMode('AMOUNT');
  };

  const payments = invoice?.settlement.payments ?? [];
  const isPartial = split && payAmount !== null && payAmount < due;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-4">
        {/* Amount due */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-muted text-[13px] font-semibold">
              {invoice !== null && invoice.settlement.totalPaidPaisa > 0 ? 'Still to pay' : 'Amount due'}
            </p>
            <p className="font-serial mt-0.5 text-[40px] leading-none font-bold tracking-[-0.03em]">
              {formatPaisa(due)}
            </p>
          </div>
          {invoice !== null && invoice.settlement.totalPaidPaisa > 0 && (
            <p className="text-muted text-[13px]">
              Paid so far <span className="font-serial text-text font-semibold">{formatPaisa(invoice.settlement.totalPaidPaisa)}</span>{' '}
              of {formatPaisa(invoice.grandTotalPaisa)}
            </p>
          )}
        </div>

        {payments.length > 0 && (
          <ul className="border-border mt-3 border-t pt-2 text-[13px]">
            {payments.map((payment) => (
              <li
                key={payment.id}
                className={cn('flex justify-between gap-2 py-0.5', payment.void !== null && 'text-muted line-through')}
              >
                <span>
                  {METHOD_TILES.find((tile) => tile.method === payment.method)?.label ?? payment.method}
                  {payment.creditAccountName !== null && ` · ${payment.creditAccountName}`}
                  {payment.void !== null && ' (reversed)'}
                </span>
                <span className="font-serial font-semibold">{formatPaisa(payment.amountPaisa)}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Method */}
        <div role="radiogroup" onKeyDown={radioGroupKeys} aria-label="Payment method" className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tiles.map((tile) => {
            const active = method === tile.method;
            return (
              <button
                key={tile.method}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                disabled={actions.isSaving}
                onClick={() => {
                  setMethod(tile.method);
                  setReceiptConfirmed(false);
                }}
                className={cn(
                  'flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-card border px-3 py-2 text-left transition-colors',
                  active
                    ? 'border-selected bg-selected text-on-selected'
                    : 'border-border-3 bg-surface hover:border-border-4 text-text',
                )}
              >
                <span className="flex items-center gap-2 text-[15px] font-semibold">
                  <tile.icon size={17} aria-hidden />
                  {tile.label}
                </span>
                <span className={cn('text-[12px]', active ? 'text-on-selected/75' : 'text-muted')}>{tile.hint}</span>
              </button>
            );
          })}
        </div>

        {/* Split */}
        {split && invoice !== null && (
          <section aria-label="Split payment" className="border-border-3 bg-surface-2 mt-4 rounded-card border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[14px] font-semibold">Split this bill</p>
              <div role="radiogroup" onKeyDown={radioGroupKeys} aria-label="Split by" className="bg-surface border-border-3 inline-flex rounded-control border p-0.5">
                {(
                  [
                    ['AMOUNT', 'By amount'],
                    ['ITEMS', 'By item'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={splitMode === mode}
                    tabIndex={splitMode === mode ? 0 : -1}
                    disabled={mode === 'ITEMS' && !itemSplitAvailable}
                    onClick={() => {
                      setSplitMode(mode);
                      setTendered('');
                    }}
                    className={cn(
                      'h-8 rounded-[3px] px-3 text-[13px] font-semibold disabled:opacity-45',
                      splitMode === mode ? 'bg-selected text-on-selected' : 'text-muted hover:text-text',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {splitMode === 'AMOUNT' ? (
              <label className="mt-3 block">
                <span className="text-muted text-[12.5px] font-medium">This guest pays</span>
                <span className="relative mt-1 block">
                  <span className="text-muted absolute top-1/2 left-3 -translate-y-1/2 text-[14px]">Rs</span>
                  <input
                    inputMode="decimal"
                    aria-label="Amount this guest pays"
                    value={splitAmount}
                    placeholder={(due / 100).toFixed(2)}
                    onChange={(event) => {
                      setSplitAmount(event.target.value);
                    }}
                    className="bg-field border-border-3 focus:border-accent h-11 w-full rounded-control border pr-3 pl-9 font-serial text-[18px] font-semibold outline-none"
                  />
                </span>
              </label>
            ) : (
              <ul className="mt-2">
                {shares.map((share) => {
                  const line = invoice.lines.find((row) => row.id === share.invoiceLineId);
                  if (line === undefined) return null;
                  const quantity = quantities[line.id] ?? 0;
                  return (
                    <li key={line.id} className="border-border flex items-center gap-3 border-b py-2 last:border-b-0">
                      <span className="min-w-0 flex-1 text-[13.5px]">
                        <span className="font-semibold">{line.description}</span>
                        <span className="text-muted block text-[12px]">
                          {share.remainingQuantity} left · {formatPaisa(share.remainingPaisa)}
                        </span>
                      </span>
                      <Stepper
                        label={line.description}
                        value={quantity}
                        max={share.remainingQuantity}
                        onChange={(next) => {
                          setQuantities((current) => ({ ...current, [line.id]: next }));
                          setTendered('');
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {!itemSplitAvailable && (
              <p className="text-muted mt-2 text-[12px]">
                An amount has already been paid on this bill, so it continues by amount.
              </p>
            )}
            <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
              <span className="text-muted">
                This payment <span className="font-serial text-text font-semibold">{formatPaisa(payAmount ?? 0)}</span>
                {payAmount !== null && payAmount <= due && ` · ${formatPaisa(due - payAmount)} left after`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSplit(false);
                  setQuantities({});
                  setSplitAmount('');
                }}
                className="text-muted hover:text-text font-semibold underline-offset-4 hover:underline"
              >
                Pay in full instead
              </button>
            </div>
            {payAmount !== null && payAmount > due && (
              <p className="text-danger mt-1.5 text-[12.5px] font-medium">That is more than is still owed.</p>
            )}
          </section>
        )}

        {/* Method detail */}
        {method === 'CASH' && (
          <CashTender
            payAmount={payAmount ?? 0}
            tendered={tendered}
            onTendered={setTendered}
            change={change}
            short={cashShort}
          />
        )}

        {(method === 'QR' || method === 'CARD') && (
          <div className="mt-4">
            <p className="border-warn/40 bg-warn/10 text-warn-fg rounded-control border px-3 py-2 text-[13px] font-medium">
              Settle only after the {method === 'QR' ? 'QR stand or phone' : 'card machine'} shows the payment as
              successful. Nayaro RMS records what you confirm; it does not check with the bank.
            </p>
            <label className="mt-3 block">
              <span className="text-muted text-[12.5px] font-medium">
                {method === 'QR' ? 'Transaction reference (optional)' : 'Approval code (optional)'}
              </span>
              <input
                value={reference}
                maxLength={80}
                autoComplete="off"
                onChange={(event) => {
                  setReference(event.target.value);
                }}
                className="bg-field border-border-3 focus:border-accent mt-1 h-10 w-full rounded-control border px-3 font-serial text-[14px] outline-none"
              />
            </label>
            <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-[13px] font-medium">
              <input type="checkbox" checked={receiptConfirmed} onChange={(event) => setReceiptConfirmed(event.target.checked)} className="accent-accent size-4" />
              I confirmed the payment was received on the {method === 'QR' ? 'bank or wallet' : 'card terminal'}.
            </label>
          </div>
        )}

        {method === 'CREDIT' && (
          <div className="mt-4">
            <label className="block">
              <span className="text-muted text-[12.5px] font-medium">Customer account</span>
              <select
                value={customerId}
                onChange={(event) => {
                  setCustomerId(event.target.value);
                }}
                disabled={actions.isSaving || customers.isPending || customers.isError}
                className="bg-field border-border-3 focus:border-accent mt-1 h-10 w-full rounded-control border px-3 text-[14px] outline-none"
              >
                <option value="">{customers.isPending ? 'Loading accounts…' : 'Choose a customer'}</option>
                {customers.data?.customers
                  .filter((row) => row.isActive)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} · {row.phone || row.address || row.id.slice(-6)} · owes {formatPaisa(row.balancePaisa)}
                    </option>
                  ))}
              </select>
            </label>
            {customers.isError && (
              <p role="alert" className="text-danger mt-1 text-[12.5px]">
                Could not load accounts.{' '}
                <button type="button" className="underline" onClick={() => void customers.refetch()}>
                  Try again
                </button>
              </p>
            )}
            <button
              type="button"
              className="text-accent-text mt-2 text-[13px] font-semibold underline-offset-4 hover:underline"
              onClick={() => {
                customerActions.clearError();
                setAddingCustomer(true);
              }}
            >
              Add a customer
            </button>
            <p className="text-muted mt-2 text-[12.5px]">
              The amount stays owed on the customer’s account. The table is freed once the whole bill is settled.
            </p>
          </div>
        )}

        {/* Invoice details, before the bill is issued */}
        {invoice === null && preBill !== null && (
          <div className="border-border mt-5 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="radiogroup" onKeyDown={radioGroupKeys} aria-label="Invoice type" className="bg-surface border-border-3 inline-flex rounded-control border p-0.5">
                <TypeOption active={invoiceType === 'STANDARD'} onClick={() => setInvoiceType('STANDARD')}>
                  Tax invoice
                </TypeOption>
                <TypeOption
                  active={invoiceType === 'ABBREVIATED'}
                  disabled={!preBill.abbreviated.available}
                  title={preBill.abbreviated.unavailableReason ?? undefined}
                  onClick={() => setInvoiceType('ABBREVIATED')}
                >
                  Abbreviated
                </TypeOption>
              </div>
              <button
                type="button"
                aria-expanded={buyerOpen}
                onClick={() => {
                  setBuyerOpen((value) => !value);
                }}
                className="text-text-2 text-[13px] font-semibold underline-offset-4 hover:underline"
              >
                {buyerOpen ? 'Hide buyer details' : 'Add buyer name and PAN'}
              </button>
            </div>
            {buyerOpen && (
              <div className="mt-3 grid grid-cols-[1fr_9.5rem] gap-2">
                <input
                  aria-label="Buyer name"
                  placeholder="Buyer name"
                  value={buyerName}
                  maxLength={120}
                  onChange={(event) => {
                    setBuyerName(event.target.value);
                  }}
                  className="bg-field border-border-3 focus:border-accent h-10 rounded-control border px-3 text-[14px] outline-none"
                />
                <input
                  aria-label="Buyer PAN"
                  placeholder="PAN"
                  inputMode="numeric"
                  value={buyerPan}
                  maxLength={9}
                  onChange={(event) => {
                    setBuyerPan(event.target.value);
                  }}
                  className="bg-field border-border-3 focus:border-accent h-10 rounded-control border px-3 font-serial text-[14px] outline-none"
                />
              </div>
            )}
            <p className="text-muted mt-2 text-[12.5px]">
              Settling or printing issues the numbered invoice. After that it cannot be edited, only voided.
            </p>
          </div>
        )}
      </div>

      {/* Actions, pinned */}
      <div className="border-border bg-surface-2 sticky bottom-0 z-10 shrink-0 border-t px-5 py-4 lg:static">
        {!amountValid && !nothingToBill && split && (
          <p className="text-muted mb-2 text-[12.5px]">
            {splitMode === 'ITEMS' ? 'Choose what this guest is paying for.' : 'Enter what this guest pays.'}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_1.6fr]">
          <Button
            variant="secondary"
            size="lg"
            icon={Printer}
            disabled={actions.isSaving || nothingToBill}
            onClick={() => void printBill()}
          >
            Print bill
          </Button>
          <Button
            variant="secondary"
            size="lg"
            icon={Split}
            disabled={actions.isSaving || nothingToBill || !splitAllowed || split || due === 0}
            title={splitAllowed ? 'Pay part of the bill, by amount or by item' : 'Split payments are not in your plan'}
            onClick={() => void openSplit()}
          >
            Split
          </Button>
          <Button variant="secondary" size="lg" disabled={!canSettle} onClick={() => void settle(false)}>
            {isPartial ? 'Pay part' : method === 'CREDIT' ? 'To credit' : 'Quick settle'}
          </Button>
          <Button
            size="lg"
            className="col-span-2 sm:col-span-1"
            loading={actions.isSaving}
            disabled={!canSettle}
            onClick={() => void settle(true)}
          >
            {isPartial ? 'Pay part & print' : 'Print & settle'}
          </Button>
        </div>
        {nothingToBill && <p className="text-muted mt-2 text-[12.5px]">There is nothing to bill on this order.</p>}
      </div>

      {addingCustomer && (
        <CustomerEditor
          busy={customerActions.busy}
          error={customerActions.error}
          onClose={() => setAddingCustomer(false)}
          onSave={async (request) => {
            const created = await customerActions.create(request);
            if (created) setCustomerId(created.id);
            return created !== null;
          }}
        />
      )}
    </div>
  );
}

function CashTender({
  payAmount,
  tendered,
  onTendered,
  change,
  short,
}: {
  payAmount: number;
  tendered: string;
  onTendered: (value: string) => void;
  change: number | null;
  short: boolean;
}): JSX.Element {
  const suggestions = cashSuggestions(payAmount);
  const current = Number(tendered.length === 0 ? '0' : tendered);
  const press = (key: string): void => {
    if (key === 'back') onTendered(tendered.slice(0, -1));
    else if (key === 'clear') onTendered('');
    else if (tendered.length < 8) onTendered(tendered === '0' ? key : tendered + key);
  };

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_15rem]">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border-3 bg-[var(--ny-border-3)]">
          <div className="bg-surface px-3.5 py-3">
            <p className="text-muted text-[12.5px] font-semibold">Cash received</p>
            <p
              className={cn('font-serial mt-1 text-[26px] leading-none font-bold', tendered.length === 0 && 'text-muted-3')}
              aria-live="polite"
            >
              {tendered.length === 0 ? '—' : formatPaisa(Math.round(current * 100))}
            </p>
          </div>
          <div className={cn('px-3.5 py-3', short ? 'bg-danger/8' : change !== null && change > 0 ? 'bg-ok/10' : 'bg-surface')}>
            <p className={cn('text-[12.5px] font-semibold', short ? 'text-danger-fg' : change !== null && change > 0 ? 'text-text' : 'text-muted')}>
              {short ? 'Short by' : 'Change to give'}
            </p>
            <p
              className={cn(
                'font-serial mt-1 text-[26px] leading-none font-bold',
                short ? 'text-danger-fg' : change !== null && change > 0 ? 'text-ok-fg' : 'text-muted-3',
              )}
              aria-live="polite"
            >
              {short
                ? formatPaisa(payAmount - Math.round(current * 100))
                : change === null
                  ? formatPaisa(0)
                  : formatPaisa(change)}
            </p>
          </div>
        </div>

        <div>
          <p className="text-muted mb-1.5 text-[12.5px] font-semibold">Guest hands over</p>
          <div className="flex flex-wrap gap-2">
            <Chip
              active={tendered !== '' && Math.round(current * 100) === payAmount}
              onClick={() => {
                onTendered((payAmount / 100).toFixed(2));
              }}
            >
              Exact
            </Chip>
            {suggestions.map((value) => (
              <Chip
                key={value}
                active={tendered === String(value)}
                onClick={() => {
                  onTendered(String(value));
                }}
              >
                Rs {value.toLocaleString('en-IN')}
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <p className="text-muted mb-1.5 text-[12.5px] font-semibold">Add a note to what was received</p>
          <div className="flex flex-wrap gap-2">
            {ADD_NOTES.map((note) => (
              <Chip
                key={note}
                onClick={() => {
                  const next = Math.round((Number.isFinite(current) ? current : 0) + note);
                  onTendered(String(next));
                }}
              >
                + {note.toLocaleString('en-IN')}
              </Chip>
            ))}
          </div>
        </div>
      </div>

      <div role="group" aria-label="Keypad for cash received" className="grid auto-rows-[3rem] grid-cols-3 content-start gap-1.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map((key) => (
          <Key key={key} onClick={() => press(key)}>
            {key}
          </Key>
        ))}
        <Key label="Delete last digit" onClick={() => press('back')}>
          <Delete size={18} aria-hidden />
        </Key>
      </div>
    </div>
  );
}

function Chip({
  children,
  active = false,
  onClick,
}: {
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'font-serial h-10 min-w-[4.25rem] rounded-control border px-3 text-[14.5px] font-semibold transition-colors',
        active ? 'border-selected bg-selected text-on-selected' : 'border-border-3 bg-surface hover:border-border-4',
      )}
    >
      {children}
    </button>
  );
}

function Key({ children, label, onClick }: { children: ReactNode; label?: string; onClick: () => void }): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="bg-surface border-border-3 hover:bg-surface-2 active:bg-neutral-tint font-serial grid h-12 place-items-center rounded-control border text-[19px] font-semibold"
    >
      {children}
    </button>
  );
}

function Stepper({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}): JSX.Element {
  return (
    <span className="border-border-3 inline-flex items-center rounded-control border">
      <button
        type="button"
        aria-label={`One fewer ${label}`}
        disabled={value === 0}
        onClick={() => onChange(Math.max(0, value - 1))}
        className="grid size-9 place-items-center text-[18px] disabled:opacity-35"
      >
        −
      </button>
      <span className="font-serial w-7 text-center text-[15px] font-semibold" aria-label={`${label} quantity`}>
        {value}
      </span>
      <button
        type="button"
        aria-label={`One more ${label}`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="grid size-9 place-items-center text-[18px] disabled:opacity-35"
      >
        +
      </button>
    </span>
  );
}

function TypeOption({
  children,
  active,
  disabled = false,
  title,
  onClick,
}: {
  children: ReactNode;
  active: boolean;
  disabled?: boolean;
  title?: string | undefined;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      {...(title === undefined ? {} : { title })}
      onClick={onClick}
      className={cn(
        'h-8 rounded-[3px] px-3 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-45',
        active ? 'bg-selected text-on-selected' : 'text-muted hover:text-text',
      )}
    >
      {children}
    </button>
  );
}
