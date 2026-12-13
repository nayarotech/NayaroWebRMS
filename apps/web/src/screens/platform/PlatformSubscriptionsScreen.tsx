import { useState, type JSX } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { featureDefinition, formatPlanPrice, type PlatformPaymentRow, type SubscriptionStatus } from '@nayaro/shared';
import { Page, PageBody, PageHeader } from '@/components/layout/Page';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Field';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { platformApi } from '@/features/platform/platformApi';
import { ApiRequestError } from '@/services/apiClient';
import { formatDate, formatDateTime } from '@/lib/dates';

export const STATUS_TONES: Readonly<Record<SubscriptionStatus, { label: string; tone: BadgeTone }>> = {
  TRIALING: { label: 'Trial', tone: 'accent' },
  ACTIVE: { label: 'Active', tone: 'success' },
  PAYMENT_PENDING: { label: 'Payment pending', tone: 'warning' },
  PAST_DUE: { label: 'Past due', tone: 'warning' },
  GRACE: { label: 'Grace', tone: 'warning' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
};

function planName(code: string | null): string {
  return code === null ? '—' : code.charAt(0) + code.slice(1).toLowerCase();
}

/** Subscriptions across every restaurant: trials, conversions, money waiting to be confirmed. */
export function PlatformSubscriptionsScreen(): JSX.Element {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const metrics = useQuery({ queryKey: ['platform', 'subs', 'metrics'], queryFn: platformApi.subscriptionMetrics });
  const rows = useQuery({
    queryKey: ['platform', 'subs', 'rows', status, q],
    queryFn: () => platformApi.subscriptions(status || undefined, q.trim() || undefined),
  });

  return (
    <Page>
      <PageHeader
        title="Subscriptions"
        description="Plans, trials and subscription payments. Nothing here charges anyone: payments are confirmed by hand."
      />
      <PageBody>
        {metrics.isPending ? (
          <LoadingState />
        ) : metrics.isError ? (
          <ErrorState error={metrics.error} onRetry={() => void metrics.refetch()} />
        ) : (
          <section aria-label="Key figures" className="border-border bg-surface grid grid-cols-2 rounded-card border sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Active trials', String(metrics.data.trials.active), `${String(metrics.data.trials.newLast7Days)} new this week`],
              ['Trials ending in 3 days', String(metrics.data.trials.endingIn3Days), `${String(metrics.data.trials.extended)} extended so far`],
              [
                'Trial conversion',
                metrics.data.trials.conversionRate === null ? '—' : `${String(Math.round(metrics.data.trials.conversionRate * 100))}%`,
                `${String(metrics.data.trials.converted)} converted · ${String(metrics.data.trials.expired)} expired`,
              ],
              [
                'Days to convert',
                metrics.data.trials.averageDaysToConvert === null ? '—' : metrics.data.trials.averageDaysToConvert.toFixed(1),
                'Average, converted trials',
              ],
              ['Monthly recurring', formatPlanPrice(metrics.data.revenue.monthlyRecurringPaisa), 'Active paid plans, current prices'],
              ['Payments to confirm', String(metrics.data.pendingPayments), 'Reported by restaurants'],
            ].map(([label, value, note], index) => (
              <div key={label} className={`border-border p-4 ${index > 0 ? 'border-l' : ''} max-sm:odd:border-l-0`}>
                <p className="text-muted text-caption font-medium">{label}</p>
                <p className="font-serial mt-1 text-title font-bold">{value}</p>
                <p className="text-muted-2 mt-0.5 text-[12px]">{note}</p>
              </div>
            ))}
          </section>
        )}

        <PaymentQueue />

        {metrics.data !== undefined && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="What trials use" description="Restaurants on a trial that used each feature in the last 30 days." />
              <CardBody>
                {metrics.data.trialFeatureAdoption.length === 0 ? (
                  <p className="text-muted text-body">No trial usage recorded yet.</p>
                ) : (
                  <ul className="divide-border divide-y text-body">
                    {metrics.data.trialFeatureAdoption.slice(0, 12).map((row) => (
                      <li key={row.key} className="flex justify-between py-1.5">
                        <span>{featureDefinition(row.key).label}</span>
                        <span className="font-serial font-semibold">{row.restaurants}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Verified payments by month" description="Subscription money confirmed by Nayaro." />
              <CardBody>
                {metrics.data.revenue.byMonth.length === 0 ? (
                  <p className="text-muted text-body">No verified payments yet.</p>
                ) : (
                  <ul className="divide-border divide-y text-body">
                    {metrics.data.revenue.byMonth.map((row) => (
                      <li key={row.month} className="flex justify-between py-1.5">
                        <span>{row.month}</span>
                        <span className="text-muted">
                          {row.payments} payment{row.payments === 1 ? '' : 's'} ·{' '}
                          <span className="font-serial text-text font-semibold">{formatPlanPrice(row.amountPaisa)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>
        )}

        <Card>
          <CardHeader
            title="Restaurants"
            actions={
              <div className="flex flex-wrap gap-2">
                <Input
                  aria-label="Search restaurants"
                  placeholder="Name or workspace"
                  value={q}
                  onChange={(event) => {
                    setQ(event.target.value);
                  }}
                  className="w-48"
                />
                <Select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value);
                  }}
                  className="w-44"
                >
                  <option value="">Every status</option>
                  {Object.entries(STATUS_TONES).map(([value, { label }]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </div>
            }
          />
          {rows.isPending ? (
            <LoadingState />
          ) : rows.isError ? (
            <ErrorState error={rows.error} onRetry={() => void rows.refetch()} />
          ) : (
            <div className="overflow-x-auto">
              <table className="ny-table min-w-[820px]">
                <thead>
                  <tr>
                    <th className="text-left">Restaurant</th>
                    <th className="text-left">Status</th>
                    <th className="text-left">Plan</th>
                    <th className="text-left">Access changes</th>
                    <th className="text-left">Recommended</th>
                    <th className="text-right">Payments to confirm</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.data.rows.map((row) => (
                    <tr key={row.restaurantId}>
                      <td>
                        <Link to={`/admin/restaurants/${row.restaurantId}`} className="font-semibold hover:underline">
                          {row.name}
                        </Link>
                        <span className="text-muted block text-caption">{row.workspace}</span>
                      </td>
                      <td>
                        <Badge tone={STATUS_TONES[row.status].tone}>{STATUS_TONES[row.status].label}</Badge>
                        {row.access === 'READ_ONLY' && <span className="text-muted ml-1.5 text-caption">read-only</span>}
                      </td>
                      <td>
                        {row.status === 'TRIALING' ? 'Full access' : planName(row.planCode)}
                        {row.interval !== null && <span className="text-muted"> · {row.interval === 'YEAR' ? 'yearly' : 'monthly'}</span>}
                        {row.grandfathered && <span className="text-muted block text-caption">existing customer</span>}
                        {row.scheduledPlanCode !== null && (
                          <span className="text-accent-text block text-caption">→ {planName(row.scheduledPlanCode)}</span>
                        )}
                      </td>
                      <td>{row.accessEndsAt === null ? '—' : formatDate(row.accessEndsAt)}</td>
                      <td>{planName(row.recommendedPlanCode)}</td>
                      <td className="font-serial text-right">{row.pendingPayments || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </PageBody>
    </Page>
  );
}

/** Reported payments waiting for someone at Nayaro to check the money arrived. */
function PaymentQueue(): JSX.Element {
  const queryClient = useQueryClient();
  const payments = useQuery({
    queryKey: ['platform', 'subs', 'payments'],
    queryFn: () => platformApi.subscriptionPayments('PENDING'),
  });
  const [rejecting, setRejecting] = useState<PlatformPaymentRow | null>(null);
  const [reason, setReason] = useState('');
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['platform', 'subs'] });
  };
  const verify = useMutation({ mutationFn: (id: string) => platformApi.verifyPayment(id), onSettled: refresh });
  const reject = useMutation({
    mutationFn: ({ id, why }: { id: string; why: string }) => platformApi.rejectPayment(id, why),
    onSettled: refresh,
    onSuccess: () => {
      setRejecting(null);
      setReason('');
    },
  });
  const error = verify.error ?? reject.error;

  return (
    <Card>
      <CardHeader
        title="Payments to confirm"
        description="Confirm only after the money is in Nayaro’s account. Confirming starts or renews the restaurant’s plan."
      />
      {error !== null && (
        <CardBody>
          <InlineAlert>{error instanceof ApiRequestError ? error.message : 'That did not work. Try again.'}</InlineAlert>
        </CardBody>
      )}
      {payments.isPending ? (
        <LoadingState />
      ) : payments.isError ? (
        <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
      ) : payments.data.payments.length === 0 ? (
        <CardBody>
          <p className="text-muted text-body">Nothing waiting.</p>
        </CardBody>
      ) : (
        <ul className="divide-border border-border divide-y border-t">
          {payments.data.payments.map((payment) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-body">
              <div className="min-w-0 flex-1">
                <Link to={`/admin/restaurants/${payment.restaurantId}`} className="font-semibold hover:underline">
                  {payment.restaurantName}
                </Link>
                <p className="text-muted text-caption">
                  {planName(payment.planCode)} · {payment.interval === 'YEAR' ? 'yearly' : 'monthly'} ·{' '}
                  {payment.method.replace('_', ' ').toLowerCase()} · ref {payment.reference ?? '—'} · reported{' '}
                  {formatDateTime(payment.createdAt)}
                </p>
              </div>
              <span className="font-serial font-bold">{formatPlanPrice(payment.amountPaisa)}</span>
              {rejecting?.id === payment.id ? (
                <form
                  className="flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    reject.mutate({ id: payment.id, why: reason.trim() });
                  }}
                >
                  <Input
                    aria-label="Why it is rejected"
                    placeholder="Why (the restaurant sees this)"
                    value={reason}
                    onChange={(event) => {
                      setReason(event.target.value);
                    }}
                    className="w-64"
                  />
                  <Button type="submit" variant="danger" size="sm" disabled={reason.trim().length < 3} loading={reject.isPending}>
                    Reject
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setRejecting(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <span className="flex gap-2">
                  <Button size="sm" loading={verify.isPending && verify.variables === payment.id} onClick={() => verify.mutate(payment.id)}>
                    Money received
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setRejecting(payment)}>
                    Reject
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
