import { useState, type JSX, type ReactNode } from 'react';
import {
  featureDefinition,
  formatPlanPrice,
  type BillingInterval,
  type PlanCode,
  type PlanDto,
  type ReportPaymentRequest,
  type SubscriptionDetail,
  type SubscriptionSummary,
} from '@nayaro/shared';
import { ArrowRight, Check, Minus } from 'lucide-react';
import { Page, PageBody, PageHeader } from '@/components/layout/Page';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Field, Input, Select } from '@/components/ui/Field';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { IntervalToggle, PlanColumns, priceFor } from '@/features/subscription/components/PlanTable';
import {
  useChoosePlan,
  usePlanPreview,
  useReportPayment,
  useSubscriptionDetail,
} from '@/features/subscription/hooks/useSubscription';
import { ApiRequestError } from '@/services/apiClient';
import { formatDate, formatDateTime } from '@/lib/dates';

const STATUS_LABELS: Readonly<Record<SubscriptionSummary['status'], { label: string; tone: BadgeTone }>> = {
  TRIALING: { label: 'Free trial', tone: 'accent' },
  ACTIVE: { label: 'Active', tone: 'success' },
  PAYMENT_PENDING: { label: 'Payment being verified', tone: 'warning' },
  PAST_DUE: { label: 'Payment due', tone: 'warning' },
  GRACE: { label: 'Grace period', tone: 'warning' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Ended', tone: 'neutral' },
};

const METHODS: readonly { value: ReportPaymentRequest['method']; label: string }[] = [
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'WALLET_MANUAL', label: 'eSewa, Khalti or Fonepay transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CASH', label: 'Cash to Nayaro' },
];

function intervalWord(interval: BillingInterval | null): string {
  return interval === 'YEAR' ? 'yearly' : 'monthly';
}

function messageOf(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'Something went wrong. Try again.';
}

/** The owner's subscription: where the restaurant stands, which plan fits, and how to pay for it. */
export function SubscriptionScreen(): JSX.Element {
  const detail = useSubscriptionDetail();
  const [interval, setInterval] = useState<BillingInterval>('MONTH');
  const [selected, setSelected] = useState<PlanCode | null>(null);

  if (detail.isPending) return <LoadingState label="Loading your subscription…" />;
  if (detail.isError) {
    return (
      <Page>
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
      </Page>
    );
  }
  const data = detail.data;
  const { summary, catalogue, recommendation } = data;
  const pendingPayment = data.payments.find((payment) => payment.status === 'PENDING') ?? null;
  const current = summary.isTrial ? null : summary.planCode;

  return (
    <Page>
      <PageHeader
        title="Subscription"
        description="Your plan, your trial and your payments to Nayaro. Customer payments are never mixed in here."
      />
      <PageBody>
        <StatusPanel data={data} />

        <Card>
          <CardHeader
            title="Plans"
            description={
              summary.isTrial
                ? 'Choose before your trial ends and the remaining trial days are kept.'
                : 'Upgrades start when the payment is confirmed. Smaller plans start when your paid period ends.'
            }
            actions={<IntervalToggle value={interval} onChange={setInterval} />}
          />
          <CardBody>
            <PlanColumns
              catalogue={catalogue}
              interval={interval}
              current={current}
              highlight={summary.isTrial || summary.access === 'READ_ONLY' ? (recommendation?.planCode ?? null) : null}
              action={(plan) => (
                <PlanAction
                  plan={plan}
                  interval={interval}
                  current={current}
                  summary={summary}
                  selected={selected === plan.code}
                  onSelect={() => {
                    setSelected(plan.code);
                  }}
                />
              )}
            />
          </CardBody>
        </Card>

        {selected !== null && (
          <ChangePanel
            key={`${selected}-${interval}`}
            planCode={selected}
            interval={interval}
            detail={data}
            onClose={() => {
              setSelected(null);
            }}
          />
        )}

        {pendingPayment === null && summary.scheduledPlanCode !== null && selected === null && (
          <ReportPaymentCard
            planCode={summary.scheduledPlanCode}
            interval={data.summary.scheduledInterval ?? interval}
            detail={data}
          />
        )}

        <div className="grid gap-5 xl:grid-cols-2">
          <PaymentsCard detail={data} />
          <HistoryCard detail={data} />
        </div>
      </PageBody>
    </Page>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-muted text-caption font-medium">{label}</dt>
      <dd className="mt-1 text-heading font-semibold tracking-[-0.01em]">{children}</dd>
    </div>
  );
}

function StatusPanel({ data }: { data: SubscriptionDetail }): JSX.Element {
  const { summary, recommendation, catalogue } = data;
  const status = STATUS_LABELS[summary.status];
  const planName = summary.isTrial ? 'Full access (trial)' : (summary.planName ?? 'No plan');
  const scheduled = catalogue.plans.find((plan) => plan.code === summary.scheduledPlanCode);
  // A recommendation helps someone choosing: during the trial or after it ends.
  const choosing = summary.isTrial || summary.access === 'READ_ONLY';
  const recommended = choosing ? catalogue.plans.find((plan) => plan.code === recommendation?.planCode) : undefined;

  let headline: string;
  if (summary.access === 'READ_ONLY') {
    headline = 'Your restaurant is read-only. Choose a plan to take new orders again.';
  } else if (summary.isTrial) {
    headline = `You’re enjoying full access to Nayaro RMS. ${String(summary.trialDaysLeft ?? 0)} day${summary.trialDaysLeft === 1 ? '' : 's'} remaining.`;
  } else if (summary.grandfathered) {
    headline = 'Your restaurant keeps every feature it had before plans were introduced.';
  } else {
    headline = `${summary.planName ?? 'Your plan'}, billed ${intervalWord(summary.interval)}.`;
  }

  return (
    <section
      aria-label="Current subscription"
      className="border-border bg-surface grid rounded-card border lg:grid-cols-12"
    >
      <div className="p-5 lg:col-span-8 lg:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          {summary.grandfathered && <Badge>Existing customer</Badge>}
        </div>
        <p className="mt-3 max-w-2xl text-title font-semibold tracking-[-0.02em] text-balance">{headline}</p>
        <dl className="border-border mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-4 sm:grid-cols-4">
          <Figure label="Plan">{planName}</Figure>
          {summary.isTrial ? (
            <Figure label="Trial ends">{summary.trialEndsAt === null ? '—' : formatDate(summary.trialEndsAt, summary.timezone)}</Figure>
          ) : (
            <Figure label="Paid through">
              {summary.currentPeriodEnd === null ? 'No end date' : formatDate(summary.currentPeriodEnd, summary.timezone)}
            </Figure>
          )}
          {summary.limits.map((limit) => (
            <Figure key={limit.key} label={limit.label}>
              <span className="font-serial">
                {limit.used}
                <span className="text-muted font-medium"> / {limit.limit === null ? 'no limit' : limit.limit}</span>
              </span>
            </Figure>
          ))}
        </dl>
        {scheduled !== undefined && summary.scheduledChangeAt !== null && (
          <p className="text-text-2 mt-4 flex items-center gap-2 text-body">
            <ArrowRight size={16} aria-hidden className="text-accent shrink-0" />
            {scheduled.name} starts {formatDate(summary.scheduledChangeAt, summary.timezone)}
            {summary.status !== 'ACTIVE' || summary.isTrial ? ', once your payment is confirmed.' : '.'}
          </p>
        )}
      </div>
      <div className="border-border bg-surface-2 rounded-b-card border-t p-5 lg:col-span-4 lg:rounded-r-card lg:rounded-bl-none lg:border-t-0 lg:border-l lg:p-6">
        {recommended !== undefined && recommendation !== null ? (
          <>
            <p className="text-muted text-caption font-semibold">Recommended for you</p>
            <p className="mt-1 text-title font-bold tracking-[-0.02em]">{recommended.name}</p>
            <ul className="mt-3 space-y-1.5 text-body">
              {recommendation.reasons.map((reason) => (
                <li key={reason} className="text-text-2 flex gap-2">
                  <Check size={15} strokeWidth={2.4} aria-hidden className="text-accent mt-0.5 shrink-0" />
                  {reason}
                </li>
              ))}
            </ul>
            <p className="text-muted mt-3 text-caption">
              The smallest plan that covers what your team used. You can choose any plan.
            </p>
          </>
        ) : (
          <>
            <p className="text-muted text-caption font-semibold">{choosing ? 'Recommendation' : 'Changing plans'}</p>
            <p className="text-text-2 mt-1 text-body">
              {choosing
                ? 'Once your team has used Nayaro RMS for a few days, we suggest the plan that fits what you actually use.'
                : 'Moving to a smaller plan starts when your paid period ends. Records made with features you drop stay readable.'}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function PlanAction({
  plan,
  interval,
  current,
  summary,
  selected,
  onSelect,
}: {
  plan: PlanDto;
  interval: BillingInterval;
  current: PlanCode | null;
  summary: SubscriptionSummary;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const isCurrent =
    current === plan.code &&
    (summary.interval === interval || summary.interval === null) &&
    summary.access === 'FULL';
  const scheduled = summary.scheduledPlanCode === plan.code;
  if (isCurrent && summary.grandfathered) {
    return (
      <Button variant="secondary" size="lg" className="w-full" disabled>
        Current plan
      </Button>
    );
  }
  return (
    <Button
      variant={selected ? 'primary' : 'secondary'}
      size="lg"
      className="w-full"
      disabled={priceFor(plan, interval) === null}
      onClick={onSelect}
    >
      {isCurrent ? `Renew ${plan.name}` : scheduled ? `${plan.name} chosen` : `Choose ${plan.name}`}
    </Button>
  );
}

/** Before anything changes: what the move adds, what it removes, when it starts, what it costs. */
function ChangePanel({
  planCode,
  interval,
  detail,
  onClose,
}: {
  planCode: PlanCode;
  interval: BillingInterval;
  detail: SubscriptionDetail;
  onClose: () => void;
}): JSX.Element {
  const preview = usePlanPreview({ planCode, interval });
  const choose = useChoosePlan();
  const plan = detail.catalogue.plans.find((entry) => entry.code === planCode)!;
  const confirmed = choose.isSuccess;

  return (
    <Card aria-live="polite">
      <CardHeader
        title={confirmed ? `${plan.name} chosen` : `Move to ${plan.name}, billed ${intervalWord(interval)}`}
        description={confirmed ? 'Report your payment below. Nothing is charged automatically.' : 'Review the change before confirming.'}
        actions={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        }
      />
      <CardBody>
        {preview.isPending ? (
          <p className="text-muted text-body" role="status">
            Working out the change…
          </p>
        ) : preview.isError ? (
          <InlineAlert>{messageOf(preview.error)}</InlineAlert>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <dl className="grid content-start gap-4 lg:col-span-4">
              <Figure label="Price">
                <span className="font-serial">{formatPlanPrice(preview.data.amountPaisa)}</span>
                <span className="text-muted text-body font-medium"> / {interval === 'YEAR' ? 'year' : 'month'}</span>
              </Figure>
              <Figure label="Starts">{formatDate(preview.data.effectiveAt, detail.summary.timezone)}</Figure>
            </dl>
            <div className="grid gap-5 sm:grid-cols-2 lg:col-span-8">
              <FeatureList
                title="You gain"
                empty="Nothing new: this plan has no features you do not already have."
                keys={preview.data.gainedFeatures}
                tone="gain"
              />
              <FeatureList
                title="You lose"
                empty="Nothing. Every feature you use now stays."
                keys={preview.data.lostFeatures}
                tone="loss"
              />
              {preview.data.lostFeatures.length > 0 && (
                <p className="text-muted text-caption sm:col-span-2">
                  Records made with those features stay readable. Nothing is deleted.
                </p>
              )}
              {preview.data.overLimits.map((limit) => (
                <InlineAlert key={limit.key} tone="warning" className="sm:col-span-2">
                  You have {limit.used} {limit.label.toLowerCase()}; {plan.name} allows {limit.limit}. Existing accounts keep
                  working, but no new ones can be added until you are under the limit.
                </InlineAlert>
              ))}
            </div>
          </div>
        )}
        {choose.isError && <InlineAlert className="mt-4">{messageOf(choose.error)}</InlineAlert>}
        {!confirmed && preview.data !== undefined && (
          <div className="border-border mt-5 flex flex-wrap items-center gap-3 border-t pt-4">
            <Button
              size="lg"
              loading={choose.isPending}
              onClick={() => {
                choose.mutate({ planCode, interval });
              }}
            >
              Confirm {plan.name}
            </Button>
            <span className="text-muted text-caption">
              Confirming records your choice. Your plan changes only once the payment is confirmed by Nayaro.
            </span>
          </div>
        )}
        {confirmed && (
          <div className="border-border mt-5 border-t pt-5">
            <ReportPaymentForm planCode={planCode} interval={interval} detail={detail} />
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function FeatureList({
  title,
  empty,
  keys,
  tone,
}: {
  title: string;
  empty: string;
  keys: readonly string[];
  tone: 'gain' | 'loss';
}): JSX.Element {
  return (
    <div>
      <p className="text-body font-semibold">{title}</p>
      {keys.length === 0 ? (
        <p className="text-muted mt-1.5 text-body">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-1.5 text-body">
          {keys.map((key) => (
            <li key={key} className="flex gap-2">
              {tone === 'gain' ? (
                <Check size={15} strokeWidth={2.4} aria-hidden className="text-accent mt-0.5 shrink-0" />
              ) : (
                <Minus size={15} aria-hidden className="text-danger mt-0.5 shrink-0" />
              )}
              {featureDefinition(key as Parameters<typeof featureDefinition>[0]).label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportPaymentCard({
  planCode,
  interval,
  detail,
}: {
  planCode: PlanCode;
  interval: BillingInterval;
  detail: SubscriptionDetail;
}): JSX.Element {
  const plan = detail.catalogue.plans.find((entry) => entry.code === planCode);
  return (
    <Card>
      <CardHeader
        title={`Pay for ${plan?.name ?? planCode}`}
        description="You chose this plan. Report the payment once you have made it."
      />
      <CardBody>
        <ReportPaymentForm planCode={planCode} interval={interval} detail={detail} />
      </CardBody>
    </Card>
  );
}

function ReportPaymentForm({
  planCode,
  interval,
  detail,
}: {
  planCode: PlanCode;
  interval: BillingInterval;
  detail: SubscriptionDetail;
}): JSX.Element {
  const report = useReportPayment();
  const [method, setMethod] = useState<ReportPaymentRequest['method']>('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const preview = usePlanPreview({ planCode, interval });
  const amount = preview.data?.amountPaisa ?? null;
  const bank = detail.bankTransfer;

  if (report.isSuccess) {
    return (
      <InlineAlert tone="success">
        Payment reported. Nayaro will check it arrived and confirm it here. Your current access remains subject to your trial or paid period and any grace granted.
      </InlineAlert>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-5">
        <p className="text-body font-semibold">Where to pay</p>
        {bank === null ? (
          <p className="text-muted mt-1.5 text-body">
            Nayaro has not published bank details here yet. Contact the Nayaro team for payment details, then report
            the reference below.
          </p>
        ) : (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
            <dt className="text-muted">Bank</dt>
            <dd className="font-medium">{bank.bank}</dd>
            <dt className="text-muted">Account name</dt>
            <dd className="font-medium">{bank.accountName}</dd>
            <dt className="text-muted">Account number</dt>
            <dd className="font-serial font-semibold">{bank.accountNumber}</dd>
          </dl>
        )}
        <p className="mt-4 text-body">
          Amount:{' '}
          <span className="font-serial font-bold">{amount === null ? '—' : formatPlanPrice(amount)}</span>
        </p>
      </div>
      <form
        className="grid content-start gap-4 sm:grid-cols-2 lg:col-span-7"
        onSubmit={(event) => {
          event.preventDefault();
          if (amount === null) return;
          report.mutate({ planCode, interval, amountPaisa: amount, method, reference: reference.trim() });
        }}
      >
        <Field label="How you paid">
          {({ id }) => (
            <Select
              id={id}
              value={method}
              onChange={(event) => {
                setMethod(event.target.value as ReportPaymentRequest['method']);
              }}
            >
              {METHODS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Payment reference" hint="The transaction ID or cheque number.">
          {({ id, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              value={reference}
              autoComplete="off"
              onChange={(event) => {
                setReference(event.target.value);
              }}
            />
          )}
        </Field>
        {report.isError && <InlineAlert className="sm:col-span-2">{messageOf(report.error)}</InlineAlert>}
        <div className="sm:col-span-2">
          <Button type="submit" size="lg" loading={report.isPending} disabled={reference.trim().length < 3 || amount === null}>
            Report payment
          </Button>
        </div>
      </form>
    </div>
  );
}

function PaymentsCard({ detail }: { detail: SubscriptionDetail }): JSX.Element {
  const tones = { PENDING: 'warning', VERIFIED: 'success', REJECTED: 'danger' } as const;
  const labels = { PENDING: 'Being verified', VERIFIED: 'Confirmed', REJECTED: 'Not confirmed' } as const;
  return (
    <Card>
      <CardHeader title="Payments to Nayaro" />
      {detail.payments.length === 0 ? (
        <CardBody>
          <p className="text-muted text-body">No subscription payments yet.</p>
        </CardBody>
      ) : (
        <ul className="divide-border border-border divide-y border-t">
          {detail.payments.map((payment) => (
            <li key={payment.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-body">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">
                  {payment.planCode.charAt(0) + payment.planCode.slice(1).toLowerCase()} · {intervalWord(payment.interval)}
                </span>
                <span className="text-muted block text-caption">
                  {formatDateTime(payment.createdAt)}
                  {payment.reference !== null && ` · ref ${payment.reference}`}
                  {payment.rejectedReason !== null && ` · ${payment.rejectedReason}`}
                </span>
              </span>
              <span className="font-serial font-semibold">{formatPlanPrice(payment.amountPaisa)}</span>
              <Badge tone={tones[payment.status]}>{labels[payment.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function HistoryCard({ detail }: { detail: SubscriptionDetail }): JSX.Element {
  return (
    <Card>
      <CardHeader title="History" description="Every change to your subscription, and who made it." />
      <ol className="divide-border border-border max-h-[420px] divide-y overflow-y-auto border-t">
        {detail.history.map((event) => (
          <li key={event.id} className="px-5 py-3 text-body">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{eventLabel(event.type)}</span>
              <span className="text-muted text-caption">
                {formatDateTime(event.createdAt)}
                {event.actorName !== null && ` · ${event.actorName}`}
              </span>
            </p>
            {event.reason !== null && <p className="text-text-2 mt-0.5 text-caption">{event.reason}</p>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function eventLabel(type: string): string {
  const known: Record<string, string> = {
    TRIAL_STARTED: 'Trial started',
    TRIAL_DENIED: 'Trial not available',
    TRIAL_EXTENDED: 'Trial extended',
    TRIAL_REINSTATED: 'Trial reinstated',
    PLAN_SELECTED: 'Plan chosen',
    PLAN_ASSIGNED: 'Plan assigned by Nayaro',
    PLAN_CHANGED: 'Plan changed',
    PAYMENT_REPORTED: 'Payment reported',
    PAYMENT_VERIFIED: 'Payment confirmed',
    PAYMENT_REJECTED: 'Payment not confirmed',
    MIGRATED: 'Moved to the new plans',
    AUTO_EXPIRED: 'Ended',
    AUTO_PAST_DUE: 'Payment due',
    AUTO_ACTIVE: 'Active',
    AUTO_CANCELLED: 'Cancelled',
    SUSPENDED: 'Suspended',
    UNSUSPENDED: 'Restored',
    CANCELLED: 'Cancelled',
    REACTIVATED: 'Reactivated',
    GRACE_GRANTED: 'Extra time to pay',
    PERIOD_EXTENDED: 'Paid period extended',
    PRICE_LOCKED: 'Price locked',
    OPERATOR_STATUS: 'Account changed by Nayaro',
    FEATURE_GRANTED: 'Feature changed by Nayaro',
  };
  return known[type] ?? type.charAt(0) + type.slice(1).toLowerCase().replaceAll('_', ' ');
}

