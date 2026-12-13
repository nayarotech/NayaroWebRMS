import { useState, type JSX } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FEATURES, LIMIT_KEYS, LIMIT_LABELS, formatPlanPrice, type PlanCode, type FeatureKey, type LimitKey } from '@nayaro/shared';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Field, Input, Select } from '@/components/ui/Field';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { ApiRequestError } from '@/services/apiClient';
import { formatDate, formatDateTime } from '@/lib/dates';
import { STATUS_TONES } from '@/screens/platform/PlatformSubscriptionsScreen';
import { platformApi } from './platformApi';

type Action =
  | 'extend_trial'
  | 'reinstate_trial'
  | 'assign_plan'
  | 'record_payment'
  | 'extend_period'
  | 'grant_grace'
  | 'cancel'
  | 'reactivate'
  | 'lock_price'
  | 'grant_feature'
  | 'set_limit'
  | 'revoke_override'
  | 'set_compliance';

const ACTIONS: readonly { value: Action; label: string; hint: string }[] = [
  { value: 'extend_trial', label: 'Extend the trial', hint: 'Adds days to a running trial.' },
  { value: 'reinstate_trial', label: 'Reinstate a trial', hint: 'Gives an ended trial full access again for some days.' },
  { value: 'record_payment', label: 'Record a payment received', hint: 'Money already in Nayaro’s account. Starts or renews the plan.' },
  { value: 'assign_plan', label: 'Assign a plan', hint: 'Puts the restaurant on a plan without a payment, e.g. an agreed arrangement.' },
  { value: 'extend_period', label: 'Extend the paid period', hint: 'Adds days to the current paid period.' },
  { value: 'grant_grace', label: 'Give time to pay', hint: 'Keeps full access while a late payment is sorted out.' },
  { value: 'cancel', label: 'Cancel the subscription', hint: 'At the end of the paid period, or now. Data is kept.' },
  { value: 'reactivate', label: 'Undo a cancellation', hint: 'Restores a cancelled subscription.' },
  { value: 'lock_price', label: 'Set an agreed price', hint: 'An explicit restaurant price lock. Leave the amount empty to return to catalogue pricing.' },
  { value: 'grant_feature', label: 'Override feature access', hint: 'Grant or deny a feature. Regulatory approval and staff permissions still apply.' },
  { value: 'set_limit', label: 'Override a usage limit', hint: 'A restaurant-specific limit; leave the value empty for unlimited.' },
  { value: 'revoke_override', label: 'Remove an access override', hint: 'Ends an override and restores the plan’s normal rules.' },
  { value: 'set_compliance', label: 'Record compliance review', hint: 'Record the real review state.' },
];

function newRequestKey(): string {
  return `ops-${crypto.randomUUID().replaceAll('-', '')}`;
}

function planLabel(code: PlanCode | null): string {
  return code === null ? '—' : code.charAt(0) + code.slice(1).toLowerCase();
}

const PLANS: readonly PlanCode[] = ['STARTER', 'STANDARD', 'PRO'];

/**
 * The operator's view of one restaurant's subscription, and every change an
 * operator may make to it. Each change needs a reason, is idempotent on the
 * server, and lands in the restaurant's history and activity log.
 */
export function TenantSubscriptionPanel({ restaurantId }: { readonly restaurantId: string }): JSX.Element {
  const queryClient = useQueryClient();
  const sub = useQuery({
    queryKey: ['platform', 'tenant-sub', restaurantId],
    queryFn: () => platformApi.tenantSubscription(restaurantId),
  });
  const [action, setAction] = useState<Action>('extend_trial');
  const [days, setDays] = useState('7');
  const [reason, setReason] = useState('');
  const [plan, setPlan] = useState<PlanCode>('STANDARD');
  const [interval, setInterval] = useState<'MONTH' | 'YEAR'>('MONTH');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [periodEnd, setPeriodEnd] = useState('');
  const [atPeriodEnd, setAtPeriodEnd] = useState(true);
  const [feature, setFeature] = useState<FeatureKey>('inventory');
  const [granted, setGranted] = useState(true);
  const [overrideDays, setOverrideDays] = useState('');
  const [limitKey, setLimitKey] = useState<LimitKey>('staff.accounts');
  const [limitValue, setLimitValue] = useState('');
  const [overrideId, setOverrideId] = useState('');
  const [complianceKind, setComplianceKind] = useState('IRD_EINVOICE');
  const [complianceStatus, setComplianceStatus] = useState('REQUESTED');

  // One key per intended change: a retry of the same submit reuses it.
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const mutate = useMutation({
    mutationFn: (body: Record<string, unknown>) => platformApi.tenantSubscriptionAction(restaurantId, body, requestKey),
    onSuccess: (data) => {
      queryClient.setQueryData(['platform', 'tenant-sub', restaurantId], data);
      void queryClient.invalidateQueries({ queryKey: ['platform'] });
      setReason('');
      setReference('');
      setAmount('');
      setRequestKey(newRequestKey());
    },
  });

  if (sub.isPending) return <LoadingState />;
  if (sub.isError) return <ErrorState error={sub.error} onRetry={() => void sub.refetch()} />;
  const { summary } = sub.data;
  const tone = STATUS_TONES[summary.status];
  const amountPaisa = Math.round(Number(amount) * 100);

  const submit = (): void => {
    const why = reason.trim();
    const n = Number(days);
    switch (action) {
      case 'extend_trial':
      case 'reinstate_trial':
      case 'extend_period':
      case 'grant_grace':
        mutate.mutate({ action, days: n, reason: why });
        break;
      case 'assign_plan':
        mutate.mutate({ action, planCode: plan, interval, periodEnd: periodEnd === '' ? null : periodEnd, reason: why });
        break;
      case 'record_payment':
        mutate.mutate({
          action,
          planCode: plan,
          interval,
          amountPaisa,
          method,
          reference: reference.trim(),
          ...(why ? { note: why } : {}),
        });
        break;
      case 'cancel':
        mutate.mutate({ action, atPeriodEnd, reason: why });
        break;
      case 'reactivate':
        mutate.mutate({ action, reason: why });
        break;
      case 'lock_price':
        mutate.mutate({ action, amountPaisa: amount === '' ? null : amountPaisa, reason: why });
        break;
      case 'grant_feature':
        mutate.mutate({ action, featureKey: feature, granted, days: overrideDays === '' ? null : Number(overrideDays), reason: why });
        break;
      case 'set_limit':
        mutate.mutate({ action, limitKey, value: limitValue === '' ? null : Number(limitValue), reason: why });
        break;
      case 'revoke_override':
        mutate.mutate({ action, overrideId, reason: why });
        break;
      case 'set_compliance':
        mutate.mutate({ action, kind: complianceKind, status: complianceStatus, reason: why });
        break;
    }
  };
  const needsDays = ['extend_trial', 'reinstate_trial', 'extend_period', 'grant_grace'].includes(action);
  const needsPlan = action === 'assign_plan' || action === 'record_payment';
  const valid =
    (action === 'record_payment' ? reference.trim().length >= 3 && amountPaisa > 0 : reason.trim().length >= 3) &&
    (!needsDays || (Number.isInteger(Number(days)) && Number(days) > 0)) &&
    (action !== 'lock_price' || amount === '' || (Number.isFinite(amountPaisa) && amountPaisa >= 0)) &&
    (action !== 'grant_feature' || overrideDays === '' || (Number.isInteger(Number(overrideDays)) && Number(overrideDays) > 0 && Number(overrideDays) <= 366)) &&
    (action !== 'set_limit' || limitValue === '' || (Number.isInteger(Number(limitValue)) && Number(limitValue) >= 0 && Number(limitValue) <= 10000)) &&
    (action !== 'revoke_override' || sub.data.overrides.some((entry) => entry.id === overrideId && entry.revokedAt === null));

  return (
    <Card>
      <CardHeader
        title="Subscription"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={tone.tone}>{tone.label}</Badge>
            <span>
              {summary.isTrial ? 'Full access (trial)' : (summary.planName ?? 'No plan')}
              {summary.interval !== null && ` · ${summary.interval === 'YEAR' ? 'yearly' : 'monthly'}`}
              {summary.grandfathered && ' · existing customer, every feature kept'}
            </span>
          </span>
        }
      />
      <CardBody className="grid gap-6 lg:grid-cols-2">
        <div className="text-body">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <dt className="text-muted">Access</dt>
            <dd className="font-semibold">{summary.access === 'FULL' ? 'Full' : summary.access === 'READ_ONLY' ? 'Read-only' : 'Blocked'}</dd>
            <dt className="text-muted">Trial ends</dt>
            <dd>{summary.trialEndsAt === null ? '—' : formatDate(summary.trialEndsAt)}</dd>
            <dt className="text-muted">Paid through</dt>
            <dd>{summary.currentPeriodEnd === null ? '—' : formatDate(summary.currentPeriodEnd)}</dd>
            <dt className="text-muted">Grace until</dt>
            <dd>{summary.graceEndsAt === null ? '—' : formatDate(summary.graceEndsAt)}</dd>
            <dt className="text-muted">Recommended</dt>
            <dd>{planLabel(sub.data.recommendation?.planCode ?? null)}</dd>
            <dt className="text-muted">Locked price</dt>
            <dd>{sub.data.lockedPricePaisa === null ? '—' : formatPlanPrice(sub.data.lockedPricePaisa)}</dd>
          </dl>
          {sub.data.trialDeniedReason !== null && (
            <p className="text-warn-fg mt-3 text-caption">Trial not given: {sub.data.trialDeniedReason}</p>
          )}
          <p className="mt-4 text-caption font-semibold">Recent history</p>
          <ol className="divide-border mt-1 max-h-56 divide-y overflow-y-auto">
            {sub.data.history.slice(0, 12).map((event) => (
              <li key={event.id} className="py-1.5 text-caption">
                <span className="font-semibold">{event.type.replaceAll('_', ' ').toLowerCase()}</span>
                <span className="text-muted"> · {formatDateTime(event.createdAt)}{event.actorName ? ` · ${event.actorName}` : ''}</span>
                {event.reason !== null && <span className="text-text-2 block">{event.reason}</span>}
              </li>
            ))}
          </ol>
        </div>

        <form
          className="border-border grid content-start gap-3 lg:border-l lg:pl-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) submit();
          }}
        >
          <Field label="Change" hint={ACTIONS.find((entry) => entry.value === action)?.hint}>
            {({ id, describedBy }) => (
              <Select id={id} aria-describedby={describedBy} value={action} onChange={(event) => setAction(event.target.value as Action)}>
                {ACTIONS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {needsDays && (
            <Field label="Days">
              {({ id }) => <Input id={id} inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} />}
            </Field>
          )}
          {needsPlan && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Plan">
                {({ id }) => (
                  <Select id={id} value={plan} onChange={(event) => setPlan(event.target.value as PlanCode)}>
                    {PLANS.map((code) => (
                      <option key={code} value={code}>
                        {planLabel(code)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Billing">
                {({ id }) => (
                  <Select id={id} value={interval} onChange={(event) => setInterval(event.target.value as 'MONTH' | 'YEAR')}>
                    <option value="MONTH">Monthly</option>
                    <option value="YEAR">Yearly</option>
                  </Select>
                )}
              </Field>
            </div>
          )}
          {action === 'assign_plan' && (
            <Field label="Paid through (optional)" hint="Leave empty for no end date.">
              {({ id, describedBy }) => (
                <Input id={id} aria-describedby={describedBy} type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} />
              )}
            </Field>
          )}
          {action === 'record_payment' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount received (Rs)">
                {({ id }) => <Input id={id} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />}
              </Field>
              <Field label="Method">
                {({ id }) => (
                  <Select id={id} value={method} onChange={(event) => setMethod(event.target.value)}>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="WALLET_MANUAL">Wallet transfer</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="CASH">Cash</option>
                  </Select>
                )}
              </Field>
              <Field label="Reference" className="col-span-2">
                {({ id }) => <Input id={id} value={reference} onChange={(event) => setReference(event.target.value)} />}
              </Field>
            </div>
          )}
          {action === 'cancel' && (
            <label className="flex items-center gap-2 text-body">
              <input type="checkbox" checked={atPeriodEnd} onChange={(event) => setAtPeriodEnd(event.target.checked)} />
              At the end of the paid period
            </label>
          )}
          {action === 'lock_price' && <Field label="Agreed amount (Rs, empty removes lock)">{({ id }) => <Input id={id} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />}</Field>}
          {action === 'grant_feature' && <>
            <Field label="Feature">{({ id }) => <Select id={id} value={feature} onChange={(event) => setFeature(event.target.value as FeatureKey)}>{FEATURES.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}</Select>}</Field>
            <label className="flex min-h-11 items-center gap-2 text-body"><input type="checkbox" checked={granted} onChange={(event) => setGranted(event.target.checked)} />Grant access (unchecked denies access)</label>
            <Field label="Override days (optional)" hint="Leave empty for no end date.">{({ id }) => <Input id={id} inputMode="numeric" value={overrideDays} onChange={(event) => setOverrideDays(event.target.value)} />}</Field>
          </>}
          {action === 'set_limit' && <>
            <Field label="Usage limit">{({ id }) => <Select id={id} value={limitKey} onChange={(event) => setLimitKey(event.target.value as LimitKey)}>{LIMIT_KEYS.map((key) => <option key={key} value={key}>{LIMIT_LABELS[key]}</option>)}</Select>}</Field>
            <Field label="Override value (empty is unlimited)">{({ id }) => <Input id={id} inputMode="numeric" value={limitValue} onChange={(event) => setLimitValue(event.target.value)} />}</Field>
          </>}
          {action === 'revoke_override' && <Field label="Access override">{({ id }) => <Select id={id} value={overrideId} onChange={(event) => setOverrideId(event.target.value)}><option value="">Choose an active override</option>{sub.data.overrides.filter((entry) => entry.revokedAt === null).map((entry) => <option key={entry.id} value={entry.id}>{entry.featureKey ?? entry.limitKey} · {entry.reason}</option>)}</Select>}</Field>}
          {action === 'set_compliance' && <>
            <Field label="Compliance kind">{({ id }) => <Select id={id} value={complianceKind} onChange={(event) => setComplianceKind(event.target.value)}><option value="IRD_EINVOICE">IRD electronic invoicing</option><option value="CBMS">CBMS</option></Select>}</Field>
            <Field label="Review state">{({ id }) => <Select id={id} value={complianceStatus} onChange={(event) => setComplianceStatus(event.target.value)}>{['NOT_REQUESTED', 'REQUESTED', 'UNDER_REVIEW', 'ACTIVE', 'REJECTED'].map((state) => <option key={state} value={state}>{state.replaceAll('_', ' ')}</option>)}</Select>}</Field>
          </>}
          <Field label={action === 'record_payment' ? 'Note (optional)' : 'Reason'} hint="Kept in the restaurant’s history.">
            {({ id, describedBy }) => (
              <Input id={id} aria-describedby={describedBy} value={reason} onChange={(event) => setReason(event.target.value)} />
            )}
          </Field>
          {mutate.isError && (
            <InlineAlert>{mutate.error instanceof ApiRequestError ? mutate.error.message : 'That did not work.'}</InlineAlert>
          )}
          {mutate.isSuccess && <InlineAlert tone="success">Done. The history above shows the change.</InlineAlert>}
          <div>
            <Button type="submit" disabled={!valid} loading={mutate.isPending}>
              Apply
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
