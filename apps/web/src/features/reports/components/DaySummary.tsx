import type { JSX } from 'react';
import type { DailyReportResponse } from '@nayaro/shared';
import { Card } from '@/components/ui/Card';
import { cn } from '@/lib/utils';
import { formatRupees } from '@/lib/money';
import { METHOD_LABEL } from './ReportParts';

/**
 * The whole day in one look: one plain sentence, then money in, money out and
 * what is left, then how customers paid and what sold best.
 *
 * Deliberately quiet: neutral text throughout, and colour only where it means
 * something - a red figure when the day ran short. Nothing here is decoration.
 */
export function DaySummary({
  report,
  isToday,
}: {
  readonly report: DailyReportResponse;
  readonly isToday: boolean;
}): JSX.Element {
  const { sales, expenses, refunds, payments, items } = report;
  const moneyIn = sales.grandTotalPaisa;
  const moneyOut = expenses.totalPaisa + refunds.totalPaisa;
  const left = expenses.salesLessRefundsAndExpensesPaisa;
  const short = left < 0;
  const best = [...items].sort((a, b) => b.quantity - a.quantity)[0];
  const dishesSold = items.reduce((sum, item) => sum + item.quantity, 0);
  const paidTotal = payments.byMethod.reduce((sum, row) => sum + row.amountPaisa, 0);
  const dayWord = isToday ? 'Today' : 'This day';

  return (
    <Card>
      <div className="px-6 pt-6 pb-5">
        <p className="text-muted text-body font-semibold">{dayWord} in one look</p>
        <p className="text-text-2 mt-1 max-w-3xl text-[1.25rem] leading-8">
          {sales.invoiceCount === 0 ? (
            'No bills yet. Sales will appear here as soon as the first bill is issued.'
          ) : (
            <>
              {dayWord} you sold <b className="text-text font-bold">{formatRupees(moneyIn)}</b> from{' '}
              <b className="text-text font-bold">
                {sales.invoiceCount} bill{sales.invoiceCount === 1 ? '' : 's'}
              </b>
              .{' '}
              {moneyOut === 0 ? (
                'Nothing was spent, so all of it is yours.'
              ) : short ? (
                <>
                  <b className="text-text font-bold">{formatRupees(moneyOut)}</b> went out, so the
                  day is <b className="text-danger-fg font-bold">{formatRupees(-left)} short</b>.
                </>
              ) : (
                <>
                  After spending <b className="text-text font-bold">{formatRupees(moneyOut)}</b>,{' '}
                  <b className="text-text font-bold">{formatRupees(left)}</b> is left.
                </>
              )}
            </>
          )}
        </p>
      </div>

      <div className="border-border divide-border grid grid-cols-1 divide-y border-y md:grid-cols-3 md:divide-x md:divide-y-0">
        <Figure
          label="Money came in"
          value={formatRupees(moneyIn)}
          note={
            sales.invoiceCount === 0
              ? 'No bills yet'
              : `${String(sales.invoiceCount)} bill${sales.invoiceCount === 1 ? '' : 's'} · about ${formatRupees(sales.averageBillPaisa)} each`
          }
        />
        <Figure
          label="Money went out"
          value={formatRupees(moneyOut)}
          note={`${formatRupees(expenses.totalPaisa)} expenses · ${formatRupees(refunds.totalPaisa)} refunds`}
        />
        <Figure
          label={short ? 'Short for the day' : 'Money left'}
          value={formatRupees(Math.abs(left))}
          note={short ? 'More went out than came in' : 'Came in minus went out'}
          danger={short}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 px-6 py-5 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <p className="text-muted mb-3 text-body font-semibold">How customers paid</p>
          {payments.byMethod.length === 0 ? (
            <p className="text-muted-2 text-body">No payments yet.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
              {payments.byMethod.map((row) => (
                <div key={row.method}>
                  <dt className="text-muted text-body">
                    {METHOD_LABEL[row.method]}
                    {paidTotal > 0 && (
                      <span className="text-muted-2 ml-1.5">
                        {Math.round((row.amountPaisa / paidTotal) * 100)}%
                      </span>
                    )}
                  </dt>
                  <dd className="text-text text-[1.125rem] font-bold tabular-nums">
                    {formatRupees(row.amountPaisa)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {payments.outstandingPaisa > 0 && (
            <p className="text-warn-fg mt-3 text-body font-semibold">
              {formatRupees(payments.outstandingPaisa)} not paid yet on{' '}
              {payments.unpaidInvoiceCount} bill
              {payments.unpaidInvoiceCount === 1 ? '' : 's'}
            </p>
          )}
        </div>

        <dl className="border-border grid grid-cols-2 gap-6 lg:border-l lg:pl-6">
          <div>
            <dt className="text-muted text-body font-semibold">Best seller</dt>
            <dd className="text-text mt-1 truncate text-[1.125rem] font-bold" title={best?.name}>
              {best?.name ?? '—'}
            </dd>
            <dd className="text-muted-2 text-body">
              {best === undefined ? 'Nothing sold yet' : `${String(best.quantity)} sold`}
            </dd>
          </div>
          <div>
            <dt className="text-muted text-body font-semibold">Dishes sold</dt>
            <dd className="text-text mt-1 text-[1.125rem] font-bold tabular-nums">{dishesSold}</dd>
            <dd className="text-muted-2 text-body">
              {items.length} different item{items.length === 1 ? '' : 's'}
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

function Figure({
  label,
  value,
  note,
  danger = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly note: string;
  readonly danger?: boolean;
}): JSX.Element {
  return (
    <div className="px-6 py-5">
      <p className="text-muted text-body font-semibold">{label}</p>
      <p
        className={cn(
          'mt-1 text-[2rem] leading-10 font-bold tracking-tight tabular-nums',
          danger ? 'text-danger-fg' : 'text-text',
        )}
      >
        {value}
      </p>
      <p className="text-muted-2 mt-0.5 text-body">{note}</p>
    </div>
  );
}
