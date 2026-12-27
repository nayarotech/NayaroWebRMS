/**
 * Subscriptions and entitlements: the vocabulary the API and the web app
 * share. Which plan includes which feature is NOT decided here: that lives in
 * the database (PlanFeature) so operators can change it without a deploy. This
 * file only names the features, so a feature id is stable and every place that
 * checks one checks the same string.
 */

/** Stable feature identifiers. Never rename one: plans and overrides store them. */
export const FEATURE_KEYS = [
  // Starter: what every restaurant needs every day.
  'pos.orders',
  'menu.manage',
  'menu.availability',
  'floor.tables',
  'kitchen.tickets',
  'billing.invoices',
  'payments.cash',
  'payments.digital',
  'payments.card',
  'payments.split',
  'discounts.basic',
  'staff.basic',
  'cash.drawer',
  'reports.daily',
  'settings.restaurant',
  // Standard.
  'kitchen.display',
  'inventory',
  'expenses',
  'qr.menu',
  'staff.duties',
  'reports.analytics',
  'menu.offers',
  // Pro.
  'payroll',
  'online.ordering',
  'customers.crm',
  'loyalty',
  'guests.marketing',
  'support.priority',
  // Regulated: a plan can include them, only a compliance activation turns them on.
  'compliance.ird_einvoice',
  'compliance.cbms',
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export function isFeatureKey(value: string): value is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(value);
}

/** Group used to lay out plan comparisons. */
export type FeatureGroup = 'service' | 'money' | 'kitchen' | 'stock' | 'people' | 'guests' | 'insight' | 'compliance';

/**
 * Whether the capability exists in the product today. The pricing page and
 * plan screens must never present a PENDING_APPROVAL or NOT_YET_AVAILABLE
 * feature as something a restaurant can use.
 */
export type FeatureAvailability = 'AVAILABLE' | 'PENDING_APPROVAL' | 'NOT_YET_AVAILABLE';

export interface FeatureDefinition {
  readonly key: FeatureKey;
  readonly label: string;
  readonly description: string;
  readonly group: FeatureGroup;
  readonly availability: FeatureAvailability;
  /** Needs regulatory activation on top of the plan (IRD, CBMS). */
  readonly regulated: boolean;
}

const f = (
  key: FeatureKey,
  group: FeatureGroup,
  label: string,
  description: string,
  availability: FeatureAvailability = 'AVAILABLE',
  regulated = false,
): FeatureDefinition => ({ key, group, label, description, availability, regulated });

export const FEATURES: readonly FeatureDefinition[] = [
  f('pos.orders', 'service', 'POS and orders', 'Dine-in and takeaway orders, notes, moving tables.'),
  f('floor.tables', 'service', 'Tables and floor plan', 'Areas, tables and live table status.'),
  f('menu.manage', 'service', 'Menu and categories', 'Dishes, prices and Nepali names. Unlimited items.'),
  f('menu.availability', 'service', 'Dish availability', 'Mark dishes sold out for the day.'),
  f('kitchen.tickets', 'kitchen', 'Kitchen order tickets', 'Send orders to the kitchen and print the ticket.'),
  f('billing.invoices', 'money', 'Bills and tax invoices', 'Pre-bills, invoices with fiscal-year numbers, VAT and PAN, reprints and voids.'),
  f('payments.cash', 'money', 'Cash payments', 'Cash received and change, recorded to the drawer.'),
  f('payments.digital', 'money', 'Digital / QR payments', 'Record Fonepay, eSewa, Khalti or bank QR payments the cashier has confirmed.'),
  f('payments.card', 'money', 'Card payments', 'Record card payments taken on your own terminal.'),
  f('payments.split', 'money', 'Split payments', 'Split by amount or by item, across several methods.'),
  f('discounts.basic', 'money', 'Discounts', 'Fixed or percentage discounts, with approval rules.'),
  f('cash.drawer', 'money', 'Cash drawer', 'Opening float, cash in and out, counting up.'),
  f('reports.daily', 'insight', 'End of day', 'Daily sales, payments and the Z report.'),
  f('staff.basic', 'people', 'Staff accounts', 'Owner, manager, cashier, waiter and kitchen roles.'),
  f('settings.restaurant', 'service', 'Restaurant settings', 'Tax, service charge, bill layout and business day.'),
  f('kitchen.display', 'kitchen', 'Kitchen display', 'A live ticket board for the kitchen screen, with timers.'),
  f('inventory', 'stock', 'Inventory and recipes', 'Ingredients, recipes, stock movements and low-stock alerts.'),
  f('expenses', 'stock', 'Expenses', 'Spending, suppliers and receipts.'),
  f('qr.menu', 'guests', 'QR menu', 'A menu guests open from a QR code on the table.'),
  f('staff.duties', 'people', 'Staff duties', 'Give staff extra duties such as taking orders or running the kitchen.'),
  f('reports.analytics', 'insight', 'Sales analytics', 'Trends, best sellers and period comparisons.'),
  f('menu.offers', 'service', 'Set menus and offers', 'Combos, happy hours and scheduled prices.'),
  f('payroll', 'people', 'Payroll', 'Monthly salaries, advances and salary payments.'),
  f('online.ordering', 'guests', 'Online ordering', 'Pickup and delivery orders from your own ordering page.'),
  f('customers.crm', 'guests', 'Customer accounts and credit', 'Customer records, house accounts, credit and repayments.'),
  f('loyalty', 'guests', 'Loyalty points', 'Earn and redeem points on settled bills.'),
  f('guests.marketing', 'guests', 'Guest list and WhatsApp', 'Table QR sign-up, visit tracking, birthdays and WhatsApp messages to your guests.'),
  f('support.priority', 'people', 'Priority support', 'Faster answers from the Nayaro team.'),
  f(
    'compliance.ird_einvoice',
    'compliance',
    'IRD electronic invoicing',
    'Electronic invoicing under IRD rules.',
    'PENDING_APPROVAL',
    true,
  ),
  f(
    'compliance.cbms',
    'compliance',
    'CBMS integration',
    'Sending invoices to the IRD Central Billing Monitoring System.',
    'NOT_YET_AVAILABLE',
    true,
  ),
];

export function featureDefinition(key: FeatureKey): FeatureDefinition {
  const found = FEATURES.find((feature) => feature.key === key);
  if (!found) throw new Error(`Unknown feature ${key}`);
  return found;
}

export const LIMIT_KEYS = ['staff.accounts', 'locations'] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export const LIMIT_LABELS: Readonly<Record<LimitKey, string>> = {
  'staff.accounts': 'Staff accounts',
  locations: 'Locations',
};

export type PlanCode = 'STARTER' | 'STANDARD' | 'PRO';
export type BillingInterval = 'MONTH' | 'YEAR';

export type SubscriptionStatus =
  | 'TRIALING'
  | 'ACTIVE'
  | 'PAYMENT_PENDING'
  | 'PAST_DUE'
  | 'GRACE'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'EXPIRED';

/**
 * What the restaurant may do right now, whatever its plan:
 *   FULL       normal operation;
 *   READ_ONLY  subscription ended: sign in, read history, finish orders and
 *              payments already in progress, choose a plan;
 *   BLOCKED    suspended by Nayaro: nothing.
 */
export type AccessMode = 'FULL' | 'READ_ONLY' | 'BLOCKED';

/** Why a feature the plan includes is still off. */
export type FeatureBlock = 'NOT_IN_PLAN' | 'REGULATORY' | 'NOT_YET_AVAILABLE' | 'READ_ONLY';

export interface PlanPriceDto {
  readonly interval: BillingInterval;
  readonly amountPaisa: number;
  readonly currencyCode: string;
  readonly isPromotional: boolean;
  readonly label: string | null;
  readonly effectiveTo: string | null;
}

export interface PlanDto {
  readonly code: PlanCode;
  readonly name: string;
  readonly rank: number;
  readonly tagline: string;
  readonly description: string;
  readonly version: number;
  /** Every feature the plan includes, inherited ones too. */
  readonly features: readonly FeatureKey[];
  /** Only the features this plan adds over the one below it. */
  readonly addedFeatures: readonly FeatureKey[];
  /** null = unlimited. */
  readonly limits: Readonly<Partial<Record<LimitKey, number | null>>>;
  readonly prices: readonly PlanPriceDto[];
}

/** GET /public/plans: everything the pricing page needs, from the server. */
export interface PlanCatalogue {
  readonly plans: readonly PlanDto[];
  readonly features: readonly FeatureDefinition[];
  readonly trialDays: number;
  /** True: prices are provisional and are not being charged. */
  readonly provisional: boolean;
  readonly irdSoftwareApproval: 'NOT_APPROVED' | 'PENDING' | 'APPROVED';
}

export interface UsageLimitDto {
  readonly key: LimitKey;
  readonly label: string;
  readonly used: number;
  readonly limit: number | null;
}

export interface PlanRecommendation {
  readonly planCode: PlanCode;
  /** Plain sentences naming the features that drove it. */
  readonly reasons: readonly string[];
  /** Features used during the window, most used first. */
  readonly usedFeatures: readonly { readonly key: FeatureKey; readonly days: number }[];
}

export interface TrialNoticeDto {
  readonly dayMark: number;
  readonly title: string;
  readonly body: string;
}

/** The restaurant's own view of its subscription. */
export interface SubscriptionSummary {
  readonly status: SubscriptionStatus;
  readonly access: AccessMode;
  readonly planCode: PlanCode | null;
  readonly planName: string | null;
  readonly interval: BillingInterval | null;
  readonly isTrial: boolean;
  readonly trialEndsAt: string | null;
  /** Whole days left in the trial, never negative. */
  readonly trialDaysLeft: number | null;
  readonly currentPeriodEnd: string | null;
  readonly graceEndsAt: string | null;
  readonly scheduledPlanCode: PlanCode | null;
  readonly scheduledInterval: BillingInterval | null;
  readonly scheduledChangeAt: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly grandfathered: boolean;
  readonly timezone: string;
  readonly features: readonly FeatureKey[];
  /** Features the plan includes that are still off, and why. */
  readonly blockedFeatures: readonly { readonly key: FeatureKey; readonly reason: FeatureBlock }[];
  readonly limits: readonly UsageLimitDto[];
  readonly notice: TrialNoticeDto | null;
}

export interface SubscriptionPaymentDto {
  readonly id: string;
  readonly planCode: PlanCode;
  readonly interval: BillingInterval;
  readonly amountPaisa: number;
  readonly method: string;
  readonly reference: string | null;
  readonly status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly createdAt: string;
  readonly verifiedAt: string | null;
  readonly rejectedReason: string | null;
}

export interface SubscriptionEventDto {
  readonly id: string;
  readonly type: string;
  readonly fromStatus: SubscriptionStatus | null;
  readonly toStatus: SubscriptionStatus | null;
  readonly fromPlanCode: string | null;
  readonly toPlanCode: string | null;
  readonly actorType: string;
  readonly actorName: string | null;
  readonly reason: string | null;
  readonly createdAt: string;
}

/** GET /subscription: the owner's subscription and billing page. */
export interface SubscriptionDetail {
  readonly summary: SubscriptionSummary;
  readonly catalogue: PlanCatalogue;
  readonly recommendation: PlanRecommendation | null;
  readonly payments: readonly SubscriptionPaymentDto[];
  readonly history: readonly SubscriptionEventDto[];
  /** Where to send a bank transfer; null until Nayaro configures it. */
  readonly bankTransfer: { readonly accountName: string; readonly accountNumber: string; readonly bank: string } | null;
}

export interface ChoosePlanRequest {
  readonly planCode: PlanCode;
  readonly interval: BillingInterval;
}

/** What changes if the restaurant moves to a plan: shown before confirming. */
export interface PlanChangePreview {
  readonly fromPlanCode: PlanCode | null;
  readonly toPlanCode: PlanCode;
  readonly interval: BillingInterval;
  readonly amountPaisa: number;
  /** When the new plan starts: the trial or period end, or now. */
  readonly effectiveAt: string;
  readonly lostFeatures: readonly FeatureKey[];
  readonly gainedFeatures: readonly FeatureKey[];
  /** Limits the restaurant already exceeds on the new plan. */
  readonly overLimits: readonly UsageLimitDto[];
}

export interface ReportPaymentRequest {
  readonly planCode: PlanCode;
  readonly interval: BillingInterval;
  readonly amountPaisa: number;
  readonly method: 'BANK_TRANSFER' | 'WALLET_MANUAL' | 'CASH' | 'CHEQUE';
  readonly reference: string;
  readonly note?: string;
}

/** Error code when a request needs a feature the restaurant does not have. */
export const FEATURE_NOT_IN_PLAN = 'FEATURE_NOT_IN_PLAN';
export const SUBSCRIPTION_READ_ONLY = 'SUBSCRIPTION_EXPIRED';
export const PLAN_LIMIT_REACHED = 'PLAN_LIMIT_REACHED';

export function formatPlanPrice(amountPaisa: number): string {
  return `Rs\u00a0${(amountPaisa / 100).toLocaleString('en-IN', { minimumFractionDigits: amountPaisa % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// ---------------------------------------------------------------------------
// Platform console (Nayaro operators)
// ---------------------------------------------------------------------------

export interface PlatformSubscriptionRow {
  readonly restaurantId: string;
  readonly workspace: string;
  readonly name: string;
  readonly status: SubscriptionStatus;
  readonly access: AccessMode;
  readonly planCode: PlanCode | null;
  readonly interval: BillingInterval | null;
  readonly grandfathered: boolean;
  readonly trialEndsAt: string | null;
  readonly currentPeriodEnd: string | null;
  /** When access changes by itself next (trial end, renewal, grace end). */
  readonly accessEndsAt: string | null;
  readonly scheduledPlanCode: PlanCode | null;
  readonly recommendedPlanCode: PlanCode | null;
  readonly pendingPayments: number;
  readonly createdAt: string;
}

export interface PlatformSubscriptionMetrics {
  readonly generatedAt: string;
  readonly counts: Readonly<Record<SubscriptionStatus, number>>;
  readonly byPlan: Readonly<Record<string, number>>;
  readonly trials: {
    readonly active: number;
    readonly newLast7Days: number;
    readonly endingIn3Days: number;
    readonly expired: number;
    readonly extended: number;
    readonly converted: number;
    /** converted / (converted + expired trials), 0..1, null with no finished trials. */
    readonly conversionRate: number | null;
    readonly averageDaysToConvert: number | null;
  };
  /** Feature id -> restaurants on a trial that used it in the last 30 days. */
  readonly trialFeatureAdoption: readonly { readonly key: FeatureKey; readonly restaurants: number }[];
  /** Recommended vs chosen plan for converted trials. */
  readonly recommendedVsChosen: readonly { readonly recommended: PlanCode | null; readonly chosen: PlanCode; readonly restaurants: number }[];
  readonly revenue: {
    /** Verified subscription payments, by calendar month (UTC), newest first. */
    readonly byMonth: readonly { readonly month: string; readonly amountPaisa: number; readonly payments: number }[];
    /** Monthly-equivalent of active paid subscriptions at current prices. */
    readonly monthlyRecurringPaisa: number;
  };
  readonly upcomingRenewals: readonly PlatformSubscriptionRow[];
  readonly pendingPayments: number;
}

export interface PlatformPaymentRow extends SubscriptionPaymentDto {
  readonly restaurantId: string;
  readonly restaurantName: string;
  readonly workspace: string;
  readonly note: string | null;
}

export interface PlatformOverrideDto {
  readonly id: string;
  readonly featureKey: FeatureKey | null;
  readonly granted: boolean;
  readonly limitKey: LimitKey | null;
  readonly limitValue: number | null;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly reason: string;
  readonly revokedAt: string | null;
}

export interface PlatformTenantSubscription {
  readonly summary: SubscriptionSummary;
  readonly recommendation: PlanRecommendation | null;
  readonly payments: readonly SubscriptionPaymentDto[];
  readonly history: readonly SubscriptionEventDto[];
  readonly overrides: readonly PlatformOverrideDto[];
  readonly compliance: readonly { readonly kind: string; readonly status: string; readonly note: string | null; readonly updatedAt: string }[];
  readonly lockedPricePaisa: number | null;
  readonly trialDeniedReason: string | null;
}

export interface PlatformCataloguePlan extends PlanDto {
  readonly isActive: boolean;
  readonly isPublic: boolean;
  readonly ownFeatures: readonly FeatureKey[];
  readonly priceHistory: readonly (PlanPriceDto & { readonly effectiveFrom: string })[];
}

export interface PlatformCatalogue {
  readonly plans: readonly PlatformCataloguePlan[];
  readonly features: readonly FeatureDefinition[];
  readonly settings: {
    readonly trialDays: number;
    readonly graceDays: number;
    readonly noticeDays: readonly number[];
    readonly irdSoftwareApproval: 'NOT_APPROVED' | 'PENDING' | 'APPROVED';
    readonly cbmsIntegration: string;
    readonly bankTransfer: { readonly accountName: string; readonly accountNumber: string; readonly bank: string } | null;
  };
}
