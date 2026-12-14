import { useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Check } from 'lucide-react';
import { formatPlanPrice, type BillingInterval, type EnquiryKind } from '@nayaro/shared';
import { EnquiryDialog } from '@/features/enquiries/EnquiryDialog';
import { SiteFooter, SiteHeader, TrialButton, WatchDemoButton, siteContainer } from '@/components/marketing/SiteChrome';
import { usePublicPlans } from '@/features/subscription/hooks/useSubscription';
import { IntervalToggle, priceFor, yearlySaving } from '@/features/subscription/components/PlanTable';
import { cn } from '@/lib/utils';
import posShot from '@/assets/product/pos.webp';
import floorShot from '@/assets/product/floor.webp';
import kitchenShot from '@/assets/product/kitchen.webp';
import checkoutShot from '@/assets/product/checkout.webp';
import dashboardShot from '@/assets/product/dashboard.webp';
import counterPhoto from '@/assets/photos/khaja-ghar-counter-kathmandu.jpg';

/**
 * The public front door at "/". Modern Courtyard: warm white, charcoal type
 * on a 12-column grid, vermilion for the one thing to do, and the proof is
 * real: photographs of Nepali restaurants and screenshots of the running
 * product with demo data. Signed-in staff never see it.
 *
 * Every claim here is something the product does today. No customer counts,
 * testimonials, certifications or integrations it does not have.
 */
export function LandingScreen(): JSX.Element {
  const [enquiry, setEnquiry] = useState<{ kind: EnquiryKind; page: string } | null>(null);
  const enquire = (page: string) => (kind: EnquiryKind) => {
    setEnquiry({ kind, page });
  };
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
        <Hero onEnquire={enquire('/#top')} />
        <ServiceRun />
        <Stations />
        <MadeForNepal />
        <Roles />
        <YourData />
        <PlansTeaser />
        <Faq />
        <Closing onEnquire={enquire('/#cta')} />
      </main>
      <SiteFooter
        note={
          <>
            Photographs from Unsplash by Dipesh Manandhar and Abhishek Sanwa Limbu, used under the Unsplash License.
            Product screenshots show a demo restaurant with sample data.
          </>
        }
      />
      <EnquiryDialog
        kind={enquiry?.kind ?? null}
        page={enquiry?.page ?? '/'}
        onClose={() => {
          setEnquiry(null);
        }}
      />
    </div>
  );
}

function SectionHeading({
  id,
  children,
  lead,
  className,
}: {
  id?: string;
  children: ReactNode;
  lead?: ReactNode;
  className?: string;
}): JSX.Element {
  return (
    <div className={className}>
      <h2
        id={id}
        className="font-display text-[2rem] leading-[1.04] font-bold text-balance sm:text-[2.75rem]"
      >
        {children}
      </h2>
      {lead !== undefined && <p className="text-text-2 mt-4 max-w-xl text-[17px] leading-relaxed">{lead}</p>}
    </div>
  );
}

/** A product screenshot in a hairline frame. The caption says it is demo data. */
function Screenshot({
  src,
  alt,
  className,
  eager = false,
}: {
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
}): JSX.Element {
  return (
    <figure className={className}>
      <img
        src={src}
        alt={alt}
        width={1600}
        height={1000}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="border-border-3 block h-auto w-full rounded-panel border bg-white shadow-[0_1px_2px_rgb(28_26_23/6%),0_24px_48px_-28px_rgb(28_26_23/28%)]"
      />
      <figcaption className="text-muted mt-2.5 text-[13px]">Demo restaurant, sample data.</figcaption>
    </figure>
  );
}

function Ticks({ items, className }: { items: readonly string[]; className?: string }): JSX.Element {
  return (
    <ul className={cn('space-y-2.5 text-[15.5px]', className)}>
      {items.map((item) => (
        <li key={item} className="text-text-2 flex gap-3">
          <Check size={17} strokeWidth={2.4} aria-hidden className="text-accent mt-[3px] shrink-0" />
          {item}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------

function Hero({ onEnquire }: { readonly onEnquire: (kind: EnquiryKind) => void }): JSX.Element {
  return (
    <section id="top" className="border-border border-b">
      <div className={cn(siteContainer, 'grid items-center gap-10 pt-12 pb-14 sm:pt-16 lg:grid-cols-12 lg:gap-10 lg:py-20')}>
        <div className="flex flex-col lg:col-span-5">
          <h1 className="font-display text-[2.75rem] leading-[0.98] font-bold text-balance sm:text-[4rem] lg:text-[3.5rem] xl:text-[4.25rem]">
            Every station opens onto the same order.
          </h1>
          <p className="text-text-2 mt-6 max-w-xl text-[18px] leading-relaxed sm:text-[19px]">
            Nayaro RMS runs the floor, the kitchen, the counter and the day’s close for restaurants in Nepal, on the
            laptop, tablet or phone you already have.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <TrialButton size="lg" />
            <WatchDemoButton size="lg" />
          </div>
          <p className="text-muted mt-5 text-[14.5px]">
            Try everything. Free for 14 days. No payment card required. No upfront commitment.
          </p>
          <p className="text-muted mt-3 text-[14.5px]">
            Prefer a guided walkthrough?{' '}
            <button
              type="button"
              onClick={() => {
                onEnquire('demo');
              }}
              className="text-accent-text hover:text-text focus-visible:ring-accent/40 inline-flex min-h-11 items-center rounded-control font-semibold underline decoration-current/40 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
            >
              Book a demo
            </button>
          </p>
        </div>
        <HeroProduct />
      </div>
    </section>
  );
}

/** Actual application captures, with a readable crop of each supporting station. */
function HeroProduct(): JSX.Element {
  return (
    <figure aria-label="Nayaro RMS connects ordering, kitchen, billing and daily close" className="hero-product min-w-0 lg:col-span-7">
      <div className="relative pb-20 sm:pt-10 sm:pb-24">
        <div className="bg-surface overflow-hidden rounded-panel shadow-[0_12px_40px_-12px_rgb(28_26_23/24%)]">
          <div className="border-border bg-surface flex items-center justify-between border-b px-4 py-2.5 text-[13px]">
            <span className="font-semibold">The counter · POS & orders</span>
            <span className="text-muted">Nayaro RMS</span>
          </div>
          <img src={posShot} alt="Actual Nayaro POS with bilingual menu, selected dishes and a live table order." width={1600} height={1000} fetchPriority="high" className="block h-auto w-full" />
        </div>
        <div className="hero-support bg-surface absolute -bottom-2 left-0 w-[56%] overflow-hidden rounded-card shadow-[0_8px_24px_-8px_rgb(28_26_23/28%)] sm:bottom-2 sm:-left-4 sm:w-[48%]">
          <p className="border-border border-b px-3 py-2 text-[12px] font-semibold">The kitchen · Ticket queue</p>
          <div className="relative aspect-[1.65] overflow-hidden">
            <img src={kitchenShot} alt="Actual kitchen tickets with quantities, dish names and preparation status." width={1600} height={1000} className="absolute top-0 left-0 w-[220%] max-w-none" />
          </div>
        </div>
        <div className="hero-support bg-surface absolute right-0 bottom-7 w-[40%] overflow-hidden rounded-card shadow-[0_8px_24px_-8px_rgb(28_26_23/28%)] sm:-right-3 sm:bottom-12 sm:w-[38%]">
          <p className="border-border border-b px-3 py-2 text-[12px] font-semibold">Billing · Cash & change</p>
          <div className="relative aspect-[1.45] overflow-hidden">
            <img src={checkoutShot} alt="Actual checkout showing amount due, payment methods, cash received and change to give." width={1600} height={1000} className="absolute top-0 left-0 w-[135%] max-w-none" />
          </div>
        </div>
      </div>
      <figcaption className="text-muted mt-5 text-[12px] leading-relaxed">Real Nayaro RMS screens · Demo restaurant, sample data.<br />Orders → kitchen → billing → daily close, in one workspace.</figcaption>
    </figure>
  );
}

const STEPS = [
  {
    title: 'Seat a table',
    body: 'Tap a table on the floor plan or start a takeaway at the counter. Waiters, cashiers and managers all see the same live board.',
  },
  {
    title: 'Send to the kitchen',
    body: 'Tap Send and the ticket is on the kitchen screen at once, with a timer and a “food ready” chime. Or print it, on any plan.',
  },
  {
    title: 'Bill and get paid',
    body: 'VAT, service charge and rounding worked out. Cash with change, QR, card or credit, or split between them.',
  },
  {
    title: 'Close the day',
    body: 'Count the drawer, print the Z report and see every discount, void and cancellation, with who did it and why.',
  },
] as const;

function ServiceRun(): JSX.Element {
  return (
    <section id="how" aria-labelledby="how-heading" className="border-border border-b">
      <div className={cn(siteContainer, 'py-16 sm:py-20')}>
        <SectionHeading
          id="how-heading"
          className="max-w-3xl"
          lead="Today it is order pads, a shouted kitchen, a calculator at the counter and a notebook at closing. Nayaro RMS joins them into one flow every station shares."
        >
          One service, start to close.
        </SectionHeading>
        <ol className="border-border-3 mt-12 grid border-t sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="border-border border-b py-6 sm:pr-6 lg:border-b-0 lg:border-l lg:px-6 lg:first:border-l-0 lg:first:pl-0"
            >
              <span className="font-serial text-accent-text text-[14px] font-bold">Step {index + 1}</span>
              <h3 className="mt-2 text-[20px] font-bold tracking-[-0.02em]">{step.title}</h3>
              <p className="text-text-2 mt-2 text-[15px] leading-relaxed">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Station({
  title,
  lead,
  items,
  shot,
  alt,
  flip = false,
}: {
  title: string;
  lead: string;
  items: readonly string[];
  shot: string;
  alt: string;
  flip?: boolean;
}): JSX.Element {
  return (
    <div className="grid items-center gap-8 py-12 lg:grid-cols-12 lg:gap-8 lg:py-16">
      <div className={cn('lg:col-span-4', flip && 'lg:order-2 lg:col-start-9')}>
        <h3 className="font-display text-[1.75rem] leading-[1.06] font-bold text-balance sm:text-[2.25rem]">{title}</h3>
        <p className="text-text-2 mt-4 text-[16.5px] leading-relaxed">{lead}</p>
        <Ticks items={items} className="mt-6" />
      </div>
      <Screenshot src={shot} alt={alt} className={cn('lg:col-span-8', flip && 'lg:order-1 lg:col-start-1')} />
    </div>
  );
}

function Stations(): JSX.Element {
  return (
    <section id="product" aria-labelledby="product-heading" className="border-border bg-surface border-b">
      <div className={cn(siteContainer, 'pt-16 sm:pt-20')}>
        <SectionHeading id="product-heading" className="max-w-3xl">
          Built for the counter, the kitchen and the owner at home.
        </SectionHeading>
        <div className="divide-border divide-y">
          <Station
            title="The floor and the till"
            lead="Areas and tables marked by what they need: seated, cooking, ready to serve, waiting to pay. In word as well as colour, so it reads from across the room."
            items={[
              'One tap on a table opens its order. Move a party to another table in one tap.',
              'Split a bill by amount or by item, or put regulars on credit with statements.',
              'Refunds and voids are recorded with a reason, never deleted.',
            ]}
            shot={floorShot}
            alt="The Nayaro RMS floor plan: areas as tabs, open takeaway orders, and tables marked Preparing, Occupied or Available."
          />
          <Station
            flip
            title="The kitchen"
            lead="Tickets in order with timers, notes like “no onion”, and a chime when food is ready. Late tickets stand out before anyone has to shout."
            items={[
              'Dish names in English and Nepali on every ticket.',
              'Mark a dish sold out and it disappears from every till.',
              'Runs on a wall screen, a tablet or any device with a browser.',
            ]}
            shot={kitchenShot}
            alt="The Nayaro RMS kitchen display: columns of tickets with timers, quantities and notes."
          />
          <Station
            title="The owner’s view"
            lead="Sales, payments, top dishes and the drawer against what was counted, from anywhere."
            items={[
              'Inventory by recipe: each sale deducts its ingredients, and low stock is flagged.',
              'Staff accounts per role, monthly payroll and advances, and loyalty points.',
              'A guest QR menu for every table, always current.',
            ]}
            shot={dashboardShot}
            alt="The Nayaro RMS owner dashboard: today’s sales, live tables, the kitchen queue and the payment mix."
          />
        </div>
      </div>
    </section>
  );
}

const NEPAL = [
  ['Nepali and English', 'Dishes and categories carry a Nepali name next to the English one, on the till, the kitchen screen and the guest QR menu.'],
  ['VAT and service charge', 'Switched on or off and set in Settings, calculated to the paisa once at billing and frozen on the bill.'],
  ['Fiscal-year numbering', 'Invoices are numbered by Nepali fiscal year, and each business day closes in your own time zone.'],
  ['The hardware you have', 'Runs in the browser on a laptop, tablet or phone. Receipts print from the browser at 80 mm, 58 mm or A4.'],
] as const;

function MadeForNepal(): JSX.Element {
  return (
    <section aria-labelledby="nepal-heading" className="border-border border-b">
      <div className={cn(siteContainer, 'grid gap-10 py-16 sm:py-20 lg:grid-cols-12 lg:gap-8')}>
        <figure className="relative min-h-[320px] overflow-hidden rounded-panel lg:col-span-5">
          <img
            src={counterPhoto}
            alt="A working khaja counter in Kathmandu, with the kitchen behind and a menu in rupees."
            loading="lazy"
            className="absolute inset-0 size-full object-cover"
          />
        </figure>
        <div className="lg:col-span-6 lg:col-start-7">
          <SectionHeading id="nepal-heading">Made for how restaurants work in Nepal.</SectionHeading>
          <dl className="border-border-3 mt-10 border-t">
            {NEPAL.map(([term, text]) => (
              <div key={term} className="border-border grid gap-1 border-b py-4 sm:grid-cols-[200px_1fr] sm:gap-6">
                <dt className="text-[16px] font-semibold">{term}</dt>
                <dd className="text-text-2 text-[15px] leading-relaxed">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

const ROLES = [
  ['Owner', 'Dashboard, reports, payroll and every setting, from home.'],
  ['Manager', 'Menu, stock, staff, discounts and corrections.'],
  ['Cashier', 'Tables, bills, payments, the drawer and customer credit.'],
  ['Waiter', 'Tables and orders: everything except taking money.'],
  ['Kitchen', 'The ticket board and dish availability. Nothing else.'],
] as const;

function Roles(): JSX.Element {
  return (
    <section aria-labelledby="roles-heading" className="border-border bg-surface border-b">
      <div className={cn(siteContainer, 'grid gap-10 py-16 sm:py-20 lg:grid-cols-12 lg:gap-8')}>
        <SectionHeading
          id="roles-heading"
          className="lg:col-span-5"
          lead="Each person signs in with their own account. The screen shows what their role is for, and the server refuses the rest, so a waiter cannot take payment and only a manager can approve a discount."
        >
          Everyone sees their own job.
        </SectionHeading>
        <dl className="border-border-3 border-t lg:col-span-6 lg:col-start-7">
          {ROLES.map(([role, sees]) => (
            <div key={role} className="border-border grid grid-cols-[110px_1fr] gap-4 border-b py-4">
              <dt className="text-[16px] font-bold">{role}</dt>
              <dd className="text-text-2 text-[15px]">{sees}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const DATA_POINTS = [
  ['Every restaurant is separate', 'Your menu, bills and customers are visible only to your staff. Each restaurant signs in with its own workspace.'],
  ['Nothing is quietly deleted', 'Bills are voided, payments reversed and items cancelled with a reason, never erased. The end-of-day report shows them all.'],
  ['Sign-ins are protected', 'Passwords are hashed, repeated failed sign-ins are throttled, and an owner can see and sign out every device.'],
  ['A double tap never bills twice', 'If the internet drops mid-payment, the till retries safely. The same payment is recorded once.'],
] as const;

function YourData(): JSX.Element {
  return (
    <section aria-labelledby="data-heading" className="border-border border-b">
      <div className={cn(siteContainer, 'py-16 sm:py-20')}>
        <SectionHeading id="data-heading" className="max-w-3xl">
          Money is involved. It is built that way.
        </SectionHeading>
        <dl className="border-border-3 mt-10 grid border-t sm:grid-cols-2">
          {DATA_POINTS.map(([term, text], index) => (
            <div
              key={term}
              className={cn('border-border border-b py-6', index % 2 === 0 ? 'sm:pr-8' : 'sm:border-l sm:pl-8')}
            >
              <dt className="text-[18px] font-bold tracking-[-0.01em]">{term}</dt>
              <dd className="text-text-2 mt-2 text-[15px] leading-relaxed">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function PlansTeaser(): JSX.Element {
  const [interval, setInterval] = useState<BillingInterval>('MONTH');
  const plans = usePublicPlans();
  const sorted = plans.data === undefined ? [] : [...plans.data.plans].sort((a, b) => a.rank - b.rank);
  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="border-border bg-surface border-b">
      <div className={cn(siteContainer, 'grid gap-10 py-16 sm:py-20 lg:grid-cols-12 lg:gap-8')}>
        <div className="lg:col-span-5">
          <SectionHeading
            id="pricing-heading"
            lead="Start with everything for 14 days. Then choose the plan that fits what your restaurant actually used. We suggest one for you."
          >
            Three plans. One trial with everything.
          </SectionHeading>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <TrialButton size="lg" />
            <Link
              to="/pricing"
              className="text-text inline-flex items-center gap-1.5 text-[16px] font-semibold underline-offset-4 hover:underline"
            >
              Compare plans <ArrowRight size={17} aria-hidden />
            </Link>
          </div>
        </div>
        <div className="min-w-0 lg:col-span-6 lg:col-start-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted text-[14px]">Prices in NPR · Compare monthly and yearly</p>
          <IntervalToggle value={interval} onChange={setInterval} />
        </div>
        <ul className="border-border-3 divide-border divide-y border-t">
          {sorted.map((plan) => {
            const amount = priceFor(plan, interval);
            const saving = interval === 'YEAR' ? yearlySaving(plan) : null;
            return (
              <li key={plan.code} className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-1 py-5">
                <span className="text-[20px] font-bold tracking-[-0.02em]">{plan.name}{plan.code === 'STANDARD' && <span className="text-accent-text ml-2 text-[12px] font-semibold">Recommended</span>}</span>
                <span className="font-serial text-[18px] font-bold">
                  {amount === null ? '—' : formatPlanPrice(amount)}
                  <span className="text-muted text-[14px] font-medium"> / {interval === 'YEAR' ? 'year' : 'month'}</span>
                </span>
                <span className="text-muted col-span-2 text-[14.5px]">{plan.tagline}</span>
                {saving !== null && <span className="text-muted col-span-2 text-[13px]">Save {formatPlanPrice(saving)} · about {Math.round(saving / (priceFor(plan, 'MONTH') ?? 1) * 10) / 10} months each year</span>}
              </li>
            );
          })}
          {plans.data?.provisional === true && (
            <li className="text-muted py-4 text-[13px]">Provisional prices; you always see the price before paying.</li>
          )}
        </ul>
        </div>
      </div>
    </section>
  );
}

const FAQ = [
  [
    'Do I need to buy special hardware?',
    'No. Nayaro RMS runs in the browser on the laptop, tablet or phone you already have. Receipts and bills print from the browser to a receipt or office printer.',
  ],
  [
    'Can it handle VAT, service charge and PAN on bills?',
    'Yes. Turn VAT and service charge on or off and set their rates in Settings. Invoices are numbered by Nepali fiscal year and can carry the buyer’s name and PAN.',
  ],
  [
    'Does it connect to eSewa, Fonepay or card machines?',
    'It records QR and card payments but does not talk to the payment provider. The cashier confirms what they saw on the QR stand or card machine, and it is counted separately from cash.',
  ],
  [
    'What happens when the trial ends?',
    'Nothing is deleted and nothing is charged. Your restaurant becomes read-only until you choose a plan, and then carries on with the same menu, history and staff accounts.',
  ],
] as const;

function Faq(): JSX.Element {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="border-border border-b">
      <div className={cn(siteContainer, 'grid gap-10 py-16 sm:py-20 lg:grid-cols-12 lg:gap-8')}>
        <SectionHeading id="faq-heading" className="lg:col-span-4">
          Questions owners ask.
        </SectionHeading>
        <dl className="border-border-3 divide-border divide-y border-t lg:col-span-7 lg:col-start-6">
          {FAQ.map(([question, answer]) => (
            <div key={question} className="py-5">
              <dt className="text-[17px] font-semibold">{question}</dt>
              <dd className="text-text-2 mt-2 text-[15.5px] leading-relaxed">{answer}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Closing({ onEnquire }: { readonly onEnquire: (kind: EnquiryKind) => void }): JSX.Element {
  return (
    <section id="cta" className="bg-accent text-white">
      <div className={cn(siteContainer, 'grid gap-8 py-16 sm:py-20 lg:grid-cols-12 lg:items-end')}>
        <div className="lg:col-span-8">
          <h2 className="font-display text-[2.5rem] leading-[1] font-bold text-balance sm:text-[3.75rem]">
            Try everything. Free for 14 days.
          </h2>
          <p className="mt-4 text-[18px] text-white">No payment card required. No upfront commitment.</p>
        </div>
        <div className="flex flex-wrap gap-3 lg:col-span-4 lg:justify-end">
          <Link
            to="/register"
            className="text-navy inline-flex h-12 items-center rounded-control bg-white px-6 text-[16px] font-semibold hover:bg-[#f5f4f0]"
          >
            Start your free trial
          </Link>
          <button
            type="button"
            onClick={() => {
              onEnquire('quote');
            }}
            className="inline-flex h-12 items-center rounded-control border border-white/60 px-5 text-[16px] font-semibold text-white hover:bg-white/10"
          >
            Ask for a quote
          </button>
        </div>
      </div>
    </section>
  );
}
