import type { JSX, ReactNode } from 'react';
import { Check, Minus } from 'lucide-react';
import {
  LIMIT_LABELS,
  formatPlanPrice,
  type BillingInterval,
  type FeatureDefinition,
  type FeatureGroup,
  type LimitKey,
  type PlanCatalogue,
  type PlanCode,
  type PlanDto,
} from '@nayaro/shared';
import { cn } from '@/lib/utils';
import { radioGroupKeys } from '@/lib/radioGroup';

export function priceFor(plan: PlanDto, interval: BillingInterval): number | null {
  return plan.prices.find((price) => price.interval === interval)?.amountPaisa ?? null;
}

/** What a year costs against twelve months, in paisa; null when there is no saving. */
export function yearlySaving(plan: PlanDto): number | null {
  const month = priceFor(plan, 'MONTH');
  const year = priceFor(plan, 'YEAR');
  if (month === null || year === null) return null;
  const saving = month * 12 - year;
  return saving > 0 ? saving : null;
}

export function IntervalToggle({
  value,
  onChange,
  className,
}: {
  readonly value: BillingInterval;
  readonly onChange: (value: BillingInterval) => void;
  readonly className?: string;
}): JSX.Element {
  return (
    <div
      role="radiogroup"
      onKeyDown={radioGroupKeys}
      aria-label="Billing period"
      className={cn('border-border-3 bg-surface inline-flex rounded-control border p-0.5', className)}
    >
      {(
        [
          ['MONTH', 'Monthly'],
          ['YEAR', 'Yearly'],
        ] as const
      ).map(([interval, label]) => (
        <button
          key={interval}
          type="button"
          role="radio"
          aria-checked={value === interval}
          tabIndex={value === interval ? 0 : -1}
          onClick={() => {
            onChange(interval);
          }}
          className={cn(
            'h-9 rounded-[3px] px-4 text-[14px] font-semibold transition-colors',
            value === interval ? 'bg-selected text-on-selected' : 'text-muted hover:text-text',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function limitText(plan: PlanDto, key: LimitKey): string {
  const value = plan.limits[key];
  if (value === undefined) return '—';
  if (value === null) return 'Unlimited';
  return String(value);
}

/**
 * The three plans side by side on the grid, separated by hairlines rather
 * than boxed as cards. Each column lists only what it adds over the one
 * before: the plans are cumulative.
 */
export function PlanColumns({
  catalogue,
  interval,
  action,
  highlight,
  current,
  className,
}: {
  readonly catalogue: PlanCatalogue;
  readonly interval: BillingInterval;
  readonly action: (plan: PlanDto) => ReactNode;
  /** Shown with the accent rule: the recommended plan. */
  readonly highlight?: PlanCode | null;
  readonly current?: PlanCode | null;
  readonly className?: string;
}): JSX.Element {
  const plans = [...catalogue.plans].sort((a, b) => a.rank - b.rank);
  const byKey = new Map(catalogue.features.map((feature) => [feature.key, feature]));
  return (
    <div
      className={cn(
        'border-border-3 grid border-t md:grid-cols-3 md:divide-border md:divide-x',
        className,
      )}
    >
      {plans.map((plan, index) => {
        const amount = priceFor(plan, interval);
        const saving = interval === 'YEAR' ? yearlySaving(plan) : null;
        const below = index > 0 ? plans[index - 1] : undefined;
        const marked = highlight === plan.code;
        return (
          <section
            key={plan.code}
            aria-labelledby={`plan-${plan.code}`}
            className={cn(
              'relative flex flex-col py-7 md:px-6 md:first:pl-0 md:last:pr-0',
              index > 0 && 'border-border border-t md:border-t-0',
            )}
          >
            {marked && <div aria-hidden className="bg-accent absolute inset-x-0 -top-px h-[3px]" />}
            <div className="flex h-8 items-baseline justify-between gap-3">
              <h3 id={`plan-${plan.code}`} className="text-[22px] font-bold tracking-[-0.02em]">
                {plan.name}
              </h3>
              {current === plan.code ? (
                <span className="text-muted text-[13px] font-semibold">Your plan</span>
              ) : marked ? (
                <span className="text-accent-text text-[13px] font-semibold">Recommended</span>
              ) : null}
            </div>
            <p className="text-muted mt-1.5 min-h-[2.75rem] text-[14px] leading-snug">{plan.tagline}</p>

            <p className="mt-5 flex items-baseline gap-1.5">
              <span className="font-serial text-[34px] leading-none font-bold tracking-[-0.03em]">
                {amount === null ? '—' : formatPlanPrice(amount)}
              </span>
              <span className="text-muted text-[14px]">/ {interval === 'YEAR' ? 'year' : 'month'}</span>
            </p>
            <p className="text-muted mt-1.5 h-5 text-[13px]">
              {saving !== null ? `${formatPlanPrice(saving)} saved · about ${String(Math.round(saving / (priceFor(plan, 'MONTH') ?? 1) * 10) / 10)} months` : interval === 'YEAR' ? 'Billed yearly.' : 'Billed monthly. Change any time.'}
            </p>

            <div className="mt-5">{action(plan)}</div>

            <dl className="border-border mt-6 grid grid-cols-2 gap-y-1 border-t pt-4 text-[14px]">
              {(Object.keys(LIMIT_LABELS) as LimitKey[]).map((key) => (
                <div key={key} className="contents">
                  <dt className="text-muted">{LIMIT_LABELS[key]}</dt>
                  <dd className="text-right font-semibold">{limitText(plan, key)}</dd>
                </div>
              ))}
            </dl>

            <p className="mt-5 text-[14px] font-semibold">
              {below === undefined ? 'Includes' : `Everything in ${below.name}, plus`}
            </p>
            <ul className="mt-2.5 space-y-2 text-[14px]">
              {plan.addedFeatures.map((key) => {
                const feature = byKey.get(key);
                if (feature === undefined) return null;
                const pending = feature.availability !== 'AVAILABLE';
                return (
                  <li key={key} className={cn('flex gap-2.5', pending && 'text-muted')}>
                    {pending ? (
                      <Minus size={16} aria-hidden className="mt-0.5 shrink-0" />
                    ) : (
                      <Check size={16} strokeWidth={2.4} aria-hidden className="text-accent mt-0.5 shrink-0" />
                    )}
                    <span>
                      {feature.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const GROUP_LABELS: Readonly<Record<FeatureGroup, string>> = {
  service: 'Service',
  money: 'Billing and payments',
  kitchen: 'Kitchen',
  stock: 'Stock and spending',
  people: 'People',
  guests: 'Guests',
  insight: 'Reports',
  compliance: 'Tax compliance',
};

function Cell({ feature, included }: { feature: FeatureDefinition; included: boolean }): JSX.Element {
  if (!included) {
    return (
      <td className="text-muted-3 px-3 py-2.5 text-center">
        <Minus size={16} aria-label="Not included" className="mx-auto" />
      </td>
    );
  }
  if (feature.availability !== 'AVAILABLE') {
    return (
      <td className="text-muted px-3 py-2.5 text-center text-[12.5px] leading-tight">
        <Minus size={16} aria-label="Not available" className="mx-auto" />
      </td>
    );
  }
  return (
    <td className="px-3 py-2.5 text-center">
      <Check size={17} strokeWidth={2.4} aria-label="Included" className="text-accent mx-auto" />
    </td>
  );
}

/** Every feature against every plan, grouped, for the visitor who reads the small print. */
export function FeatureComparison({ catalogue }: { readonly catalogue: PlanCatalogue }): JSX.Element {
  const plans = [...catalogue.plans].sort((a, b) => a.rank - b.rank);
  const groups = (Object.keys(GROUP_LABELS) as FeatureGroup[])
    .map((group) => ({ group, features: catalogue.features.filter((feature) => feature.group === group) }))
    .filter((entry) => entry.features.length > 0);
  return (
    <div tabIndex={0} role="region" aria-label="Scrollable plan comparison" className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
      <table className="w-full min-w-[620px] border-collapse text-[14px]">
        <caption className="sr-only">Features in each plan</caption>
        <thead>
          <tr className="border-border-3 border-b">
            <th scope="col" className="w-[46%] py-3 text-left font-semibold">
              Feature
            </th>
            {plans.map((plan) => (
              <th key={plan.code} scope="col" className="px-3 py-3 text-center font-semibold">
                {plan.name}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map(({ group, features }) => (
          <tbody key={group}>
            <tr>
              <th
                scope="colgroup"
                colSpan={plans.length + 1}
                className="pt-6 pb-2 text-left text-[13px] font-semibold tracking-[0.01em]"
              >
                {GROUP_LABELS[group]}
              </th>
            </tr>
            {features.map((feature) => (
              <tr key={feature.key} className="border-border border-t">
                <th scope="row" className="py-2.5 pr-4 text-left font-normal">
                  <span className="font-medium">{feature.label}</span>
                  <span className="text-muted block text-[13px]">{feature.description}</span>
                </th>
                {plans.map((plan) => (
                  <Cell key={plan.code} feature={feature} included={plan.features.includes(feature.key)} />
                ))}
              </tr>
            ))}
          </tbody>
        ))}
        <tbody>
          <tr>
            <th scope="colgroup" colSpan={plans.length + 1} className="pt-6 pb-2 text-left text-[13px] font-semibold">
              Limits
            </th>
          </tr>
          {(Object.keys(LIMIT_LABELS) as LimitKey[]).map((key) => (
            <tr key={key} className="border-border border-t">
              <th scope="row" className="py-2.5 pr-4 text-left font-medium">
                {LIMIT_LABELS[key]}
              </th>
              {plans.map((plan) => (
                <td key={plan.code} className="px-3 py-2.5 text-center font-semibold">
                  {limitText(plan, key)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
