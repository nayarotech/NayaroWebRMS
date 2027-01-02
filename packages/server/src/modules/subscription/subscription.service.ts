import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { NayaroPrismaClient } from '@nayaro/database';
import {
  FEATURES,
  LIMIT_KEYS,
  LIMIT_LABELS,
  featureDefinition,
  isFeatureKey,
  type BillingInterval,
  type FeatureKey,
  type LimitKey,
  type PlanCatalogue,
  type PlanChangePreview,
  type PlanCode,
  type PlanDto,
  type PlanRecommendation,
  type SubscriptionDetail,
  type SubscriptionEventDto,
  type SubscriptionPaymentDto,
  type SubscriptionStatus,
  type SubscriptionSummary,
  type TrialNoticeDto,
  type UsageLimitDto,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import type { Transaction } from '../../utils/idempotency';
import {
  canTransition,
  cumulativeFeatures,
  resolveEntitlements,
  type OverrideState,
  type PlanDefinition,
  type Resolution,
  type SubscriptionState,
} from './entitlements';

const DAY_MS = 24 * 60 * 60 * 1000;
type Db = NayaroPrismaClient | Transaction;

function inTransaction<T>(prisma: Db, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return '$transaction' in prisma ? prisma.$transaction(work) : work(prisma);
}

// ---------------------------------------------------------------------------
// Catalogue and platform settings (cached; invalidated on every write here)
// ---------------------------------------------------------------------------

export interface PlatformSubscriptionSettings {
  readonly trialDays: number;
  readonly graceDays: number;
  readonly noticeDays: readonly number[];
  readonly irdSoftwareApproval: 'NOT_APPROVED' | 'PENDING' | 'APPROVED';
  readonly cbmsIntegration: string;
  readonly bankTransfer: { accountName: string; accountNumber: string; bank: string } | null;
}

const DEFAULT_SETTINGS: PlatformSubscriptionSettings = {
  trialDays: 14,
  graceDays: 7,
  noticeDays: [1, 7, 11, 13, 14],
  irdSoftwareApproval: 'NOT_APPROVED',
  cbmsIntegration: 'NOT_IMPLEMENTED',
  bankTransfer: null,
};

interface CacheEntry<T> {
  readonly value: T;
  readonly at: number;
}
const CACHE_MS = 30_000;
let plansCache: CacheEntry<PlanRecord[]> | null = null;
let settingsCache: CacheEntry<PlatformSubscriptionSettings> | null = null;

export function invalidateSubscriptionCaches(): void {
  plansCache = null;
  settingsCache = null;
}

interface PlanRecord extends PlanDefinition {
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly isPublic: boolean;
  readonly prices: readonly {
    interval: BillingInterval;
    amountPaisa: number;
    currencyCode: string;
    isPromotional: boolean;
    label: string | null;
    effectiveFrom: Date;
    effectiveTo: Date | null;
  }[];
}

export async function loadPlans(prisma: Db, now = new Date()): Promise<PlanRecord[]> {
  if (plansCache !== null && now.getTime() - plansCache.at < CACHE_MS) return plansCache.value;
  const rows = await prisma.subscriptionPlan.findMany({
    orderBy: { rank: 'asc' },
    include: { features: true, limits: true, prices: { orderBy: { effectiveFrom: 'asc' } } },
  });
  const value: PlanRecord[] = rows.map((row) => ({
    code: row.code as PlanCode,
    name: row.name,
    rank: row.rank,
    tagline: row.tagline,
    description: row.description,
    isActive: row.isActive,
    isPublic: row.isPublic,
    version: row.version,
    ownFeatures: row.features.map((feature) => feature.featureKey).filter(isFeatureKey),
    limits: Object.fromEntries(
      row.limits.filter((limit) => (LIMIT_KEYS as readonly string[]).includes(limit.limitKey)).map((limit) => [limit.limitKey, limit.value]),
    ) as Partial<Record<LimitKey, number | null>>,
    prices: row.prices.map((price) => ({
      interval: price.interval,
      amountPaisa: price.amountPaisa,
      currencyCode: price.currencyCode,
      isPromotional: price.isPromotional,
      label: price.label,
      effectiveFrom: price.effectiveFrom,
      effectiveTo: price.effectiveTo,
    })),
  }));
  plansCache = { value, at: now.getTime() };
  return value;
}

export async function loadSettings(prisma: Db, now = new Date()): Promise<PlatformSubscriptionSettings> {
  if (settingsCache !== null && now.getTime() - settingsCache.at < CACHE_MS) return settingsCache.value;
  const rows = await prisma.platformSetting.findMany();
  const read = (key: string): unknown => {
    const row = rows.find((candidate) => candidate.key === key);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value) as unknown;
    } catch {
      return undefined;
    }
  };
  const num = (value: unknown, fallback: number, min: number, max: number): number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  const approval = read('compliance.irdSoftwareApproval');
  const bank = read('billing.bankTransfer') as PlatformSubscriptionSettings['bankTransfer'] | undefined;
  const notice = read('trial.noticeDays');
  const value: PlatformSubscriptionSettings = {
    trialDays: num(read('trial.days'), DEFAULT_SETTINGS.trialDays, 0, 90),
    graceDays: num(read('pastDue.graceDays'), DEFAULT_SETTINGS.graceDays, 0, 60),
    noticeDays: Array.isArray(notice) && notice.every((day) => Number.isInteger(day)) ? (notice as number[]) : DEFAULT_SETTINGS.noticeDays,
    irdSoftwareApproval: approval === 'APPROVED' || approval === 'PENDING' ? approval : 'NOT_APPROVED',
    cbmsIntegration: typeof read('compliance.cbmsIntegration') === 'string' ? (read('compliance.cbmsIntegration') as string) : 'NOT_IMPLEMENTED',
    bankTransfer:
      bank && typeof bank === 'object' && typeof bank.accountNumber === 'string' && bank.accountNumber.length > 0 ? bank : null,
  };
  settingsCache = { value, at: now.getTime() };
  return value;
}

/** The price in force for a plan and interval at `at`. */
export function currentPrice(plan: PlanRecord, interval: BillingInterval, at: Date): PlanRecord['prices'][number] | null {
  const t = at.getTime();
  const live = plan.prices.filter(
    (price) =>
      price.interval === interval &&
      price.effectiveFrom.getTime() <= t &&
      (price.effectiveTo === null || price.effectiveTo.getTime() > t),
  );
  // A promotion beats the list price while it runs; otherwise the newest list price.
  return (
    live.filter((price) => price.isPromotional).at(-1) ??
    live.filter((price) => !price.isPromotional).at(-1) ??
    null
  );
}

function toPlanDto(plans: readonly PlanRecord[], plan: PlanRecord, now: Date): PlanDto {
  const all = cumulativeFeatures(plans, plan.code);
  const below = plans.filter((other) => other.isActive && other.rank < plan.rank).sort((a, b) => b.rank - a.rank)[0];
  const inherited = below ? cumulativeFeatures(plans, below.code) : new Set<FeatureKey>();
  const ordered = (set: Set<FeatureKey>): FeatureKey[] => FEATURES.map((feature) => feature.key).filter((key) => set.has(key));
  const prices = (['MONTH', 'YEAR'] as const)
    .map((interval) => currentPrice(plan, interval, now))
    .filter((price): price is NonNullable<typeof price> => price !== null)
    .map((price) => ({
      interval: price.interval,
      amountPaisa: price.amountPaisa,
      currencyCode: price.currencyCode,
      isPromotional: price.isPromotional,
      label: price.label,
      effectiveTo: price.effectiveTo?.toISOString() ?? null,
    }));
  return {
    code: plan.code,
    name: plan.name,
    rank: plan.rank,
    tagline: plan.tagline,
    description: plan.description,
    version: plan.version,
    features: ordered(all),
    addedFeatures: ordered(new Set([...all].filter((key) => !inherited.has(key)))),
    limits: plan.limits,
    prices,
  };
}

export async function loadCatalogue(prisma: Db, now = new Date()): Promise<PlanCatalogue> {
  const [plans, settings] = await Promise.all([loadPlans(prisma, now), loadSettings(prisma, now)]);
  return {
    plans: plans.filter((plan) => plan.isActive && plan.isPublic).map((plan) => toPlanDto(plans, plan, now)),
    features: FEATURES,
    trialDays: settings.trialDays,
    provisional: plans.some((plan) => plan.prices.some((price) => price.label === 'Provisional' && price.effectiveTo === null)),
    irdSoftwareApproval: settings.irdSoftwareApproval,
  };
}

// ---------------------------------------------------------------------------
// Resolution for one restaurant
// ---------------------------------------------------------------------------

export interface RestaurantEntitlements {
  readonly restaurantId: string;
  readonly timezone: string;
  readonly resolution: Resolution;
  readonly subscription: SubscriptionRow | null;
}

type SubscriptionRow = NonNullable<Awaited<ReturnType<typeof loadSubscriptionRow>>>;

async function loadSubscriptionRow(prisma: Db, restaurantId: string) {
  return prisma.subscription.findUnique({ where: { restaurantId } });
}

function toState(row: SubscriptionRow): SubscriptionState {
  return {
    status: row.status,
    planCode: (row.planCode as PlanCode | null) ?? null,
    trialStartedAt: row.trialStartedAt,
    trialEndsAt: row.trialEndsAt,
    currentPeriodEnd: row.currentPeriodEnd,
    graceEndsAt: row.graceEndsAt,
    scheduledPlanCode: (row.scheduledPlanCode as PlanCode | null) ?? null,
    scheduledChangeAt: row.scheduledChangeAt,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    grandfathered: row.grandfathered,
  };
}

export async function resolveRestaurant(
  prisma: Db,
  restaurantId: string,
  now = new Date(),
): Promise<RestaurantEntitlements> {
  const queries = [
    () =>
      prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { isActive: true, status: true, settings: { select: { timezone: true } } },
      }),
    () => loadSubscriptionRow(prisma, restaurantId),
    () => prisma.entitlementOverride.findMany({ where: { restaurantId, revokedAt: null } }),
    () => prisma.subscriptionPayment.count({ where: { restaurantId, status: 'PENDING' } }),
    () => prisma.complianceActivation.findMany({ where: { restaurantId, status: 'ACTIVE' }, select: { kind: true } }),
    () => loadPlans(prisma, now),
    () => loadSettings(prisma, now),
  ] as const;
  // A transaction holds one connection, which must not run queries in
  // parallel; outside one, the pool runs them side by side.
  const inTransaction = !('$transaction' in prisma);
  const results = inTransaction
    ? await queries.reduce<Promise<unknown[]>>(async (acc, query) => [...(await acc), await query()], Promise.resolve([]))
    : await Promise.all(queries.map((query) => query()));
  const [restaurant, row, overrides, pendingPayments, compliance, plans, settings] = results as [
    Awaited<ReturnType<(typeof queries)[0]>>,
    Awaited<ReturnType<(typeof queries)[1]>>,
    Awaited<ReturnType<(typeof queries)[2]>>,
    number,
    { kind: string }[],
    PlanRecord[],
    PlatformSubscriptionSettings,
  ];
  const accountBlocked =
    !restaurant || !restaurant.isActive || restaurant.status === 'SUSPENDED' || restaurant.status === 'CANCELLED';
  const resolution = resolveEntitlements({
    subscription: row ? toState(row) : null,
    plans,
    overrides: overrides as OverrideState[],
    accountBlocked,
    paymentPending: pendingPayments > 0,
    graceDays: settings.graceDays,
    irdApproved: settings.irdSoftwareApproval === 'APPROVED',
    complianceActive: new Set(compliance.map((entry) => entry.kind)),
    now,
  });
  return {
    restaurantId,
    timezone: restaurant?.settings?.timezone ?? 'Asia/Kathmandu',
    resolution,
    subscription: row,
  };
}

/** For public pages (QR menu, online ordering): the feature on and the restaurant operating. */
export async function publicFeatureAvailable(prisma: Db, restaurantId: string, feature: FeatureKey): Promise<boolean> {
  const { resolution } = await resolveRestaurant(prisma, restaurantId);
  return resolution.access === 'FULL' && resolution.features.has(feature);
}

// ---------------------------------------------------------------------------
// Trial creation and abuse prevention
// ---------------------------------------------------------------------------

/** One-way fingerprints of the details a second sign-up would reuse. */
export function trialFingerprints(details: {
  readonly email?: string | null;
  readonly panNumber?: string | null;
  readonly phone?: string | null;
}): string[] {
  const out: string[] = [];
  const add = (kind: string, raw: string | null | undefined, normalise: (value: string) => string): void => {
    if (!raw) return;
    const value = normalise(raw);
    if (value.length < 5) return;
    out.push(createHash('sha256').update(`${kind}:${value}`).digest('hex'));
  };
  add('email', details.email, (value) => value.trim().toLowerCase());
  add('pan', details.panNumber, (value) => value.replace(/\D/g, ''));
  // Last 10 digits: "+977 98..." and "98..." are the same phone.
  add('phone', details.phone, (value) => value.replace(/\D/g, '').slice(-10));
  return out;
}

/**
 * Called inside the restaurant-creation transaction. Every new restaurant
 * gets the full-access trial, unless the same PAN, phone or email already had
 * one: then it starts expired (read-only) and an operator can reinstate it.
 * Nothing here charges anyone or asks for a card.
 */
export async function createTrialSubscription(
  tx: Transaction,
  restaurantId: string,
  details: { readonly email?: string | null; readonly panNumber?: string | null; readonly phone?: string | null },
  options: { readonly trialDays?: number; readonly now?: Date } = {},
): Promise<void> {
  const now = options.now ?? new Date();
  const settings = await loadSettings(tx, now);
  const trialDays = options.trialDays ?? settings.trialDays;
  const fingerprints = trialFingerprints(details);
  const used =
    fingerprints.length === 0
      ? null
      : await tx.trialClaim.findFirst({ where: { fingerprint: { in: fingerprints } }, select: { restaurantId: true } });

  const trialEndsAt = used ? now : new Date(now.getTime() + trialDays * DAY_MS);
  await tx.subscription.create({
    data: {
      restaurantId,
      status: used ? 'EXPIRED' : 'TRIALING',
      trialStartedAt: now,
      trialEndsAt,
      trialDeniedReason: used ? 'These details were already used for a free trial.' : null,
    },
  });
  for (const fingerprint of fingerprints) {
    await tx.trialClaim.upsert({ where: { fingerprint }, update: {}, create: { fingerprint, restaurantId } });
  }
  await tx.subscriptionEvent.create({
    data: {
      restaurantId,
      type: used ? 'TRIAL_DENIED' : 'TRIAL_STARTED',
      toStatus: used ? 'EXPIRED' : 'TRIALING',
      actorType: 'SYSTEM',
      reason: used
        ? 'A previous restaurant with the same PAN, phone or email already used the free trial.'
        : `Full-access trial for ${String(trialDays)} days.`,
      idempotencyKey: `trial:${restaurantId}`,
    },
  });
  await tx.restaurant.update({
    where: { id: restaurantId },
    data: { plan: 'TRIAL', subscriptionEndsAt: trialEndsAt },
  });
}

// ---------------------------------------------------------------------------
// Writes: one guarded path for every change
// ---------------------------------------------------------------------------

export interface Actor {
  readonly type: 'SYSTEM' | 'PLATFORM_ADMIN' | 'STAFF';
  readonly id?: string | null;
  readonly name?: string | null;
}

type SubscriptionPatch = Partial<{
  status: SubscriptionStatus;
  planCode: string | null;
  interval: BillingInterval | null;
  trialEndsAt: Date | null;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  graceEndsAt: Date | null;
  scheduledPlanCode: string | null;
  scheduledInterval: BillingInterval | null;
  scheduledChangeAt: Date | null;
  cancelAtPeriodEnd: boolean;
  lockedPricePaisa: number | null;
  grandfathered: boolean;
  suspendedFromStatus: SubscriptionStatus | null;
  trialDeniedReason: string | null;
}>;

/**
 * Applies a change with optimistic concurrency and records it. Two operators
 * (or an operator and the sweep) acting at once cannot both win: the second
 * sees the version moved and gets a 409 to retry from fresh data. A repeated
 * idempotency key returns without changing anything.
 */
export async function applyChange(
  prisma: Db,
  restaurantId: string,
  build: (current: SubscriptionRow, tx: Transaction) => Promise<SubscriptionPatch | null> | SubscriptionPatch | null,
  event: { type: string; actor: Actor; reason?: string | null; metadata?: Record<string, unknown>; idempotencyKey?: string | null },
): Promise<SubscriptionRow> {
  return inTransaction(prisma, async (tx) => {
    if (event.idempotencyKey) {
      const seen = await tx.subscriptionEvent.findUnique({ where: { idempotencyKey: event.idempotencyKey } });
      if (seen) {
        const row = await loadSubscriptionRow(tx, restaurantId);
        if (!row) throw new ApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'This restaurant has no subscription.');
        return row;
      }
    }
    const current = await loadSubscriptionRow(tx, restaurantId);
    if (!current) throw new ApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'This restaurant has no subscription.');
    const patch = await build(current, tx);
    if (patch === null) return current;
    if (patch.status !== undefined && patch.status !== current.status && !canTransition(current.status, patch.status)) {
      throw new ApiError(
        409,
        'INVALID_SUBSCRIPTION_TRANSITION',
        `A subscription cannot go from ${current.status.toLowerCase()} to ${patch.status.toLowerCase()}.`,
      );
    }
    const updated = await tx.subscription.updateMany({
      where: { id: current.id, version: current.version },
      data: { ...patch, version: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw new ApiError(409, 'SUBSCRIPTION_CHANGED', 'The subscription changed while you were editing it. Reload and try again.');
    }
    const next = (await loadSubscriptionRow(tx, restaurantId))!;
    const plans = await loadPlans(tx);
    await tx.subscriptionEvent.create({
      data: {
        restaurantId,
        type: event.type,
        fromStatus: current.status,
        toStatus: next.status,
        fromPlanCode: current.planCode,
        toPlanCode: next.planCode,
        planVersion: plans.find((plan) => plan.code === next.planCode)?.version ?? null,
        actorType: event.actor.type,
        actorId: event.actor.id ?? null,
        actorName: event.actor.name ?? null,
        reason: event.reason ?? null,
        metadata: event.metadata ? JSON.stringify(event.metadata) : null,
        idempotencyKey: event.idempotencyKey ?? null,
      },
    });
    await projectToRestaurant(tx, restaurantId, next);
    return next;
  });
}

/**
 * Keeps the older Restaurant columns (status label, plan, end date) in step
 * for screens and the operator CLI that still read them. The operator's
 * SUSPENDED / CANCELLED account switch is never overwritten from here except
 * by suspend and reactivate.
 */
async function projectToRestaurant(tx: Transaction, restaurantId: string, row: SubscriptionRow): Promise<void> {
  const restaurant = await tx.restaurant.findUnique({ where: { id: restaurantId }, select: { status: true } });
  if (!restaurant) return;
  const end =
    row.status === 'TRIALING'
      ? row.trialEndsAt
      : row.status === 'GRACE'
        ? row.graceEndsAt
        : row.status === 'EXPIRED'
          ? (row.trialEndsAt ?? row.currentPeriodEnd)
          : row.currentPeriodEnd;
  const label = row.status === 'TRIALING' || (row.status === 'EXPIRED' && row.planCode === null) ? 'TRIAL' : 'ACTIVE';
  await tx.restaurant.update({
    where: { id: restaurantId },
    data: {
      plan: row.planCode ?? 'TRIAL',
      subscriptionEndsAt: end,
      ...(row.status === 'SUSPENDED'
        ? { status: 'SUSPENDED', isActive: false }
        : restaurant.status === 'SUSPENDED' || restaurant.status === 'CANCELLED'
          ? {}
          : { status: label }),
    },
  });
}

// ---------------------------------------------------------------------------
// Restaurant-facing reads
// ---------------------------------------------------------------------------

async function usageLimits(prisma: Db, restaurantId: string, limits: Resolution['limits']): Promise<UsageLimitDto[]> {
  const staff = await prisma.staff.count({ where: { restaurantId, isActive: true } });
  const used: Record<LimitKey, number> = { 'staff.accounts': staff, locations: 1 };
  return LIMIT_KEYS.map((key) => ({
    key,
    label: LIMIT_LABELS[key],
    used: used[key],
    limit: limits[key] === undefined ? null : (limits[key] ?? null),
  }));
}

const NOTICE_COPY: Readonly<Record<number, (days: number) => TrialNoticeDto>> = {
  1: (days) => ({
    dayMark: 1,
    title: 'Welcome to your full-access trial',
    body: `Every Nayaro RMS feature is on for ${String(days)} days. Start with your menu and tables, then take a test order.`,
  }),
  7: () => ({
    dayMark: 7,
    title: 'Halfway through your trial',
    body: 'See which features your team has used so far, and try the kitchen display and inventory if you have not yet.',
  }),
  11: () => ({
    dayMark: 11,
    title: 'Your recommended plan is ready',
    body: 'We matched a plan to what your restaurant actually used. You can choose any plan.',
  }),
  13: () => ({ dayMark: 13, title: 'Your trial ends tomorrow', body: 'Choose a plan to keep working without interruption.' }),
  14: () => ({
    dayMark: 14,
    title: 'Your trial ends today',
    body: 'After today your data stays safe and readable. Choose a plan to keep taking orders.',
  }),
};

export async function trialNotice(
  prisma: Db,
  restaurantId: string,
  row: SubscriptionRow | null,
  resolution: Resolution,
  now: Date,
): Promise<TrialNoticeDto | null> {
  if (!row || !resolution.isTrial || row.trialStartedAt === null || row.trialEndsAt === null) return null;
  const settings = await loadSettings(prisma, now);
  const total = Math.max(1, Math.round((row.trialEndsAt.getTime() - row.trialStartedAt.getTime()) / DAY_MS));
  const day = Math.min(total, Math.floor((now.getTime() - row.trialStartedAt.getTime()) / DAY_MS) + 1);
  const reached = settings.noticeDays.filter((mark) => mark <= day && NOTICE_COPY[mark] !== undefined);
  const mark = reached.at(-1);
  if (mark === undefined) return null;
  const read = await prisma.trialNotice.findUnique({
    where: { restaurantId_dayMark_channel: { restaurantId, dayMark: mark, channel: 'IN_APP' } },
  });
  if (read?.readAt) return null;
  return NOTICE_COPY[mark]!(total);
}

export async function dismissTrialNotice(prisma: NayaroPrismaClient, restaurantId: string, dayMark: number): Promise<void> {
  await prisma.trialNotice.upsert({
    where: { restaurantId_dayMark_channel: { restaurantId, dayMark, channel: 'IN_APP' } },
    update: { readAt: new Date() },
    create: { restaurantId, dayMark, channel: 'IN_APP', readAt: new Date() },
  });
}

export async function subscriptionSummary(
  prisma: Db,
  restaurantId: string,
  now = new Date(),
): Promise<SubscriptionSummary> {
  const { resolution, subscription: row, timezone } = await resolveRestaurant(prisma, restaurantId, now);
  const plans = await loadPlans(prisma, now);
  const plan = plans.find((candidate) => candidate.code === resolution.planCode) ?? null;
  const trialDaysLeft =
    resolution.isTrial && row?.trialEndsAt ? Math.max(0, Math.ceil((row.trialEndsAt.getTime() - now.getTime()) / DAY_MS)) : null;
  return {
    status: resolution.status,
    access: resolution.access,
    planCode: resolution.planCode,
    planName: plan?.name ?? null,
    interval: row?.scheduledChangeAt && row.scheduledChangeAt <= now && resolution.planCode === row.scheduledPlanCode ? row.scheduledInterval : (row?.interval ?? null),
    isTrial: resolution.isTrial,
    trialEndsAt: row?.trialEndsAt?.toISOString() ?? null,
    trialDaysLeft,
    currentPeriodEnd: row?.currentPeriodEnd?.toISOString() ?? null,
    graceEndsAt:
      resolution.status === 'GRACE' || resolution.status === 'PAST_DUE' || resolution.status === 'PAYMENT_PENDING'
        ? (resolution.accessEndsAt?.toISOString() ?? null)
        : null,
    scheduledPlanCode: (row?.scheduledPlanCode as PlanCode | null) ?? null,
    scheduledInterval: row?.scheduledInterval ?? null,
    scheduledChangeAt: row?.scheduledChangeAt?.toISOString() ?? null,
    cancelAtPeriodEnd: row?.cancelAtPeriodEnd ?? false,
    grandfathered: row?.grandfathered ?? false,
    timezone,
    features: FEATURES.map((feature) => feature.key).filter((key) => resolution.features.has(key)),
    blockedFeatures: [...resolution.blocked.entries()].map(([key, reason]) => ({ key, reason })),
    limits: await usageLimits(prisma, restaurantId, resolution.limits),
    notice: await trialNotice(prisma, restaurantId, row, resolution, now),
  };
}

function paymentDto(row: {
  id: string;
  planCode: string;
  interval: BillingInterval;
  amountPaisa: number;
  method: string;
  reference: string | null;
  status: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  createdAt: Date;
  verifiedAt: Date | null;
  rejectedReason: string | null;
}): SubscriptionPaymentDto {
  return {
    id: row.id,
    planCode: row.planCode as PlanCode,
    interval: row.interval,
    amountPaisa: row.amountPaisa,
    method: row.method,
    reference: row.reference,
    status: row.status as SubscriptionPaymentDto['status'],
    periodStart: row.periodStart?.toISOString() ?? null,
    periodEnd: row.periodEnd?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    rejectedReason: row.rejectedReason,
  };
}

export async function subscriptionEvents(prisma: Db, restaurantId: string, take = 50): Promise<SubscriptionEventDto[]> {
  const rows = await prisma.subscriptionEvent.findMany({ where: { restaurantId }, orderBy: { createdAt: 'desc' }, take });
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    fromPlanCode: row.fromPlanCode,
    toPlanCode: row.toPlanCode,
    actorType: row.actorType,
    actorName: row.actorName,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function subscriptionDetail(prisma: NayaroPrismaClient, restaurantId: string, now = new Date()): Promise<SubscriptionDetail> {
  const [summary, catalogue, payments, history, settings] = await Promise.all([
    subscriptionSummary(prisma, restaurantId, now),
    loadCatalogue(prisma, now),
    prisma.subscriptionPayment.findMany({ where: { restaurantId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    subscriptionEvents(prisma, restaurantId),
    loadSettings(prisma, now),
  ]);
  return {
    summary,
    catalogue,
    recommendation: await recommendPlan(prisma, restaurantId, now),
    payments: payments.map(paymentDto),
    history,
    bankTransfer: settings.bankTransfer,
  };
}

// ---------------------------------------------------------------------------
// Usage and recommendation
// ---------------------------------------------------------------------------

const recentlyRecorded = new Set<string>();

/** Counts one use of each feature today (restaurant time). Never throws. */
export async function recordFeatureUsage(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  features: readonly FeatureKey[],
  timezone: string,
  options: { readonly onceADay?: boolean } = {},
): Promise<void> {
  if (features.length === 0) return;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  for (const featureKey of new Set(features)) {
    const memo = `${restaurantId}:${featureKey}:${day}`;
    if (options.onceADay && recentlyRecorded.has(memo)) continue;
    recentlyRecorded.add(memo);
    if (recentlyRecorded.size > 50_000) recentlyRecorded.clear();
    await prisma.featureUsage.upsert({
      where: { restaurantId_featureKey_day: { restaurantId, featureKey, day } },
      update: { count: { increment: 1 } },
      create: { restaurantId, featureKey, day },
    });
  }
}

/**
 * The cheapest plan that covers what the restaurant actually used: a feature
 * counts once it was used on two different days, or five times in one, so
 * one curious click on Payroll does not push anyone to Pro.
 */
export async function recommendPlan(prisma: Db, restaurantId: string, now = new Date()): Promise<PlanRecommendation | null> {
  const since = new Date(now.getTime() - 30 * DAY_MS).toISOString().slice(0, 10);
  const rows = await prisma.featureUsage.findMany({ where: { restaurantId, day: { gte: since } } });
  const plans = (await loadPlans(prisma, now)).filter((plan) => plan.isActive).sort((a, b) => a.rank - b.rank);
  if (plans.length === 0) return null;
  const byFeature = new Map<FeatureKey, { days: number; count: number }>();
  for (const row of rows) {
    if (!isFeatureKey(row.featureKey)) continue;
    const entry = byFeature.get(row.featureKey) ?? { days: 0, count: 0 };
    entry.days += 1;
    entry.count += row.count;
    byFeature.set(row.featureKey, entry);
  }
  const meaningful = [...byFeature.entries()].filter(([, usage]) => usage.days >= 2 || usage.count >= 5).map(([key]) => key);
  const chosen = plans.find((plan) => {
    const features = cumulativeFeatures(plans, plan.code);
    return meaningful.every((key) => features.has(key) || featureDefinition(key).regulated);
  }) ?? plans.at(-1)!;
  const base = plans[0]!;
  const baseFeatures = cumulativeFeatures(plans, base.code);
  const drivers = meaningful.filter((key) => !baseFeatures.has(key) && !featureDefinition(key).regulated);
  const reasons =
    drivers.length === 0
      ? [`Your team used the everyday features: orders, tables, billing and payments. ${base.name} covers all of them.`]
      : [
          `Your team regularly used ${drivers.map((key) => featureDefinition(key).label.toLowerCase()).join(', ')}.`,
          `${chosen.name} is the lowest plan that includes ${drivers.length === 1 ? 'it' : 'all of them'}.`,
        ];
  return {
    planCode: chosen.code,
    reasons,
    usedFeatures: [...byFeature.entries()]
      .sort((a, b) => b[1].days - a[1].days)
      .map(([key, usage]) => ({ key, days: usage.days })),
  };
}

// ---------------------------------------------------------------------------
// Restaurant actions: choose a plan, report a payment
// ---------------------------------------------------------------------------

const planCodeSchema = z.enum(['STARTER', 'STANDARD', 'PRO']);
const intervalSchema = z.enum(['MONTH', 'YEAR']);
export const choosePlanSchema = z.object({ planCode: planCodeSchema, interval: intervalSchema });

async function planOrThrow(prisma: Db, code: PlanCode): Promise<PlanRecord> {
  const plan = (await loadPlans(prisma)).find((candidate) => candidate.code === code && candidate.isActive);
  if (!plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'That plan is not available.');
  return plan;
}

export async function previewPlanChange(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawInput: unknown,
  now = new Date(),
): Promise<PlanChangePreview> {
  const input = choosePlanSchema.parse(rawInput);
  const plan = await planOrThrow(prisma, input.planCode);
  const plans = await loadPlans(prisma, now);
  const { resolution, subscription } = await resolveRestaurant(prisma, restaurantId, now);
  const price = subscription?.lockedPricePaisa ?? currentPrice(plan, input.interval, now)?.amountPaisa;
  if (price === undefined) throw new ApiError(409, 'PLAN_NOT_PRICED', 'That plan has no price for this billing period yet.');
  const next = cumulativeFeatures(plans, plan.code);
  const nowFeatures = new Set<FeatureKey>([...resolution.features, ...[...resolution.blocked.keys()]]);
  const visible = (key: FeatureKey): boolean => featureDefinition(key).availability === 'AVAILABLE';
  const limits = await usageLimits(prisma, restaurantId, plan.limits);
  return {
    fromPlanCode: resolution.planCode,
    toPlanCode: plan.code,
    interval: input.interval,
    amountPaisa: price,
    effectiveAt: effectiveDateFor(subscription, resolution, plans, plan, now).toISOString(),
    lostFeatures: [...nowFeatures].filter((key) => !next.has(key) && visible(key)),
    gainedFeatures: [...next].filter((key) => !nowFeatures.has(key) && visible(key)),
    overLimits: limits.filter((limit) => limit.limit !== null && limit.used > limit.limit),
  };
}

/**
 * When a newly chosen plan starts. A trial is never cut short: a plan bought
 * on day 3 starts when the trial ends. An upgrade starts as soon as it is
 * paid; a downgrade waits for the end of the period already paid for.
 */
function effectiveDateFor(
  row: SubscriptionRow | null,
  resolution: Resolution,
  plans: readonly PlanRecord[],
  target: PlanRecord,
  now: Date,
): Date {
  if (!row) return now;
  if (resolution.isTrial && row.trialEndsAt && row.trialEndsAt > now) return row.trialEndsAt;
  if (row.planCode === target.code && row.currentPeriodEnd && row.currentPeriodEnd > now) return row.currentPeriodEnd;
  const currentRank = plans.find((plan) => plan.code === resolution.planCode)?.rank ?? 0;
  const paidThrough = row.currentPeriodEnd && row.currentPeriodEnd > now ? row.currentPeriodEnd : null;
  if (target.rank < currentRank && paidThrough && resolution.access === 'FULL') return paidThrough;
  return now;
}

export async function choosePlan(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  actor: Actor,
  rawInput: unknown,
  idempotencyKey: string | null,
  now = new Date(),
): Promise<PlanChangePreview> {
  const row = await loadSubscriptionRow(prisma, restaurantId);
  if (row?.scheduledChangeAt && row.scheduledChangeAt > now && row.scheduledPlanCode !== null) {
    const prepaid = await prisma.subscriptionPayment.findFirst({ where: { restaurantId, status: 'VERIFIED', planCode: row.scheduledPlanCode, periodStart: row.scheduledChangeAt } });
    if (prepaid) throw new ApiError(409, 'PAID_CHANGE_SCHEDULED', 'A paid plan change is already scheduled. Contact Nayaro to change it without losing paid time.');
  }
  const preview = await previewPlanChange(prisma, restaurantId, rawInput, now);
  await applyChange(
    prisma,
    restaurantId,
    (current) => {
      if (row && current.version !== row.version) throw new ApiError(409, 'SUBSCRIPTION_CHANGED', 'The subscription changed. Review it again before choosing a plan.');
      return { scheduledPlanCode: preview.toPlanCode, scheduledInterval: preview.interval, scheduledChangeAt: new Date(preview.effectiveAt) };
    },
    {
      type: 'PLAN_SELECTED',
      actor,
      reason: `Chose ${preview.toPlanCode} (${preview.interval === 'YEAR' ? 'yearly' : 'monthly'}), starting ${preview.effectiveAt.slice(0, 10)}.`,
      metadata: { lost: preview.lostFeatures.join(','), gained: preview.gainedFeatures.join(',') },
      idempotencyKey: idempotencyKey ? `choose:${restaurantId}:${idempotencyKey}` : null,
    },
  );
  return preview;
}

export const reportPaymentSchema = z.object({
  planCode: planCodeSchema,
  interval: intervalSchema,
  amountPaisa: z.int().min(1).max(100_000_000),
  method: z.enum(['BANK_TRANSFER', 'WALLET_MANUAL', 'CASH', 'CHEQUE']),
  reference: z.string().trim().min(3).max(80),
  note: z.string().trim().max(300).optional(),
});

/**
 * The owner tells Nayaro they paid (bank transfer reference, wallet receipt).
 * It stays PENDING until an operator checks it arrived: nothing here marks a
 * payment received, and no gateway "success" is ever invented.
 */
export async function reportSubscriptionPayment(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  staffId: string,
  rawInput: unknown,
  idempotencyKey: string,
  now = new Date(),
): Promise<SubscriptionPaymentDto> {
  return inTransaction(prisma, async (tx) => {
  const input = reportPaymentSchema.parse(rawInput);
  const key = `report:${restaurantId}:${idempotencyKey}`;
  const existing = await tx.subscriptionPayment.findUnique({ where: { idempotencyKey: key } });
  if (existing) {
    if (existing.planCode !== input.planCode || existing.interval !== input.interval || existing.amountPaisa !== input.amountPaisa || existing.reference !== input.reference || existing.method !== input.method) {
      throw new ApiError(409, 'REQUEST_KEY_REUSED', 'This request identifier belongs to a different payment.');
    }
    return paymentDto(existing);
  }
  const plan = await planOrThrow(prisma, input.planCode);
  const sub = await loadSubscriptionRow(tx, restaurantId);
  const expected = sub?.lockedPricePaisa ?? currentPrice(plan, input.interval, now)?.amountPaisa;
  if (expected === undefined) throw new ApiError(409, 'PLAN_NOT_PRICED', 'That plan has no price for this billing period yet.');
  if (input.amountPaisa !== expected) {
    throw new ApiError(
      422,
      'AMOUNT_MISMATCH',
      `The ${plan.name} ${input.interval === 'YEAR' ? 'yearly' : 'monthly'} price is NPR ${String(expected / 100)}. Enter the amount you paid for that plan.`,
    );
  }
  const duplicateReference = await tx.subscriptionPayment.findFirst({
    where: { restaurantId, reference: input.reference, status: { not: 'REJECTED' } },
  });
  if (duplicateReference) {
    throw new ApiError(409, 'DUPLICATE_PAYMENT_REFERENCE', 'A payment with this reference is already recorded.');
  }
  const row = await tx.subscriptionPayment.create({
    data: {
      restaurantId,
      planCode: input.planCode,
      interval: input.interval,
      amountPaisa: input.amountPaisa,
      method: input.method,
      provider: 'MANUAL',
      reference: input.reference,
      note: input.note ?? null,
      status: 'PENDING',
      submittedByStaffId: staffId,
      idempotencyKey: key,
    },
  });
  await tx.subscriptionEvent.create({
    data: {
      restaurantId,
      type: 'PAYMENT_REPORTED',
      actorType: 'STAFF',
      actorId: staffId,
      reason: `${input.method.replace('_', ' ').toLowerCase()} ${input.reference}, NPR ${String(input.amountPaisa / 100)}`,
    },
  });
  return paymentDto(row);
  });
}

// ---------------------------------------------------------------------------
// Operator actions
// ---------------------------------------------------------------------------

export function addInterval(from: Date, interval: BillingInterval): Date {
  const next = new Date(from);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  if (interval === 'YEAR') next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/**
 * Turns a verified payment into paid time. The period starts when the time
 * already paid for (or the trial) ends, so paying early never loses days.
 */
async function activateFromPayment(
  prisma: Db,
  payment: { id: string; restaurantId: string; planCode: string; interval: BillingInterval; amountPaisa: number },
  actor: Actor,
  now: Date,
): Promise<void> {
  let periodStart = now;
  let periodEnd = now;
  const plans = await loadPlans(prisma, now);
  await applyChange(
    prisma,
    payment.restaurantId,
    async (current, tx) => {
      // Renewals of a prepaid scheduled downgrade extend its coverage without
      // moving its original activation date or replacing money already paid.
      if (current.scheduledChangeAt && current.scheduledChangeAt > now && current.scheduledPlanCode !== null) {
        const queuedPlan = current.scheduledPlanCode;
        const prepaid = await tx.subscriptionPayment.findFirst({ where: { restaurantId: payment.restaurantId, status: 'VERIFIED', planCode: queuedPlan, periodStart: current.scheduledChangeAt } });
        if (prepaid && current.currentPeriodEnd && current.currentPeriodEnd > current.scheduledChangeAt) {
          if (payment.planCode !== queuedPlan) throw new ApiError(409, 'PAID_CHANGE_SCHEDULED', 'A paid plan change is already scheduled. Reconcile it before applying a different payment.');
          periodStart = current.currentPeriodEnd;
          periodEnd = addInterval(periodStart, payment.interval);
          return { currentPeriodEnd: periodEnd };
        }
      }
      const trialRunning = current.status === 'TRIALING' && current.trialEndsAt !== null && current.trialEndsAt > now;
      const paidThrough = current.currentPeriodEnd !== null && current.currentPeriodEnd > now ? current.currentPeriodEnd : null;
      const rank = (code: string | null): number => plans.find((plan) => plan.code === code)?.rank ?? 0;
      const downgrade = !trialRunning && paidThrough !== null && rank(payment.planCode) < rank(current.planCode);
      const samePlan = current.planCode === payment.planCode;
      periodStart = trialRunning ? (samePlan && paidThrough ? paidThrough : current.trialEndsAt!) : (downgrade || samePlan) && paidThrough ? paidThrough : now;
      // An immediate upgrade keeps all days already purchased. There is no
      // hidden prorated fee: a full new interval is added to existing coverage.
      periodEnd = addInterval(paidThrough ?? periodStart, payment.interval);
      if (downgrade) {
        return {
          currentPeriodEnd: periodEnd,
          scheduledPlanCode: payment.planCode,
          scheduledInterval: payment.interval,
          scheduledChangeAt: periodStart,
          cancelAtPeriodEnd: false,
        };
      }
      return {
        status: trialRunning ? 'TRIALING' : 'ACTIVE',
        planCode: payment.planCode,
        interval: payment.interval,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        graceEndsAt: null,
        cancelAtPeriodEnd: false,
        grandfathered: false,
        scheduledPlanCode: null,
        scheduledInterval: null,
        scheduledChangeAt: null,
        suspendedFromStatus: null,
      };
    },
    {
      type: 'PAYMENT_VERIFIED',
      actor,
      reason: `NPR ${String(payment.amountPaisa / 100)} for ${payment.planCode} (${payment.interval === 'YEAR' ? 'yearly' : 'monthly'}).`,
      idempotencyKey: `verify:${payment.id}`,
    },
  );
  await prisma.subscriptionPayment.update({ where: { id: payment.id }, data: { periodStart, periodEnd } });
}

export async function verifySubscriptionPayment(
  prisma: Db,
  paymentId: string,
  admin: { id: string; name: string },
  now = new Date(),
): Promise<void> {
  // Verification, entitlement activation, paid dates and event are one commit.
  // A failed activation rolls back verification so a safe retry can finish it.
  await inTransaction(prisma, async (tx) => {
  const flipped = await tx.subscriptionPayment.updateMany({
    where: { id: paymentId, status: 'PENDING' },
    data: { status: 'VERIFIED', verifiedAt: now, verifiedByAdminId: admin.id },
  });
  const payment = await tx.subscriptionPayment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'No such payment.');
  if (flipped.count === 0) {
    if (payment.status === 'VERIFIED') return; // already done: a retry changes nothing
    throw new ApiError(409, 'PAYMENT_NOT_PENDING', 'Only a pending payment can be verified.');
  }
  await activateFromPayment(tx, payment, { type: 'PLATFORM_ADMIN', id: admin.id, name: admin.name }, now);
  });
}

export async function rejectSubscriptionPayment(
  prisma: NayaroPrismaClient,
  paymentId: string,
  admin: { id: string; name: string },
  reason: string,
): Promise<void> {
  const flipped = await prisma.subscriptionPayment.updateMany({
    where: { id: paymentId, status: 'PENDING' },
    data: { status: 'REJECTED', rejectedReason: reason, verifiedByAdminId: admin.id },
  });
  const payment = await prisma.subscriptionPayment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'No such payment.');
  if (flipped.count === 0 && payment.status !== 'REJECTED') {
    throw new ApiError(409, 'PAYMENT_NOT_PENDING', 'Only a pending payment can be rejected.');
  }
  if (flipped.count === 1) {
    await prisma.subscriptionEvent.create({
      data: {
        restaurantId: payment.restaurantId,
        type: 'PAYMENT_REJECTED',
        actorType: 'PLATFORM_ADMIN',
        actorId: admin.id,
        actorName: admin.name,
        reason,
      },
    });
  }
}

export const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('record_payment'),
    planCode: planCodeSchema,
    interval: intervalSchema,
    amountPaisa: z.int().min(1).max(100_000_000),
    method: z.enum(['BANK_TRANSFER', 'WALLET_MANUAL', 'CASH', 'CHEQUE']),
    reference: z.string().trim().min(3).max(80),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({ action: z.literal('assign_plan'), planCode: planCodeSchema, interval: intervalSchema, periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('extend_trial'), days: z.int().min(1).max(90), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('reinstate_trial'), days: z.int().min(1).max(90), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('extend_period'), days: z.int().min(1).max(366), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('grant_grace'), days: z.int().min(1).max(60), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('cancel'), atPeriodEnd: z.boolean(), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('reactivate'), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('suspend'), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('unsuspend'), reason: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('lock_price'), amountPaisa: z.int().min(0).max(100_000_000).nullable(), reason: z.string().trim().min(3).max(300) }),
  z.object({
    action: z.literal('grant_feature'),
    featureKey: z.string().refine(isFeatureKey, 'Unknown feature'),
    granted: z.boolean(),
    days: z.int().min(1).max(366).nullable(),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal('set_limit'),
    limitKey: z.enum(LIMIT_KEYS),
    value: z.int().min(0).max(10_000).nullable(),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({ action: z.literal('revoke_override'), overrideId: z.string().min(1), reason: z.string().trim().min(3).max(300) }),
  z.object({
    action: z.literal('set_compliance'),
    kind: z.enum(['IRD_EINVOICE', 'CBMS']),
    status: z.enum(['NOT_REQUESTED', 'REQUESTED', 'UNDER_REVIEW', 'ACTIVE', 'REJECTED']),
    reason: z.string().trim().min(3).max(300),
  }),
]);

/** Every operator change to one restaurant's subscription. Returns a one-line summary for the audit log. */
export async function applyAdminAction(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  admin: { id: string; name: string },
  rawInput: unknown,
  idempotencyKey: string | null,
  now = new Date(),
): Promise<string> {
  if (idempotencyKey === null) return applyAdminActionTransaction(prisma, restaurantId, admin, rawInput, null, now);
  const requestHash = createHash('sha256').update(JSON.stringify(rawInput)).digest('hex');
  const receiptKey = `admin-request:${restaurantId}:${idempotencyKey}`;
  return prisma.$transaction(async (tx) => {
    // Serialize one restaurant's operator requests, including override writes.
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "restaurantId" = ${restaurantId} FOR UPDATE`;
    const receipt = await tx.subscriptionEvent.findUnique({ where: { idempotencyKey: receiptKey } });
    if (receipt) {
      const saved = JSON.parse(receipt.metadata!) as { requestHash: string; summary: string };
      if (saved.requestHash !== requestHash) throw new ApiError(409, 'REQUEST_KEY_REUSED', 'This request identifier belongs to a different operator action.');
      return saved.summary;
    }
    const summary = await applyAdminActionTransaction(tx, restaurantId, admin, rawInput, idempotencyKey, now);
    await tx.subscriptionEvent.create({ data: { restaurantId, type: 'ADMIN_REQUEST_COMPLETED', actorType: 'PLATFORM_ADMIN', actorId: admin.id, actorName: admin.name, reason: summary, metadata: JSON.stringify({ requestHash, summary }), idempotencyKey: receiptKey } });
    return summary;
  });
}

async function applyAdminActionTransaction(
  prisma: Db,
  restaurantId: string,
  admin: { id: string; name: string },
  rawInput: unknown,
  idempotencyKey: string | null,
  now: Date,
): Promise<string> {
  const input = adminActionSchema.parse(rawInput);
  const actor: Actor = { type: 'PLATFORM_ADMIN', id: admin.id, name: admin.name };
  const key = idempotencyKey ? `admin:${restaurantId}:${idempotencyKey}` : null;
  const event = (type: string, reason: string, metadata?: Record<string, unknown>) => ({
    type,
    actor,
    reason,
    idempotencyKey: key,
    ...(metadata ? { metadata } : {}),
  });

  switch (input.action) {
    case 'record_payment': {
      const paymentKey = key ?? `admin:${restaurantId}:${input.reference}`;
      const existing = await prisma.subscriptionPayment.findUnique({ where: { idempotencyKey: paymentKey } });
      if (existing) {
        if (existing.status === 'PENDING') await verifySubscriptionPayment(prisma, existing.id, admin, now);
        return `Payment ${input.reference} already recorded`;
      }
      const payment = await prisma.subscriptionPayment.create({
        data: {
          restaurantId,
          planCode: input.planCode,
          interval: input.interval,
          amountPaisa: input.amountPaisa,
          method: input.method,
          reference: input.reference,
          note: input.note ?? null,
          status: 'PENDING',
          recordedByAdminId: admin.id,
          idempotencyKey: paymentKey,
        },
      });
      await verifySubscriptionPayment(prisma, payment.id, admin, now);
      return `Recorded and verified NPR ${String(input.amountPaisa / 100)} (${input.method.toLowerCase()} ${input.reference}) for ${input.planCode}`;
    }
    case 'assign_plan': {
      await planOrThrow(prisma, input.planCode);
      const end = input.periodEnd === null ? null : new Date(`${input.periodEnd}T23:59:59.000Z`);
      await applyChange(
        prisma,
        restaurantId,
        () => ({
          status: 'ACTIVE',
          planCode: input.planCode,
          interval: input.interval,
          currentPeriodStart: now,
          currentPeriodEnd: end,
          grandfathered: false,
          graceEndsAt: null,
          cancelAtPeriodEnd: false,
          scheduledPlanCode: null,
          scheduledInterval: null,
          scheduledChangeAt: null,
        }),
        event('PLAN_ASSIGNED', input.reason),
      );
      return `Assigned ${input.planCode}${end ? ` until ${input.periodEnd!}` : ' with no end date'}: ${input.reason}`;
    }
    case 'extend_trial':
    case 'reinstate_trial': {
      let until = now;
      await applyChange(
        prisma,
        restaurantId,
        (current) => {
          if (input.action === 'extend_trial' && current.status !== 'TRIALING') {
            throw new ApiError(409, 'NOT_TRIALING', 'Only a running trial can be extended. Use reinstate instead.');
          }
          const from = Math.max(now.getTime(), current.trialEndsAt?.getTime() ?? now.getTime());
          until = new Date(from + input.days * DAY_MS);
          return { status: 'TRIALING', trialEndsAt: until, trialDeniedReason: null };
        },
        event(input.action === 'extend_trial' ? 'TRIAL_EXTENDED' : 'TRIAL_REINSTATED', input.reason, { days: input.days }),
      );
      return `${input.action === 'extend_trial' ? 'Extended trial' : 'Reinstated trial'} by ${String(input.days)} days, to ${until.toISOString().slice(0, 10)}: ${input.reason}`;
    }
    case 'extend_period': {
      let until = now;
      await applyChange(
        prisma,
        restaurantId,
        (current) => {
          if (current.planCode === null) throw new ApiError(409, 'NO_PLAN', 'This restaurant has no paid plan to extend.');
          const from = Math.max(now.getTime(), current.currentPeriodEnd?.getTime() ?? now.getTime());
          until = new Date(from + input.days * DAY_MS);
          return { status: 'ACTIVE', currentPeriodEnd: until, graceEndsAt: null };
        },
        event('PERIOD_EXTENDED', input.reason, { days: input.days }),
      );
      return `Extended the paid period by ${String(input.days)} days, to ${until.toISOString().slice(0, 10)}: ${input.reason}`;
    }
    case 'grant_grace': {
      const until = new Date(now.getTime() + input.days * DAY_MS);
      await applyChange(prisma, restaurantId, () => ({ status: 'GRACE', graceEndsAt: until }), event('GRACE_GRANTED', input.reason, { days: input.days }));
      return `Granted ${String(input.days)} days of grace: ${input.reason}`;
    }
    case 'cancel': {
      await applyChange(
        prisma,
        restaurantId,
        (current) =>
          input.atPeriodEnd && current.currentPeriodEnd && current.currentPeriodEnd > now
            ? { cancelAtPeriodEnd: true }
            : { status: 'CANCELLED', cancelAtPeriodEnd: false, currentPeriodEnd: current.currentPeriodEnd && current.currentPeriodEnd < now ? current.currentPeriodEnd : now },
        event('CANCELLED', input.reason, { atPeriodEnd: input.atPeriodEnd }),
      );
      return `Cancelled${input.atPeriodEnd ? ' at period end' : ' now'}: ${input.reason}. Data is kept and readable.`;
    }
    case 'reactivate': {
      await applyChange(
        prisma,
        restaurantId,
        (current) => {
          if (current.cancelAtPeriodEnd) return { cancelAtPeriodEnd: false };
          if (current.currentPeriodEnd && current.currentPeriodEnd > now) return { status: 'ACTIVE' };
          throw new ApiError(409, 'NEEDS_PAYMENT', 'The paid period has ended. Record a payment or grant grace instead.');
        },
        event('REACTIVATED', input.reason),
      );
      return `Reactivated: ${input.reason}`;
    }
    case 'suspend': {
      await applyChange(
        prisma,
        restaurantId,
        (current) => (current.status === 'SUSPENDED' ? null : { status: 'SUSPENDED', suspendedFromStatus: current.status }),
        event('SUSPENDED', input.reason),
      );
      await prisma.restaurant.update({ where: { id: restaurantId }, data: { statusReason: input.reason } });
      return `Suspended: ${input.reason}`;
    }
    case 'unsuspend': {
      await applyChange(
        prisma,
        restaurantId,
        (current) => {
          if (current.status !== 'SUSPENDED') return null;
          return { status: current.suspendedFromStatus ?? 'ACTIVE', suspendedFromStatus: null };
        },
        event('UNSUSPENDED', input.reason),
      );
      const sub = await loadSubscriptionRow(prisma, restaurantId);
      await prisma.restaurant.update({
        where: { id: restaurantId },
        data: { status: sub?.status === 'TRIALING' ? 'TRIAL' : 'ACTIVE', isActive: true, statusReason: null },
      });
      return `Suspension lifted: ${input.reason}`;
    }
    case 'lock_price': {
      await applyChange(prisma, restaurantId, () => ({ lockedPricePaisa: input.amountPaisa }), event('PRICE_LOCKED', input.reason, { amountPaisa: input.amountPaisa }));
      return input.amountPaisa === null ? `Price lock removed: ${input.reason}` : `Price locked at NPR ${String(input.amountPaisa / 100)}: ${input.reason}`;
    }
    case 'grant_feature': {
      const ends = input.days === null ? null : new Date(now.getTime() + input.days * DAY_MS);
      await prisma.entitlementOverride.create({
        data: { restaurantId, featureKey: input.featureKey, granted: input.granted, endsAt: ends, reason: input.reason, createdByAdminId: admin.id },
      });
      await logEvent(prisma, restaurantId, actor, input.granted ? 'FEATURE_GRANTED' : 'FEATURE_REMOVED', `${input.featureKey}${ends ? ` until ${ends.toISOString().slice(0, 10)}` : ''}: ${input.reason}`);
      return `${input.granted ? 'Granted' : 'Removed'} ${featureDefinition(input.featureKey as FeatureKey).label}${ends ? ` for ${String(input.days)} days` : ''}: ${input.reason}`;
    }
    case 'set_limit': {
      await prisma.entitlementOverride.create({
        data: { restaurantId, limitKey: input.limitKey, limitValue: input.value, reason: input.reason, createdByAdminId: admin.id },
      });
      await logEvent(prisma, restaurantId, actor, 'LIMIT_OVERRIDDEN', `${input.limitKey} = ${input.value === null ? 'unlimited' : String(input.value)}: ${input.reason}`);
      return `Set ${LIMIT_LABELS[input.limitKey]} to ${input.value === null ? 'unlimited' : String(input.value)}: ${input.reason}`;
    }
    case 'revoke_override': {
      const revoked = await prisma.entitlementOverride.updateMany({
        where: { id: input.overrideId, restaurantId, revokedAt: null },
        data: { revokedAt: now, revokedByAdminId: admin.id },
      });
      if (revoked.count === 0) throw new ApiError(404, 'OVERRIDE_NOT_FOUND', 'No active override with that id.');
      await logEvent(prisma, restaurantId, actor, 'OVERRIDE_REVOKED', input.reason);
      return `Revoked an override: ${input.reason}`;
    }
    case 'set_compliance': {
      const settings = await loadSettings(prisma, now);
      // Live CBMS posts to IRD's real ledger with the taxpayer's own login,
      // so it waits for IRD's approval of the software just as e-invoicing
      // does. (The CBMS test server needs no activation.)
      if (input.status === 'ACTIVE' && settings.irdSoftwareApproval !== 'APPROVED') {
        throw new ApiError(
          409,
          'REGULATORY_APPROVAL_MISSING',
          input.kind === 'CBMS'
            ? 'Nayaro RMS is not IRD-approved yet, so live CBMS cannot be activated. Restaurants can still use the CBMS test server.'
            : 'Nayaro RMS is not IRD-approved yet, so electronic invoicing cannot be activated for any restaurant.',
        );
      }
      await prisma.complianceActivation.upsert({
        where: { restaurantId_kind: { restaurantId, kind: input.kind } },
        update: { status: input.status, note: input.reason, updatedByAdminId: admin.id },
        create: { restaurantId, kind: input.kind, status: input.status, note: input.reason, updatedByAdminId: admin.id },
      });
      await logEvent(prisma, restaurantId, actor, 'COMPLIANCE_CHANGED', `${input.kind} ${input.status}: ${input.reason}`);
      return `${input.kind} set to ${input.status.toLowerCase()}: ${input.reason}`;
    }
  }
}

async function logEvent(prisma: Db, restaurantId: string, actor: Actor, type: string, reason: string): Promise<void> {
  await prisma.subscriptionEvent.create({
    data: { restaurantId, type, actorType: actor.type, actorId: actor.id ?? null, actorName: actor.name ?? null, reason },
  });
}

// ---------------------------------------------------------------------------
// Catalogue administration
// ---------------------------------------------------------------------------

export const catalogueActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('set_price'),
    planCode: planCodeSchema,
    interval: intervalSchema,
    amountPaisa: z.int().min(0).max(100_000_000),
    effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    isPromotional: z.boolean(),
    label: z.string().trim().max(60).nullable(),
  }),
  z.object({ action: z.literal('set_features'), planCode: planCodeSchema, features: z.array(z.string().refine(isFeatureKey)).max(60) }),
  z.object({ action: z.literal('set_limit'), planCode: planCodeSchema, limitKey: z.enum(LIMIT_KEYS), value: z.int().min(0).max(10_000).nullable() }),
  z.object({ action: z.literal('set_plan_text'), planCode: planCodeSchema, name: z.string().trim().min(2).max(40), tagline: z.string().trim().max(160), description: z.string().trim().max(600) }),
  z.object({ action: z.literal('set_setting'), key: z.enum(['trial.days', 'pastDue.graceDays', 'trial.noticeDays', 'compliance.irdSoftwareApproval', 'billing.bankTransfer']), value: z.unknown() }),
]);

export async function applyCatalogueAction(prisma: NayaroPrismaClient, admin: { id: string; name: string }, rawInput: unknown): Promise<string> {
  const input = catalogueActionSchema.parse(rawInput);
  try {
    switch (input.action) {
      case 'set_price': {
        const now = new Date();
        const today = now.toISOString().slice(0, 10);
        if (input.effectiveFrom < today) throw new ApiError(422, 'PRICE_BACKDATE_NOT_ALLOWED', 'Prices cannot be backdated. Choose today or a future date; historical payments keep their recorded amounts.');
        // A change made today starts now, preserving the price used earlier
        // today and allowing the operator to change a catalogue seeded today.
        const from = input.effectiveFrom === today ? now : new Date(`${input.effectiveFrom}T00:00:00.000Z`);
        const to = input.effectiveTo === null ? null : new Date(`${input.effectiveTo}T00:00:00.000Z`);
        if (to !== null && to <= from) throw new ApiError(422, 'BAD_PRICE_WINDOW', 'The end date must be after the start date.');
        await prisma.$transaction(async (tx) => {
          if (!input.isPromotional && await tx.planPrice.findFirst({ where: { planCode: input.planCode, interval: input.interval, isPromotional: false, effectiveFrom: from } })) {
            throw new ApiError(409, 'PRICE_ALREADY_SCHEDULED', 'A list price already starts at that time. Choose a different effective date.');
          }
          if (!input.isPromotional) {
            // A new list price ends the old one where it starts: history stays intact.
            await tx.planPrice.updateMany({
              where: { planCode: input.planCode, interval: input.interval, isPromotional: false, effectiveTo: null, effectiveFrom: { lt: from } },
              data: { effectiveTo: from },
            });
          }
          await tx.planPrice.create({
            data: {
              planCode: input.planCode,
              interval: input.interval,
              amountPaisa: input.amountPaisa,
              effectiveFrom: from,
              effectiveTo: to,
              isPromotional: input.isPromotional,
              label: input.label,
              createdByAdminId: admin.id,
            },
          });
        });
        return `${input.planCode} ${input.interval.toLowerCase()} ${input.isPromotional ? 'promotion' : 'price'} NPR ${String(input.amountPaisa / 100)} from ${input.effectiveFrom}`;
      }
      case 'set_features': {
        const unique = [...new Set(input.features)];
        await prisma.$transaction([
          prisma.planFeature.deleteMany({ where: { planCode: input.planCode } }),
          prisma.planFeature.createMany({ data: unique.map((featureKey) => ({ planCode: input.planCode, featureKey })) }),
          prisma.subscriptionPlan.update({ where: { code: input.planCode }, data: { version: { increment: 1 } } }),
        ]);
        return `${input.planCode} now adds ${String(unique.length)} features`;
      }
      case 'set_limit': {
        await prisma.$transaction([
          prisma.planLimit.upsert({
            where: { planCode_limitKey: { planCode: input.planCode, limitKey: input.limitKey } },
            update: { value: input.value },
            create: { planCode: input.planCode, limitKey: input.limitKey, value: input.value },
          }),
          prisma.subscriptionPlan.update({ where: { code: input.planCode }, data: { version: { increment: 1 } } }),
        ]);
        return `${input.planCode} ${input.limitKey} = ${input.value === null ? 'unlimited' : String(input.value)}`;
      }
      case 'set_plan_text': {
        await prisma.subscriptionPlan.update({
          where: { code: input.planCode },
          data: { name: input.name, tagline: input.tagline, description: input.description },
        });
        return `${input.planCode} renamed ${input.name}`;
      }
      case 'set_setting': {
        const valid =
          (input.key === 'trial.days' && Number.isInteger(input.value) && (input.value as number) >= 0 && (input.value as number) <= 90) ||
          (input.key === 'pastDue.graceDays' && Number.isInteger(input.value) && (input.value as number) >= 0 && (input.value as number) <= 60) ||
          (input.key === 'trial.noticeDays' && Array.isArray(input.value) && input.value.every((day) => Number.isInteger(day))) ||
          (input.key === 'compliance.irdSoftwareApproval' && ['NOT_APPROVED', 'PENDING', 'APPROVED'].includes(String(input.value))) ||
          (input.key === 'billing.bankTransfer' && typeof input.value === 'object');
        if (!valid) throw new ApiError(422, 'BAD_SETTING', 'That value is not valid for this setting.');
        await prisma.platformSetting.upsert({
          where: { key: input.key },
          update: { value: JSON.stringify(input.value), updatedByAdminId: admin.id },
          create: { key: input.key, value: JSON.stringify(input.value), updatedByAdminId: admin.id },
        });
        return `Setting ${input.key} changed`;
      }
    }
  } finally {
    invalidateSubscriptionCaches();
  }
}

// ---------------------------------------------------------------------------
// Housekeeping: persist what time has already changed
// ---------------------------------------------------------------------------

/**
 * Writes derived lifecycle changes (trial ended, period lapsed, scheduled
 * plan reached) to the stored rows with a SYSTEM event, once each. Access is
 * already correct without it, because every request derives the status from
 * the clock; this keeps history, reports and the console accurate.
 */
export async function sweepSubscriptions(prisma: NayaroPrismaClient, now = new Date()): Promise<number> {
  const rows = await prisma.subscription.findMany({
    where: { status: { in: ['TRIALING', 'ACTIVE', 'PAYMENT_PENDING', 'PAST_DUE', 'GRACE', 'CANCELLED'] } },
    select: { restaurantId: true },
  });
  let changed = 0;
  for (const { restaurantId } of rows) {
    const { resolution, subscription } = await resolveRestaurant(prisma, restaurantId, now);
    if (!subscription) continue;
    // The resolver only applies a scheduled plan once it is a due downgrade.
    const scheduledDue = subscription.planCode !== null && resolution.planCode !== subscription.planCode;
    if (resolution.status === subscription.status && !scheduledDue) continue;
    const anchor = (resolution.accessEndsAt ?? subscription.trialEndsAt ?? subscription.currentPeriodEnd ?? now).toISOString();
    try {
      await applyChange(
        prisma,
        restaurantId,
        (current) => ({
          ...(resolution.status !== current.status && canTransition(current.status, resolution.status) ? { status: resolution.status } : {}),
          ...(scheduledDue
            ? { planCode: current.scheduledPlanCode, interval: current.scheduledInterval, scheduledPlanCode: null, scheduledInterval: null, scheduledChangeAt: null }
            : {}),
        }),
        {
          type: scheduledDue ? 'PLAN_CHANGED' : `AUTO_${resolution.status}`,
          actor: { type: 'SYSTEM', name: 'Nayaro RMS' },
          reason: scheduledDue ? 'Scheduled plan change took effect.' : `Lifecycle: ${subscription.status} to ${resolution.status}.`,
          idempotencyKey: `auto:${restaurantId}:${scheduledDue ? 'plan' : resolution.status}:${anchor}`,
        },
      );
      changed += 1;
    } catch {
      // A concurrent operator change wins; the next sweep looks again.
    }
  }
  return changed;
}
