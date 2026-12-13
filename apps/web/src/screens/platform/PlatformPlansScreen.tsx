import { useState, type JSX } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FEATURES,
  LIMIT_KEYS,
  LIMIT_LABELS,
  formatPlanPrice,
  type BillingInterval,
  type FeatureKey,
  type LimitKey,
  type PlatformCatalogue,
  type PlatformCataloguePlan,
} from '@nayaro/shared';
import { Page, PageBody, PageHeader } from '@/components/layout/Page';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Field';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/States';
import { platformApi } from '@/features/platform/platformApi';
import { ApiRequestError } from '@/services/apiClient';
import { formatDate } from '@/lib/dates';

const CATALOGUE_KEY = ['platform', 'catalogue'] as const;

function useCatalogueAction(): ReturnType<typeof useMutation<PlatformCatalogue, unknown, Record<string, unknown>>> {
  const queryClient = useQueryClient();
  return useMutation<PlatformCatalogue, unknown, Record<string, unknown>>({
    mutationFn: (body) => platformApi.catalogueAction(body),
    onSuccess: (data) => {
      queryClient.setQueryData(CATALOGUE_KEY, data);
      void queryClient.invalidateQueries({ queryKey: ['platform', 'subscriptions'] });
    },
  });
}

function errorText(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : 'That did not work.';
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Plans, prices, limits, trial length and bank details: the whole commercial
 * catalogue, edited in one place. A new price starts on a date and never
 * rewrites what restaurants were already charged.
 */
export function PlatformPlansScreen(): JSX.Element {
  const catalogue = useQuery({ queryKey: CATALOGUE_KEY, queryFn: () => platformApi.catalogue() });
  return (
    <Page>
      <PageHeader
        title="Plans and prices"
        description="Changes apply to new purchases and renewals from their start date. Restaurants already paid keep what they paid for."
      />
      <PageBody className="space-y-5">
        {catalogue.isPending ? (
          <LoadingState />
        ) : catalogue.isError ? (
          <ErrorState error={catalogue.error} onRetry={() => void catalogue.refetch()} />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              {catalogue.data.plans.map((plan) => (
                <PlanEditor key={plan.code} plan={plan} />
              ))}
            </div>
            <FeatureMatrix catalogue={catalogue.data} />
            <SettingsEditor catalogue={catalogue.data} />
          </>
        )}
      </PageBody>
    </Page>
  );
}

function currentPrice(plan: PlatformCataloguePlan, interval: BillingInterval): number | null {
  return plan.prices.find((price) => price.interval === interval && !price.isPromotional)?.amountPaisa ?? null;
}

function PlanEditor({ plan }: { readonly plan: PlatformCataloguePlan }): JSX.Element {
  const action = useCatalogueAction();
  const [interval, setInterval] = useState<BillingInterval>('MONTH');
  const [amount, setAmount] = useState('');
  const [from, setFrom] = useState(today);
  const [promo, setPromo] = useState(false);
  const [promoEnd, setPromoEnd] = useState('');
  const [label, setLabel] = useState('');
  const amountPaisa = Math.round(Number(amount) * 100);
  const priceValid = amount !== '' && Number.isFinite(amountPaisa) && amountPaisa >= 0 && (!promo || promoEnd !== '');

  return (
    <Card>
      <CardHeader title={plan.name} description={plan.tagline} />
      <CardBody className="space-y-5 text-body">
        <dl className="grid grid-cols-2 gap-y-1.5">
          <dt className="text-muted">Monthly</dt>
          <dd className="font-serial text-right font-semibold">{formatOrDash(currentPrice(plan, 'MONTH'))}</dd>
          <dt className="text-muted">Yearly</dt>
          <dd className="font-serial text-right font-semibold">{formatOrDash(currentPrice(plan, 'YEAR'))}</dd>
          {plan.prices
            .filter((price) => price.isPromotional)
            .map((price) => (
              <PromoLine key={`${price.interval}-${String(price.amountPaisa)}`} label={price.label} interval={price.interval} amountPaisa={price.amountPaisa} until={price.effectiveTo} />
            ))}
        </dl>

        <form
          className="border-border space-y-3 border-t pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!priceValid) return;
            action.mutate(
              {
                action: 'set_price',
                planCode: plan.code,
                interval,
                amountPaisa,
                effectiveFrom: from,
                effectiveTo: promo ? promoEnd : null,
                isPromotional: promo,
                label: label.trim() === '' ? null : label.trim(),
              },
              { onSuccess: () => setAmount('') },
            );
          }}
        >
          <p className="font-semibold">New price</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Billing">
              {({ id }) => (
                <Select id={id} value={interval} onChange={(event) => setInterval(event.target.value as BillingInterval)}>
                  <option value="MONTH">Monthly</option>
                  <option value="YEAR">Yearly</option>
                </Select>
              )}
            </Field>
            <Field label="Amount (Rs)">
              {({ id }) => <Input id={id} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />}
            </Field>
            <Field label="Starts on">
              {({ id }) => <Input id={id} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />}
            </Field>
            <Field label="Label (optional)">
              {({ id }) => <Input id={id} value={label} placeholder="Nepal catalogue" onChange={(event) => setLabel(event.target.value)} />}
            </Field>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={promo} onChange={(event) => setPromo(event.target.checked)} />
            A promotion, with an end date
          </label>
          {promo && (
            <Field label="Promotion ends">
              {({ id }) => <Input id={id} type="date" value={promoEnd} onChange={(event) => setPromoEnd(event.target.value)} />}
            </Field>
          )}
          <Button type="submit" size="sm" disabled={!priceValid} loading={action.isPending}>
            Schedule price
          </Button>
        </form>

        <LimitsEditor plan={plan} />

        {action.isError && <InlineAlert>{errorText(action.error)}</InlineAlert>}

        {plan.priceHistory.length > 0 && (
          <details>
            <summary className="text-accent-text cursor-pointer text-caption font-semibold">Price history</summary>
            <ul className="text-muted mt-2 space-y-1 text-caption">
              {plan.priceHistory.map((price, index) => (
                <li key={index}>
                  {price.interval === 'YEAR' ? 'Yearly' : 'Monthly'} {formatPlanPrice(price.amountPaisa)}
                  {price.isPromotional ? ' (promotion)' : ''} from {formatDate(price.effectiveFrom)}
                  {price.effectiveTo === null ? '' : ` to ${formatDate(price.effectiveTo)}`}
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardBody>
    </Card>
  );
}

function formatOrDash(paisa: number | null): string {
  return paisa === null ? '—' : formatPlanPrice(paisa);
}

function PromoLine({
  label,
  interval,
  amountPaisa,
  until,
}: {
  readonly label: string | null;
  readonly interval: BillingInterval;
  readonly amountPaisa: number;
  readonly until: string | null;
}): JSX.Element {
  return (
    <>
      <dt className="text-accent-text text-caption">
        {label ?? 'Promotion'} · {interval === 'YEAR' ? 'yearly' : 'monthly'}
        {until === null ? '' : ` until ${formatDate(until)}`}
      </dt>
      <dd className="font-serial text-right text-caption">{formatPlanPrice(amountPaisa)}</dd>
    </>
  );
}

function LimitsEditor({ plan }: { readonly plan: PlatformCataloguePlan }): JSX.Element {
  const action = useCatalogueAction();
  const [values, setValues] = useState<Record<LimitKey, string>>(() =>
    Object.fromEntries(LIMIT_KEYS.map((key) => [key, plan.limits[key] == null ? '' : String(plan.limits[key])])) as Record<LimitKey, string>,
  );
  return (
    <div className="border-border space-y-3 border-t pt-4">
      <p className="font-semibold">
        Limits <span className="text-muted font-normal">· leave empty for unlimited</span>
      </p>
      {LIMIT_KEYS.map((key) => {
        const raw = values[key];
        const parsed = raw === '' ? null : Number(raw);
        const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 0);
        const changed = parsed !== (plan.limits[key] ?? null);
        return (
          <div key={key} className="flex items-end gap-2">
            <Field label={LIMIT_LABELS[key]} className="flex-1">
              {({ id }) => (
                <Input
                  id={id}
                  inputMode="numeric"
                  value={raw}
                  onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                />
              )}
            </Field>
            <Button
              size="sm"
              variant="secondary"
              className="h-10"
              disabled={!valid || !changed}
              loading={action.isPending && action.variables.limitKey === key}
              onClick={() => action.mutate({ action: 'set_limit', planCode: plan.code, limitKey: key, value: parsed })}
            >
              Save
            </Button>
          </div>
        );
      })}
      {action.isError && <InlineAlert>{errorText(action.error)}</InlineAlert>}
    </div>
  );
}

/** Which plan first includes each feature. Higher plans include everything below. */
function FeatureMatrix({ catalogue }: { readonly catalogue: PlatformCatalogue }): JSX.Element {
  const action = useCatalogueAction();
  const plans = [...catalogue.plans].sort((a, b) => a.rank - b.rank);
  const firstPlan = (key: FeatureKey): string | null => plans.find((plan) => plan.ownFeatures.includes(key))?.code ?? null;

  const move = (key: FeatureKey, target: string | null): void => {
    const current = firstPlan(key);
    if (current === target) return;
    const changes = plans
      .filter((plan) => plan.code === current || plan.code === target)
      .map((plan) => ({
        action: 'set_features',
        planCode: plan.code,
        features: plan.code === target ? [...plan.ownFeatures, key] : plan.ownFeatures.filter((own) => own !== key),
      }));
    // Remove from the old plan first, then add to the new one.
    void (async () => {
      const ordered = [...changes.filter((change) => change.planCode === current), ...changes.filter((change) => change.planCode !== current)];
      for (const change of ordered) {
        await action.mutateAsync(change);
      }
    })();
  };

  return (
    <Card>
      <CardHeader
        title="Features by plan"
        description="Choose the lowest plan that includes each feature. Restaurants on a trial and existing customers keep everything."
      />
      <div className="overflow-x-auto">
        <table className="ny-table min-w-[640px]">
          <thead>
            <tr>
              <th scope="col">Feature</th>
              <th scope="col">Availability</th>
              <th scope="col" className="w-48">
                From plan
              </th>
            </tr>
          </thead>
          <tbody>
            {FEATURES.map((feature) => (
              <tr key={feature.key}>
                <td>
                  <span className="font-semibold">{feature.label}</span>
                  <span className="text-muted block text-caption">{feature.description}</span>
                </td>
                <td className="text-muted text-caption">
                  {feature.availability === 'AVAILABLE'
                    ? 'Available'
                    : '—'}
                </td>
                <td>
                  <Select
                    aria-label={`Plan for ${feature.label}`}
                    value={firstPlan(feature.key) ?? ''}
                    disabled={action.isPending}
                    onChange={(event) => move(feature.key, event.target.value === '' ? null : event.target.value)}
                  >
                    <option value="">No plan</option>
                    {plans.map((plan) => (
                      <option key={plan.code} value={plan.code}>
                        {plan.name}
                      </option>
                    ))}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {action.isError && (
        <CardBody>
          <InlineAlert>{errorText(action.error)}</InlineAlert>
        </CardBody>
      )}
    </Card>
  );
}

function SettingsEditor({ catalogue }: { readonly catalogue: PlatformCatalogue }): JSX.Element {
  const action = useCatalogueAction();
  const { settings } = catalogue;
  const [trialDays, setTrialDays] = useState(String(settings.trialDays));
  const [graceDays, setGraceDays] = useState(String(settings.graceDays));
  const [notice, setNotice] = useState(settings.noticeDays.join(', '));
  const [bank, setBank] = useState(settings.bankTransfer ?? { accountName: '', accountNumber: '', bank: '' });
  const [ird, setIrd] = useState(settings.irdSoftwareApproval);
  const [irdDocument, setIrdDocument] = useState(false);

  const save = (key: string, value: unknown): void => action.mutate({ action: 'set_setting', key, value });
  const noticeDays = notice
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map(Number);
  const bankComplete = bank.accountName.trim() !== '' && bank.accountNumber.trim() !== '' && bank.bank.trim() !== '';

  return (
    <Card>
      <CardHeader title="Trial, billing and compliance" />
      <CardBody className="grid gap-6 text-body lg:grid-cols-3">
        <div className="space-y-3">
          <NumberSetting label="Free trial (days)" hint="For restaurants that sign up from now on." value={trialDays} onChange={setTrialDays} onSave={() => save('trial.days', Number(trialDays))} max={90} />
          <NumberSetting label="Time to pay after a period ends (days)" value={graceDays} onChange={setGraceDays} onSave={() => save('pastDue.graceDays', Number(graceDays))} max={60} />
          <Field label="Trial reminders (day of trial)" hint="Shown to the owner inside the app on these days. No email is sent.">
            {({ id, describedBy }) => (
              <div className="flex gap-2">
                <Input id={id} aria-describedby={describedBy} value={notice} onChange={(event) => setNotice(event.target.value)} />
                <Button size="sm" variant="secondary" className="h-10" disabled={noticeDays.some((day) => !Number.isInteger(day) || day < 1)} onClick={() => save('trial.noticeDays', noticeDays)}>
                  Save
                </Button>
              </div>
            )}
          </Field>
        </div>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save('billing.bankTransfer', bankComplete ? { accountName: bank.accountName.trim(), accountNumber: bank.accountNumber.trim(), bank: bank.bank.trim() } : null);
          }}
        >
          <p className="font-semibold">Bank details shown to restaurants</p>
          <p className="text-muted text-caption">Owners pay by transfer, then report the reference. A payment counts only after someone here confirms the money arrived.</p>
          <Field label="Bank">{({ id }) => <Input id={id} value={bank.bank} onChange={(event) => setBank({ ...bank, bank: event.target.value })} />}</Field>
          <Field label="Account name">{({ id }) => <Input id={id} value={bank.accountName} onChange={(event) => setBank({ ...bank, accountName: event.target.value })} />}</Field>
          <Field label="Account number">{({ id }) => <Input id={id} value={bank.accountNumber} onChange={(event) => setBank({ ...bank, accountNumber: event.target.value })} />}</Field>
          <Button type="submit" size="sm" variant="secondary">
            {bankComplete ? 'Save bank details' : 'Hide bank details'}
          </Button>
        </form>

        <div className="space-y-3">
          <p className="font-semibold">IRD software approval</p>
          <Field label="Status">
            {({ id }) => (
              <Select id={id} value={ird} onChange={(event) => setIrd(event.target.value as typeof ird)}>
                <option value="NOT_APPROVED">Not approved</option>
                <option value="PENDING">Applied, waiting</option>
                <option value="APPROVED">Approved</option>
              </Select>
            )}
          </Field>
          {ird === 'APPROVED' && settings.irdSoftwareApproval !== 'APPROVED' && (
            <label className="flex items-start gap-2 text-caption">
              <input type="checkbox" className="mt-0.5" checked={irdDocument} onChange={(event) => setIrdDocument(event.target.checked)} />
              Nayaro holds IRD’s written approval for this software, and its reference is on file.
            </label>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={ird === settings.irdSoftwareApproval || (ird === 'APPROVED' && !irdDocument)}
            onClick={() => save('compliance.irdSoftwareApproval', ird)}
          >
            Save status
          </Button>
        </div>
        {action.isError && (
          <div className="lg:col-span-3">
            <InlineAlert>{errorText(action.error)}</InlineAlert>
          </div>
        )}
        {action.isSuccess && (
          <div className="lg:col-span-3">
            <InlineAlert tone="success">Saved.</InlineAlert>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function NumberSetting({
  label,
  hint,
  value,
  onChange,
  onSave,
  max,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSave: () => void;
  readonly max: number;
}): JSX.Element {
  const parsed = Number(value);
  const valid = value !== '' && Number.isInteger(parsed) && parsed >= 0 && parsed <= max;
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <div className="flex gap-2">
          <Input id={id} aria-describedby={describedBy} inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value)} />
          <Button size="sm" variant="secondary" className="h-10" disabled={!valid} onClick={onSave}>
            Save
          </Button>
        </div>
      )}
    </Field>
  );
}
