import { LoyaltyBillPanel } from '@/features/loyalty/LoyaltyBillPanel';
import { GuestBillPanel } from '@/features/guests/GuestBillPanel';
import { useState, type JSX } from 'react';
import { useNavigate, useParams } from 'react-router';
import type {
  InvoiceDto,
  PreBillDto,
  VoidedInvoiceDto,
  PromotionSummary,
} from '@nayaro/shared';
import { Button } from '@/components/ui/Button';
import { ApiRequestError } from '@/services/apiClient';
import { cn } from '@/lib/utils';
import { formatPaisa } from '@/lib/money';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { BillSummary } from '@/features/billing/components/BillSummary';
import { DiscountControl } from '@/features/billing/components/DiscountControl';
import { Checkout } from '@/features/billing/components/Checkout';
import { useHasFeature } from '@/features/subscription/hooks/useSubscription';
import { Check, Printer } from 'lucide-react';
import { RefundPanel } from '@/features/operations/RefundPanel';
import {
  useBilling,
  useBillingActions,
  useBillingRealtime,
} from '@/features/billing/hooks/useBilling';
import { PrintBillDialog } from '@/features/billing/print/PrintBillDialog';
import { useSettings } from '@/features/management/hooks/useManagement';
import { CorrectionDialog } from '@/features/corrections/components/CorrectionDialog';
import { useCorrections, useMayCorrect } from '@/features/corrections/hooks/useCorrections';
import { Page, PageHeader } from '@/components/layout/Page';
import { CreditNotePanel } from '@/features/compliance/CreditNotePanel';
import { LoadingState } from '@/components/ui/States';

/**
 * Billing: the bill on the left, the checkout on the right.
 *
 * ONE screen, two states, and the difference between them is the most important
 * thing on it. A pre-bill is a calculation the customer is looking at; an
 * invoice is a numbered document the restaurant's books are made of. The screen
 * says which one is on screen in as many words, because "did we bill this yet?"
 * is a question a busy cashier must never have to guess at.
 *
 * The server decides which state applies - an order with an active invoice
 * returns the document, never a fresh pre-bill.
 */
export function BillingScreen(): JSX.Element {
  const params = useParams();
  const navigate = useNavigate();
  const orderId = params['orderId'] ?? '';
  const { staff } = useAuth();

  const billing = useBilling(orderId);
  useBillingRealtime(orderId);
  const preBill = billing.data?.preBill ?? null;
  const invoice = billing.data?.invoice ?? null;
  const actions = useBillingActions(
    orderId,
    preBill?.orderVersion ?? null,
    invoice?.orderVersion ?? null,
    invoice?.id ?? null,
  );

  const canDiscount = staff?.role === 'OWNER' || staff?.role === 'MANAGER';
  const discountAllowed = useHasFeature('discounts.basic');
  const loyaltyAllowed = useHasFeature('loyalty');
  const guestsAllowed = useHasFeature('guests.marketing');
  const corrections = useCorrections();
  const mayCorrect = useMayCorrect();
  const [voidingBill, setVoidingBill] = useState(false);
  const [printingBill, setPrintingBill] = useState(false);

  /*
   * The bill's footer line, for the printout only.
   *
   * Read from settings rather than frozen onto the invoice, and that is
   * correct: the footer is a greeting ("Thank you, come again"), not a term of
   * the sale. Nothing about what the customer was charged depends on it, so a
   * reprint picking up today's wording changes nothing that matters. Every
   * FIGURE on the printout comes from the invoice itself.
   *
   * Cashiers cannot read settings, so the request is not made for them at all
   * - the bill prints without a footer line rather than retrying a 403 on
   * every bill they open.
   */
  const settings = useSettings({
    enabled: staff?.role === 'OWNER' || staff?.role === 'MANAGER',
  });
  const billFooter = settings.data?.operational.billFooterText ?? null;
  const showBsDate = settings.data?.operational.showBsDateOnBill ?? true;

  if (billing.isPending) {
    return (
      <Page>
        <LoadingState label="Loading the bill…" />
      </Page>
    );
  }

  if (billing.isError && billing.data === undefined) {
    const forbidden = billing.error instanceof ApiRequestError && billing.error.status === 403;
    return (
      <Page>
        <div className="border-border bg-surface shadow-card rounded-card border px-8 py-12 text-center">
          <h2 className="text-[18px] font-bold tracking-tight">
            {forbidden ? 'Billing is not part of your role' : 'Could not open this bill'}
          </h2>
          <p className="text-muted mt-2 text-[14px] leading-relaxed">
            {billing.error instanceof ApiRequestError && billing.error.kind === 'http'
              ? billing.error.message
              : 'Nayaro RMS could not be reached. Check your connection and try again.'}
          </p>
          <Button variant="secondary" className="mt-6" onClick={() => void navigate('/tables')}>
            Back to tables
          </Button>
        </div>
      </Page>
    );
  }

  const heading = invoice ?? preBill;
  const label = heading?.tableName ?? 'Takeaway';
  const settled = invoice !== null && invoice.settlement.status === 'PAID';

  return (
    <div className="grid min-h-full lg:h-full lg:grid-cols-12">
      {/* The document: what the customer is being charged, and which kind of paper it is. */}
      <section
        aria-label="Bill"
        className="border-border min-w-0 px-4 py-5 sm:px-6 lg:col-span-5 lg:overflow-y-auto lg:border-r"
      >
        <PageHeader
          back={{ to: heading?.orderType === 'TAKEAWAY' ? '/orders' : '/tables', label: heading?.orderType === 'TAKEAWAY' ? 'Orders' : 'Tables' }}
          title={label}
          description={`Order ${String(heading?.orderNumber ?? '—')}${heading?.orderType === 'TAKEAWAY' ? ' · Takeaway' : ''}`}
        />

        <DocumentHeader invoice={invoice} />

        {actions.notice !== null && (
          <p
            role="status"
            className="border-warn/40 bg-warn/10 text-warn-fg mb-3 rounded-control border px-3.5 py-2.5 text-[13px] font-medium"
          >
            {actions.notice}
            <button type="button" onClick={actions.dismissNotice} className="ml-2 underline underline-offset-2">
              Dismiss
            </button>
          </p>
        )}
        {preBill?.kitchenWarning != null && (
          <p className="text-warn-fg mb-3 text-[13px] font-medium">{preBill.kitchenWarning}</p>
        )}

        <VoidedBills invoices={billing.data?.voidedInvoices ?? []} />

        {invoice === null ? (
          <PreBillPanel preBill={preBill} />
        ) : (
          <InvoicePanel invoice={invoice} corrections={corrections} mayCorrect={mayCorrect} />
        )}

        <div className="border-border-3 mt-4 border-t pt-3">
          {heading?.loyalty && (
            <p className="text-muted mb-2 text-[13px]">
              {heading.loyalty.customerName} · {heading.loyalty.pointsRedeemed} points redeemed ·{' '}
              {heading.loyalty.pointsEarned} points earned
              {heading.loyalty.pointsReturned > 0 ? ` · ${heading.loyalty.pointsReturned} points returned` : ''}
            </p>
          )}
          <BillSummary
            subtotalPaisa={heading?.subtotalPaisa ?? 0}
            discountLabel={heading?.loyalty?.pointsRedeemed ? 'Loyalty reward' : undefined}
            discount={heading?.discount ?? { type: 'NONE', value: 0, amountPaisa: 0 }}
            serviceCharge={heading?.serviceCharge ?? { enabled: false, rateBp: 0, amountPaisa: 0 }}
            vat={heading?.vat ?? { enabled: false, rateBp: 0, amountPaisa: 0, includedPaisa: 0, taxablePaisa: 0 }}
            roundingAdjustmentPaisa={heading?.roundingAdjustmentPaisa ?? 0}
            grandTotalPaisa={heading?.grandTotalPaisa ?? 0}
          />
        </div>

        {preBill !== null && !preBill.loyalty?.pointsRedeemed && discountAllowed && (
          <div className="mt-4">
            <DiscountControl
              // Remount when the discount changes elsewhere (a guest offer, another till).
              key={`${preBill.discount.type}:${String(preBill.discount.value)}`}
              discount={preBill.discount}
              subtotalPaisa={preBill.subtotalPaisa}
              canEdit={canDiscount}
              busy={actions.isSaving}
              onApply={(type, value) => void actions.setDiscount(type, value)}
            />
          </div>
        )}

        {loyaltyAllowed && (
          <details className="border-border-3 group mt-4 rounded-card border">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[14px] font-semibold">
              Customer and loyalty
              <span className="text-muted text-[12.5px] font-medium group-open:hidden">Add a customer to earn or redeem points</span>
            </summary>
            <div className="border-border border-t px-1 pb-1">
              <LoyaltyBillPanel orderId={orderId} busy={actions.isSaving} canReturnRewards={canDiscount} />
            </div>
          </details>
        )}

        {guestsAllowed && <GuestBillPanel orderId={orderId} billed={invoice !== null} />}

        {invoice !== null && (
          <CreditNotePanel
            invoice={invoice}
            mayCorrect={mayCorrect}
            onChanged={() => void billing.refetch()}
          />
        )}

        {invoice !== null && mayCorrect && invoice.settlement.totalPaidPaisa === 0 && invoice.settlement.status !== 'PAID' && (
          <Button
            variant="danger"
            className="mt-4"
            disabled={corrections.isSaving}
            onClick={() => {
              setVoidingBill(true);
            }}
          >
            Void this bill
          </Button>
        )}
      </section>

      {/* The checkout: amount due, method, cash, actions. */}
      <section
        aria-label="Checkout"
        className="bg-surface border-border order-first flex min-w-0 flex-col border-b lg:order-none lg:col-span-7 lg:h-full lg:min-h-0 lg:border-b-0"
      >
        {settled && invoice !== null ? (
          <Completed
            invoice={invoice}
            onBack={() => void navigate(invoice.orderType === 'TAKEAWAY' ? '/orders' : '/tables')}
            onTakeaway={() => void navigate('/orders/takeaway')}
            onPrint={() => {
              setPrintingBill(true);
            }}
          />
        ) : (
          <Checkout
            key={orderId}
            preBill={preBill}
            invoice={invoice}
            actions={actions}
            onPrint={() => {
              setPrintingBill(true);
            }}
          />
        )}
      </section>

      {printingBill && invoice !== null && (
        <PrintBillDialog
          invoice={invoice}
          footerText={billFooter}
          showBsDate={showBsDate}
          onClose={() => {
            setPrintingBill(false);
            // The print count changed on the server, so "copy #3" wording is now stale.
            void billing.refetch();
          }}
        />
      )}

      <CorrectionDialog
        open={voidingBill}
        title={invoice === null ? 'Void bill' : `Void invoice #${invoice.documentNumber}?`}
        consequence={
          invoice === null
            ? ''
            : `Invoice #${invoice.documentNumber} will be kept as a voided document and its number will never be reused. The order reopens so it can be corrected and billed again with a new number.${invoice.cbms.syncedAt !== null ? ' This bill is already with IRD, so a credit note will be issued for it automatically.' : ''}`
        }
        confirmLabel="Void the bill"
        busy={corrections.isSaving}
        error={corrections.error}
        onClose={() => {
          setVoidingBill(false);
          corrections.clearError();
        }}
        onConfirm={(reason) => {
          if (invoice === null) return;
          void corrections.voidInvoice(invoice.id, reason).then((ok) => {
            if (ok) setVoidingBill(false);
          });
        }}
      />
    </div>
  );
}

/** Says, in words, whether this is a pre-bill or a numbered tax invoice. */
function DocumentHeader({ invoice }: { invoice: InvoiceDto | null }): JSX.Element {
  if (invoice === null) {
    return (
      <div className="border-warn/40 bg-warn/8 mb-4 flex items-baseline justify-between gap-3 rounded-control border px-3.5 py-2.5">
        <p className="text-warn-fg text-[14px] font-bold">Pre-bill</p>
        <p className="text-warn-fg text-[12.5px] font-semibold">Not a tax invoice · no number yet</p>
      </div>
    );
  }
  return (
    <div className="border-ok/40 bg-ok/8 mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-control border px-3.5 py-2.5">
      <p className="text-ok-fg text-[14px] font-bold">
        {invoice.invoiceType === 'ABBREVIATED' ? 'Abbreviated tax invoice' : 'Tax invoice'}
      </p>
      <p className="text-ok-fg font-serial text-[13px] font-semibold">
        #{invoice.documentNumber} · FY {invoice.fiscalYearLabel}
        {invoice.issuedDateBs !== null && ` · ${invoice.issuedDateBs}`}
        {invoice.printCount > 0 && ` · printed ${String(invoice.printCount)}×`}
      </p>
      {(invoice.cbms.syncedAt !== null || invoice.cbms.lastError !== null) && (
        <p
          className={cn(
            'w-full text-[11.5px] font-semibold',
            invoice.cbms.syncedAt !== null ? 'text-ok-fg' : 'text-warn-fg',
          )}
        >
          {invoice.cbms.syncedAt !== null
            ? 'Sent to IRD (CBMS)'
            : `Not yet with IRD - will retry (${invoice.cbms.lastError ?? ''})`}
        </p>
      )}
    </div>
  );
}

/**
 * The moment the money is in. "Back to tables" leads because it is what
 * happens next: the guest leaves and somebody is waiting for the table.
 */
function Completed({
  invoice,
  onBack,
  onTakeaway,
  onPrint,
}: {
  invoice: InvoiceDto;
  onBack: () => void;
  onTakeaway: () => void;
  onPrint: () => void;
}): JSX.Element {
  const change = invoice.settlement.payments.reduce(
    (total, payment) => total + (payment.void === null ? payment.changePaisa : 0),
    0,
  );
  const credit = invoice.settlement.payments.filter((payment) => payment.void === null && payment.method === 'CREDIT').reduce((total, payment) => total + payment.amountPaisa, 0);
  return (
    <div className="flex flex-1 flex-col justify-center px-6 py-10 sm:px-10">
      <div className="mx-auto w-full max-w-md">
        <span className="bg-ok/12 text-ok-fg grid size-12 place-items-center rounded-card" aria-hidden>
          <Check size={26} strokeWidth={2.6} />
        </span>
        <h2 className="mt-4 text-[28px] leading-tight font-bold tracking-[-0.02em]" role="status">
          {credit > 0 ? 'Settled to customer account' : 'Paid in full'}
        </h2>
        <p className="text-muted mt-1 text-[15px]">
          {invoice.tableName === null ? 'This takeaway order is closed.' : `${invoice.tableName} is free for the next guests.`}
        </p>
        {credit > 0 && <p className="text-text-2 mt-3 text-[14px]">{formatPaisa(credit)} remains owed by the customer. This is a receivable, not money received.</p>}
        <dl className="border-border-3 mt-6 grid grid-cols-2 border-y py-4">
          <div>
            <dt className="text-muted text-[12.5px] font-semibold">Total</dt>
            <dd className="font-serial mt-1 text-[24px] font-bold">{formatPaisa(invoice.grandTotalPaisa)}</dd>
          </div>
          <div>
            <dt className="text-muted text-[12.5px] font-semibold">Change given</dt>
            <dd className={cn('font-serial mt-1 text-[24px] font-bold', change > 0 ? 'text-ok-fg' : 'text-muted-3')}>
              {formatPaisa(change)}
            </dd>
          </div>
        </dl>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <Button size="lg" onClick={onBack}>
            {invoice.orderType === 'TAKEAWAY' ? 'Back to orders' : 'Back to tables'}
          </Button>
          <Button size="lg" variant="secondary" onClick={onTakeaway}>
            New takeaway
          </Button>
          <Button variant="secondary" icon={Printer} className="sm:col-span-2" onClick={onPrint}>
            {invoice.printCount === 0 ? 'Print bill' : `Print again (copy #${String(invoice.printCount + 1)})`}
          </Button>
        </div>
      </div>
    </div>
  );
}

function PreBillPanel({ preBill }: { preBill: PreBillDto | null }): JSX.Element {
  if (preBill === null) return <p className="text-muted text-sm">Nothing to bill.</p>;

  return (
    <section aria-label="Pre-bill items">
      <LineTable
        lines={preBill.lines.map((line) => ({
          key: line.orderItemId,
          name: line.name,
          nameNp: line.nameNp,
          quantity: line.billableQuantity,
          note:
            line.cancelledQuantity > 0
              ? `${String(line.quantity)} ordered, ${String(line.cancelledQuantity)} cancelled`
              : null,
          unitPricePaisa: line.unitPricePaisa,
          promotion: line.promotion,
          lineTotalPaisa: line.lineTotalPaisa,
        }))}
      />
    </section>
  );
}

function InvoicePanel({
  invoice,
  corrections,
  mayCorrect,
}: {
  invoice: InvoiceDto;
  corrections: ReturnType<typeof useCorrections>;
  mayCorrect: boolean;
}): JSX.Element {
  const [reversing, setReversing] = useState<InvoiceDto['settlement']['payments'][number] | null>(
    null,
  );
  return (
    <section aria-label="Invoice">
      <div className="border-ok/40 bg-ok/8 mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-card border px-4 py-2.5">
        <p className="text-ok-fg text-[12.5px] font-semibold">
          Issued {new Date(invoice.issuedAt).toLocaleString()}
        </p>
        <p className="text-muted-2 font-mono text-[11.5px] font-medium">
          Business date {invoice.businessDate}
        </p>
      </div>

      {(invoice.buyer.name !== null || invoice.buyer.pan !== null) && (
        <dl className="border-border-2 bg-surface mb-4 grid grid-cols-3 gap-3 rounded-card border px-4 py-3">
          {invoice.buyer.name !== null && <Fact label="Buyer" value={invoice.buyer.name} />}
          {invoice.buyer.pan !== null && <Fact label="PAN" value={invoice.buyer.pan} mono />}
          {invoice.buyer.address !== null && <Fact label="Address" value={invoice.buyer.address} />}
        </dl>
      )}

      <LineTable
        lines={invoice.lines.map((line) => ({
          key: line.id,
          name: line.description,
          nameNp: line.descriptionNp,
          quantity: line.quantity,
          note: null,
          unitPricePaisa: line.unitPricePaisa,
          promotion: line.promotion,
          lineTotalPaisa: line.lineTotalPaisa,
        }))}
      />

      {invoice.settlement.payments.length > 0 && (
        <div className="border-border-2 bg-surface mt-4 rounded-card border px-4 py-3">
          <p className="text-muted mb-2 text-caption font-semibold">
            Payments
          </p>
          <ul className="flex flex-col gap-1.5">
            {invoice.settlement.payments.map((payment) => (
              <li key={payment.id} className="flex items-baseline justify-between gap-3">
                <span
                  className={cn(
                    'text-[13px] font-medium',
                    payment.void !== null && 'text-muted-2 line-through',
                  )}
                >
                  {payment.method === 'CREDIT' ? 'Credit' : payment.method}
                  {payment.reference !== null && (
                    <span className="text-muted-2 ml-2 font-mono text-[11.5px]">
                      {payment.reference}
                    </span>
                  )}
                  {payment.creditAccountName !== null && (
                    <span className="text-muted-2 ml-2 text-[11.5px]">
                      {payment.creditAccountName}
                    </span>
                  )}
                  <span className="text-muted-2 ml-2 text-[11.5px]">{payment.receivedBy.name}</span>
                  {payment.itemAllocations.map((item) => (
                    <span key={item.invoiceLineId} className="text-muted-2 block text-xs">
                      {item.quantity} ×{' '}
                      {invoice.lines.find((line) => line.id === item.invoiceLineId)?.description} ·{' '}
                      {formatPaisa(item.amountPaisa)}
                    </span>
                  ))}
                  {payment.void !== null && (
                    <span className="text-danger ml-2 block text-[11.5px] font-medium no-underline">
                      Reversed — {payment.void.reason} ({payment.void.voidedBy.name})
                    </span>
                  )}
                </span>
                <span className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      'font-mono text-[13px] font-semibold',
                      payment.void !== null && 'text-muted-2 line-through',
                    )}
                  >
                    {formatPaisa(payment.amountPaisa)}
                    {payment.tenderedPaisa !== null && payment.changePaisa > 0 && (
                      <span className="text-muted-2 ml-2 text-[11px] font-medium">
                        from {formatPaisa(payment.tenderedPaisa)}
                      </span>
                    )}
                  </span>
                  {/*
                   * Offered only while the sale is still open. Once the order
                   * is PAID the money is settled and reversing it is a refund,
                   * which the server refuses and this phase does not build.
                   */}
                  {mayCorrect && payment.void === null && invoice.settlement.remainingPaisa > 0 && (
                    <button
                      type="button"
                      disabled={corrections.isSaving}
                      onClick={() => {
                        setReversing(payment);
                      }}
                      className="text-muted-2 hover:text-danger text-[11.5px] font-medium disabled:opacity-50"
                    >
                      Reverse
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <RefundPanel invoice={invoice} mayRefund={mayCorrect} />
      <CorrectionDialog
        open={reversing !== null}
        title={
          reversing === null
            ? 'Reverse payment'
            : `Reverse ${reversing.method === 'CREDIT' ? 'credit' : reversing.method.toLowerCase()} payment of ${formatPaisa(reversing.amountPaisa)}?`
        }
        consequence={
          reversing === null
            ? ''
            : `The payment stays on the bill, marked reversed, and counts for nothing. The amount still to pay will rise by ${formatPaisa(reversing.amountPaisa)}.`
        }
        confirmLabel="Reverse it"
        busy={corrections.isSaving}
        error={corrections.error}
        onClose={() => {
          setReversing(null);
          corrections.clearError();
        }}
        onConfirm={(reason) => {
          if (reversing === null) return;
          void corrections.voidPayment(reversing.id, reason).then((ok) => {
            if (ok) setReversing(null);
          });
        }}
      />
    </section>
  );
}

interface DisplayLine {
  key: string;
  name: string;
  nameNp: string | null;
  quantity: number;
  note: string | null;
  unitPricePaisa: number;
  promotion?: PromotionSummary | null;
  lineTotalPaisa: number;
}

function LineTable({ lines }: { lines: readonly DisplayLine[] }): JSX.Element {
  return (
    <div className="border-border-2 bg-surface overflow-hidden rounded-card border">
      <table className="w-full">
        <thead className="border-border bg-surface-2 border-b">
          <tr className="text-muted text-caption font-semibold">
            <th className="px-4 py-2.5 text-left">Item</th>
            <th className="px-2 py-2.5 text-right">Qty</th>
            <th className="px-2 py-2.5 text-right">Rate</th>
            <th className="px-4 py-2.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.key} className="border-border/70 border-b last:border-b-0">
              <td className="px-4 py-2.5">
                <span className="text-[14px] font-semibold">{line.name}</span>
                {line.promotion && (
                  <span className="text-accent block text-xs">
                    {line.promotion.name} · {line.promotion.rateBp / 100}% off · normally{' '}
                    {formatPaisa(line.promotion.regularUnitPricePaisa)}
                  </span>
                )}
                {line.nameNp !== null && (
                  <span className="text-muted-2 ml-2 text-[12px]">{line.nameNp}</span>
                )}
                {line.note !== null && (
                  <span className="text-muted-2 block text-[11.5px]">{line.note}</span>
                )}
              </td>
              <td className="px-2 py-2.5 text-right font-mono text-[13.5px] font-semibold">
                {line.quantity}
              </td>
              <td className="text-muted-2 px-2 py-2.5 text-right font-mono text-[13px]">
                {formatPaisa(line.unitPricePaisa)}
              </td>
              <td className="px-4 py-2.5 text-right font-mono text-[13.5px] font-semibold">
                {formatPaisa(line.lineTotalPaisa)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Fact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}): JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-muted text-caption font-semibold">
        {label}
      </dt>
      <dd className={cn('truncate text-[13px] font-semibold', mono && 'font-mono')}>{value}</dd>
    </div>
  );
}

/**
 * Bills that were issued for this order and then withdrawn.
 *
 * Shown on the billing screen itself rather than tucked into a history nobody
 * opens, because the question it answers is asked here: "I printed a bill for
 * this table, why is it asking me to bill it again?" The answer is a number, a
 * reason and a name.
 *
 * The number is stated as spent on purpose. An invoice series with a reused
 * number is a series nobody can audit, and a cashier who understands that the
 * next bill will say #13 does not phone anyone about the gap.
 */
function VoidedBills({ invoices }: { invoices: readonly VoidedInvoiceDto[] }): JSX.Element | null {
  if (invoices.length === 0) return null;

  return (
    <div className="border-danger/40 bg-danger/10 mb-4 rounded-card border px-4 py-3">
      <p className="text-danger-fg text-caption font-semibold">
        {invoices.length === 1 ? 'Voided bill' : 'Voided bills'}
      </p>
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {invoices.map((voided) => (
          <li key={voided.id} className="text-[12.5px] leading-relaxed">
            <span className="text-danger-fg font-mono font-semibold">
              #{voided.invoiceNumber} · {voided.fiscalYearLabel}
            </span>{' '}
            <span className="text-muted-2 font-mono">{formatPaisa(voided.grandTotalPaisa)}</span>
            <span className="text-danger-fg/90 block font-medium">
              {voided.reason} — {voided.voidedBy.name}, {new Date(voided.voidedAt).toLocaleString()}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted mt-1.5 text-[11.5px]">
        {invoices.length === 1 ? 'That number is' : 'Those numbers are'} used up and will never be
        reissued.
      </p>
    </div>
  );
}
