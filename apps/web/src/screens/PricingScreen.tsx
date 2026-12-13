import { useEffect, useState, type JSX } from 'react';
import type { BillingInterval } from '@nayaro/shared';
import { SiteFooter, SiteHeader, TrialButton, siteContainer } from '@/components/marketing/SiteChrome';
import { FeatureComparison, IntervalToggle, PlanColumns } from '@/features/subscription/components/PlanTable';
import { usePublicPlans } from '@/features/subscription/hooks/useSubscription';
import { cn } from '@/lib/utils';
import momoPhoto from '@/assets/photos/momo-plates.jpg';

const QUESTIONS: readonly (readonly [string, string])[] = [
  [
    'What does the free trial include?',
    'Everything. For 14 days your restaurant has every feature of the Pro plan, with no card and nothing to cancel. Near the end we suggest the plan that fits what your team actually used.',
  ],
  [
    'What happens when the trial ends?',
    'Nothing is deleted and nothing is charged. Your restaurant becomes read-only: everyone can still sign in and see every order, bill and report, and bills already open can be paid and closed. New orders start again as soon as you choose a plan.',
  ],
  [
    'How do I pay?',
    'By bank transfer or another manual payment. You report the payment reference in the app and the Nayaro team confirms it. Nayaro RMS never charges you automatically.',
  ],
  [
    'Can I choose a plan before the trial ends?',
    'Yes. Pay early and the remaining trial days are kept: your paid period starts the day the trial would have ended.',
  ],
  [
    'Can I change plans later?',
    'Upgrades start as soon as the payment is confirmed. A move to a smaller plan starts at the end of the period you have paid for, and your records stay readable either way.',
  ],
];

/** The public pricing page. Every price and feature on it comes from the server's plan catalogue. */
export function PricingScreen(): JSX.Element {
  const [interval, setInterval] = useState<BillingInterval>('MONTH');
  const plans = usePublicPlans();
  useEffect(() => {
    document.title = 'Pricing · Nayaro RMS';
  }, []);

  return (
    <div className="bg-base text-text min-h-dvh">
      <a
        href="#main-content"
        className="bg-navy sr-only z-50 rounded-control px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content">
        <section className={cn(siteContainer, 'grid gap-8 pt-14 pb-10 sm:pt-20 lg:grid-cols-12')}>
          <div className="lg:col-span-8">
            <h1 className="font-display text-[2.75rem] leading-[1] font-bold text-balance sm:text-[4.25rem]">
              Try everything. Free for 14 days.
            </h1>
            <p className="text-text-2 mt-5 max-w-xl text-[18px] leading-relaxed">
              No payment card required. No upfront commitment. Every feature is on from the first day, and when the
              trial ends you choose the plan that fits.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <TrialButton size="lg" />
              <span className="text-muted text-[14px]">Every plan, every feature, for 14 days.</span>
            </div>
          </div>
        </section>

        <section aria-labelledby="plans-heading" className={cn(siteContainer, 'pb-16')}>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <h2 id="plans-heading" className="text-[26px] font-bold tracking-[-0.02em]">
              Plans
            </h2>
            <IntervalToggle value={interval} onChange={setInterval} />
          </div>
          <p className="text-muted mb-5 text-[14px]">Prices in NPR. Compare yearly savings below. Nothing is charged automatically.</p>
          {plans.data === undefined ? (
            <div className="border-border-3 text-muted border-t py-16 text-center text-[15px]" role="status">
              {plans.isError ? 'Prices could not be loaded. Refresh the page to try again.' : 'Loading prices…'}
            </div>
          ) : (
            <>
              <PlanColumns
                catalogue={plans.data}
                interval={interval}
                highlight="STANDARD"
                action={(plan) => (
                  <TrialButton
                    className={cn(
                      'w-full',
                      plan.code !== 'STANDARD' && 'border-border-4 text-text hover:bg-neutral-tint border bg-transparent',
                    )}
                    size="lg"
                  />
                )}
              />
              {plans.data.provisional && (
                <p className="text-muted border-border mt-2 border-t pt-4 text-[13.5px]">
                  Prices are provisional while Nayaro RMS launches and may change. You always see the price before you
                  pay, and nothing is charged automatically.
                </p>
              )}
            </>
          )}
        </section>

        {plans.data !== undefined && (
          <section aria-labelledby="compare-heading" className="border-border bg-surface border-y">
            <div className={cn(siteContainer, 'grid grid-cols-1 gap-8 py-16 lg:grid-cols-12')}>
              <div className="lg:col-span-3">
                <h2 id="compare-heading" className="text-[26px] leading-tight font-bold tracking-[-0.02em]">
                  Compare every feature
                </h2>
                <p className="text-muted mt-3 text-[15px] leading-relaxed">
                  Plans are cumulative: each one includes everything in the plan before it.
                </p>
              </div>
              <div className="min-w-0 lg:col-span-9">
                <FeatureComparison catalogue={plans.data} />
              </div>
            </div>
          </section>
        )}

        <section aria-labelledby="faq-heading" className={cn(siteContainer, 'grid gap-8 py-16 lg:grid-cols-12')}>
          <h2 id="faq-heading" className="text-[26px] leading-tight font-bold tracking-[-0.02em] lg:col-span-3">
            About the trial and billing
          </h2>
          <dl className="border-border-3 divide-border divide-y border-t lg:col-span-9">
            {QUESTIONS.map(([question, answer]) => (
              <div key={question} className="grid gap-2 py-5 sm:grid-cols-9 sm:gap-6">
                <dt className="text-[16px] font-semibold sm:col-span-4">{question}</dt>
                <dd className="text-text-2 text-[15px] leading-relaxed sm:col-span-5">{answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="border-border border-t">
          <div className={cn(siteContainer, 'grid items-stretch gap-0 py-0 lg:grid-cols-12')}>
            <div className="flex flex-col justify-center py-14 lg:col-span-6 lg:pr-12">
              <h2 className="font-display text-[2.25rem] leading-[1.04] font-bold text-balance sm:text-[3rem]">
                Run tonight’s service on Nayaro RMS.
              </h2>
              <p className="text-text-2 mt-4 max-w-md text-[17px] leading-relaxed">
                Add your menu and tables, take a test order and print the first bill during your trial.
              </p>
              <div className="mt-7">
                <TrialButton size="lg" />
              </div>
            </div>
            <figure className="relative -mx-5 min-h-72 overflow-hidden sm:-mx-8 lg:col-span-6 lg:mx-0 lg:-mr-8">
              <img
                src={momoPhoto}
                alt="Plates of momo ready to leave the kitchen"
                loading="lazy"
                className="absolute inset-0 size-full object-cover"
              />
            </figure>
          </div>
        </section>
      </main>
      <SiteFooter note="Photograph from Unsplash by Eugeniya Belova, used under the Unsplash License." />
    </div>
  );
}
