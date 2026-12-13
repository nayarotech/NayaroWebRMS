import type { JSX } from 'react';
import { Link } from 'react-router';
import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, Banknote, BellRing, ChefHat, Grid3x3, Receipt } from 'lucide-react';
import { Serial, Stamp } from '@/components/ui/Marks';
import type { PaymentMethod, SalesOverviewResponse } from '@nayaro/shared';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { ErrorState, LoadingState, EmptyState } from '@/components/ui/States';
import { BarChart, RankedBars } from '@/components/charts/BarChart';
import { formatCompactPaisa, formatPaisa, formatRupees } from '@/lib/money';
import { formatShortDay, formatTime } from '@/lib/dates';
import { useInvoiceHistory } from '@/features/history/hooks/useInvoiceHistory';
import { cn } from '@/lib/utils';

export const PAYMENT_LABELS: Readonly<Record<PaymentMethod, string>> = {
  CASH: 'Cash',
  QR: 'QR / wallet',
  CARD: 'Card',
  CREDIT: 'Customer credit',
};

function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function Change({ value, label }: { value: number | null; label: string }): JSX.Element {
  if (value === null) return <span>{label}</span>;
  const up = value >= 0;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn('inline-flex items-center font-semibold', up ? 'text-ok-fg' : 'text-danger-fg')}>
        {up ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
        {Math.abs(value)}%
      </span>
      {label}
    </span>
  );
}

export function OverviewView({
  overview,
}: {
  overview: UseQueryResult<SalesOverviewResponse, Error>;
}): JSX.Element {
  if (overview.isPending) return <LoadingState label="Loading today’s figures…" />;
  if (overview.data === undefined) {
    return (
      <Card>
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      </Card>
    );
  }
  const data = overview.data;
  const today = data.days[data.days.length - 1]!;
  const sameDayLastWeek = data.days[data.days.length - 8];
  const average = today.invoiceCount === 0 ? 0 : Math.round(today.salesPaisa / today.invoiceCount);
  const { live } = data;
  // Usual trading hours, widened to any hour that had a bill: a late-night
  // sale must never drop off the chart.
  const soldHours = data.hourly.filter((slot) => slot.invoiceCount > 0).map((slot) => slot.hour);
  const firstHour = Math.min(7, ...soldHours);
  const lastHour = Math.max(23, ...soldHours);
  const busiestHours = data.hourly.filter((slot) => slot.hour >= firstHour && slot.hour <= lastHour);

  const change =
    sameDayLastWeek === undefined ? null : percentChange(today.salesPaisa, sameDayLastWeek.salesPaisa);
  const kitchenQueue = live.kitchen.NEW + live.kitchen.PREPARING;

  return (
    <>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* The lead: today's money, with the fortnight it sits in. */}
        <Card className="overflow-hidden">
          <div className="grid gap-x-8 gap-y-5 px-5 pt-5 pb-4 md:grid-cols-[auto_minmax(0,1fr)]">
            <div className="min-w-[220px]">
              <p className="text-muted text-caption font-medium">Sales today</p>
              <p className="mt-1 text-[2.5rem] leading-none font-bold tracking-[-0.03em]">
                {formatRupees(today.salesPaisa)}
              </p>
              <p className="text-muted mt-2 text-caption">
                <Change value={change} label="vs same day last week" />
              </p>
              <dl className="border-border mt-5 grid grid-cols-2 gap-4 border-t pt-4">
                <div>
                  <dt className="text-muted text-caption">Bills</dt>
                  <dd className="text-[20px] font-semibold">{today.invoiceCount}</dd>
                </div>
                <div>
                  <dt className="text-muted text-caption">Average bill</dt>
                  <dd className="text-[20px] font-semibold">{formatRupees(average)}</dd>
                </div>
              </dl>
            </div>
            <div className="min-w-0">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <p className="text-text-2 text-caption font-semibold">Last 14 business days</p>
                <Link to="?view=reports" className="text-accent-text text-caption font-semibold hover:underline">
                  Full report
                </Link>
              </div>
              <BarChart
                label="Sales by business day"
                height={200}
                data={data.days.map((day) => ({
                  key: day.businessDate,
                  label: formatShortDay(day.businessDate),
                  value: day.salesPaisa,
                  title: formatShortDay(day.businessDate),
                  detail: `${formatPaisa(day.salesPaisa)} · ${String(day.invoiceCount)} bills`,
                  highlight: day.businessDate === data.businessDate,
                }))}
                formatAxis={formatCompactPaisa}
                labelEvery={2}
              />
            </div>
          </div>
        </Card>

        {/* Right now: what needs someone on the floor and in the kitchen. */}
        <Card>
          <CardHeader title="Right now" description="Live from the floor and the kitchen." />
          <ul className="divide-border divide-y border-t border-border">
            <LiveRow
              to="/tables"
              icon={Grid3x3}
              label="Tables in service"
              value={live.occupiedTables}
              detail={`${String(live.openTakeaways)} takeaway open`}
            />
            <LiveRow
              to="/tables"
              icon={Banknote}
              label="Awaiting payment"
              value={live.awaitingPayment}
              tone={live.awaitingPayment > 0 ? 'text-status-payment' : undefined}
              detail={live.awaitingPayment > 0 ? 'Bills issued, money not yet taken' : 'Nothing owed'}
            />
            <LiveRow
              to="/kitchen"
              icon={ChefHat}
              label="Kitchen queue"
              value={kitchenQueue}
              tone={kitchenQueue > 0 ? 'text-status-preparing' : undefined}
              detail={`${String(live.kitchen.NEW)} new · ${String(live.kitchen.PREPARING)} cooking`}
            />
            <LiveRow
              to="/kitchen"
              icon={BellRing}
              label="Ready to serve"
              value={live.kitchen.READY}
              tone={live.kitchen.READY > 0 ? 'text-status-ready' : undefined}
              detail={live.kitchen.READY > 0 ? 'Food waiting at the pass' : 'Nothing waiting'}
            />
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Today by hour" description="When today’s bills were issued." />
          <CardBody>
            <BarChart
              label="Today's sales by hour"
              height={170}
              data={busiestHours.map((slot) => ({
                key: String(slot.hour),
                label: `${String(slot.hour % 12 === 0 ? 12 : slot.hour % 12)}${slot.hour < 12 ? 'a' : 'p'}`,
                value: slot.salesPaisa,
                title: `${String(slot.hour).padStart(2, '0')}:00 – ${String(slot.hour + 1).padStart(2, '0')}:00`,
                detail: `${formatPaisa(slot.salesPaisa)} · ${String(slot.invoiceCount)} bills`,
              }))}
              formatAxis={formatCompactPaisa}
              labelEvery={2}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Payment mix" description="Money received over the last 14 days." />
          <CardBody>
            {data.paymentMix.length === 0 ? (
              <EmptyState title="No payments yet" className="py-8" />
            ) : (
              <RankedBars
                formatValue={formatRupees}
                rows={data.paymentMix.map((row) => ({
                  key: row.method,
                  label: PAYMENT_LABELS[row.method],
                  value: row.amountPaisa,
                }))}
              />
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <RecentBills />
        <Card>
          <CardHeader title="Top dishes" description="By sales over the last 14 days." />
          <CardBody>
            {data.topItems.length === 0 ? (
              <EmptyState title="No sales yet" className="py-8" />
            ) : (
              <RankedBars
                formatValue={formatRupees}
                rows={data.topItems.slice(0, 6).map((item) => ({
                  key: item.name,
                  label: item.name,
                  value: item.salesPaisa,
                  note: `${String(item.quantity)} sold`,
                }))}
              />
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function LiveRow({
  to,
  icon: Icon,
  label,
  value,
  detail,
  tone,
}: {
  to: string;
  icon: typeof Grid3x3;
  label: string;
  value: number;
  detail: string;
  tone?: string | undefined;
}): JSX.Element {
  return (
    <li>
      <Link to={to} className="hover:bg-surface-2 flex items-center gap-3 px-5 py-3 transition-colors">
        <Icon aria-hidden size={17} strokeWidth={2.2} className={cn('shrink-0', tone ?? 'text-muted-3')} />
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium">{label}</p>
          <p className="text-muted truncate text-caption">{detail}</p>
        </div>
        <span className={cn('text-[22px] font-bold', tone ?? 'text-text')}>{value}</span>
      </Link>
    </li>
  );
}

function RecentBills(): JSX.Element {
  const history = useInvoiceHistory({ date: null, status: 'ALL', q: '' });
  const invoices = history.data?.invoices.slice(0, 6) ?? [];
  return (
    <Card>
      <CardHeader
        title="Recent bills"
        actions={
          <Link to="/bills" className="text-accent-text text-caption font-semibold hover:underline">
            All bills
          </Link>
        }
      />
      {history.isPending ? (
        <LoadingState className="py-10" />
      ) : invoices.length === 0 ? (
        <EmptyState icon={Receipt} title="No bills today yet" className="py-10" />
      ) : (
        <ul className="divide-border divide-y">
          {invoices.map((invoice) => (
            <li key={invoice.id}>
              <Link
                to={`/billing/${invoice.orderId}`}
                className="hover:bg-surface-2 flex items-center gap-4 px-5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2">
                    <span className="font-semibold">{invoice.tableName ?? 'Takeaway'}</span>
                    <Serial prefix="Bill" tone="muted">
                      {invoice.invoiceNumber}
                    </Serial>
                  </p>
                  <p className="text-muted text-caption">
                    {formatTime(invoice.issuedAt)} · {invoice.issuedBy.name}
                  </p>
                </div>
                <InvoiceState status={invoice.status} settlement={invoice.settlementStatus} />
                <span className="w-28 text-right font-semibold">
                  {formatPaisa(invoice.grandTotalPaisa)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function InvoiceState({ status, settlement }: { status: string; settlement: string }): JSX.Element {
  if (status === 'VOID') return <Stamp tone="void" size="sm" tilt={false}>Void</Stamp>;
  if (settlement === 'PAID') return <Stamp tone="paid" size="sm" tilt={false}>Paid</Stamp>;
  if (settlement === 'PARTIAL') return <Stamp tone="warning" size="sm" tilt={false}>Part paid</Stamp>;
  return <Stamp tone="warning" size="sm" tilt={false}>Unpaid</Stamp>;
}
