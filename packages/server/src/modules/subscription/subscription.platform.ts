import type { NayaroPrismaClient } from '@nayaro/database';
import {
  FEATURES,
  isFeatureKey,
  type FeatureKey,
  type LimitKey,
  type PlanCode,
  type PlatformCatalogue,
  type PlatformPaymentRow,
  type PlatformSubscriptionMetrics,
  type PlatformSubscriptionRow,
  type PlatformTenantSubscription,
  type SubscriptionStatus,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import { cumulativeFeatures } from './entitlements';
import {
  currentPrice,
  loadCatalogue,
  loadPlans,
  loadSettings,
  recommendPlan,
  resolveRestaurant,
  subscriptionEvents,
  subscriptionSummary,
} from './subscription.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const STATUSES: readonly SubscriptionStatus[] = [
  'TRIALING',
  'ACTIVE',
  'PAYMENT_PENDING',
  'PAST_DUE',
  'GRACE',
  'SUSPENDED',
  'CANCELLED',
  'EXPIRED',
];

export async function platformSubscriptionRows(
  prisma: NayaroPrismaClient,
  filter: { status?: string; q?: string } = {},
  now = new Date(),
): Promise<PlatformSubscriptionRow[]> {
  const q = filter.q?.trim().toLowerCase() ?? '';
  const restaurants = await prisma.restaurant.findMany({
    where: q
      ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q, mode: 'insensitive' } }] }
      : {},
    select: { id: true, slug: true, name: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  const pending = await prisma.subscriptionPayment.groupBy({
    by: ['restaurantId'],
    where: { status: 'PENDING' },
    _count: { _all: true },
  });
  const rows: PlatformSubscriptionRow[] = [];
  for (const restaurant of restaurants) {
    const { resolution, subscription } = await resolveRestaurant(prisma, restaurant.id, now);
    if (filter.status && filter.status !== resolution.status) continue;
    const recommendation = resolution.isTrial ? await recommendPlan(prisma, restaurant.id, now) : null;
    rows.push({
      restaurantId: restaurant.id,
      workspace: restaurant.slug,
      name: restaurant.name,
      status: resolution.status,
      access: resolution.access,
      planCode: resolution.planCode,
      interval: subscription?.interval ?? null,
      grandfathered: subscription?.grandfathered ?? false,
      trialEndsAt: subscription?.trialEndsAt?.toISOString() ?? null,
      currentPeriodEnd: subscription?.currentPeriodEnd?.toISOString() ?? null,
      accessEndsAt: resolution.accessEndsAt?.toISOString() ?? null,
      scheduledPlanCode: (subscription?.scheduledPlanCode as PlanCode | null) ?? null,
      recommendedPlanCode: recommendation?.planCode ?? null,
      pendingPayments: pending.find((entry) => entry.restaurantId === restaurant.id)?._count._all ?? 0,
      createdAt: restaurant.createdAt.toISOString(),
    });
  }
  return rows;
}

export async function platformSubscriptionMetrics(
  prisma: NayaroPrismaClient,
  now = new Date(),
): Promise<PlatformSubscriptionMetrics> {
  const rows = await platformSubscriptionRows(prisma, {}, now);
  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0])) as Record<SubscriptionStatus, number>;
  const byPlan: Record<string, number> = {};
  for (const row of rows) {
    counts[row.status] += 1;
    const plan = row.status === 'TRIALING' ? 'TRIAL' : (row.planCode ?? 'NONE');
    byPlan[plan] = (byPlan[plan] ?? 0) + 1;
  }

  const events = await prisma.subscriptionEvent.findMany({
    where: { type: { in: ['TRIAL_STARTED', 'TRIAL_EXTENDED', 'TRIAL_REINSTATED', 'PAYMENT_VERIFIED', 'AUTO_EXPIRED', 'PLAN_SELECTED'] } },
    select: { restaurantId: true, type: true, fromStatus: true, toPlanCode: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const trialStart = new Map<string, Date>();
  const converted = new Map<string, { at: Date; plan: PlanCode }>();
  const expiredTrials = new Set<string>();
  let extended = 0;
  for (const event of events) {
    if (event.type === 'TRIAL_STARTED') trialStart.set(event.restaurantId, event.createdAt);
    if (event.type === 'TRIAL_EXTENDED' || event.type === 'TRIAL_REINSTATED') extended += 1;
    if (event.type === 'AUTO_EXPIRED' && event.fromStatus === 'TRIALING') expiredTrials.add(event.restaurantId);
    if (event.type === 'PAYMENT_VERIFIED' && trialStart.has(event.restaurantId) && !converted.has(event.restaurantId) && event.toPlanCode) {
      converted.set(event.restaurantId, { at: event.createdAt, plan: event.toPlanCode as PlanCode });
    }
  }
  const finished = converted.size + [...expiredTrials].filter((id) => !converted.has(id)).length;
  const daysToConvert = [...converted.entries()].map(([id, value]) => (value.at.getTime() - trialStart.get(id)!.getTime()) / DAY_MS);

  const trialing = rows.filter((row) => row.status === 'TRIALING');
  const since = new Date(now.getTime() - 30 * DAY_MS).toISOString().slice(0, 10);
  const usage = trialing.length
    ? await prisma.featureUsage.groupBy({
        by: ['featureKey', 'restaurantId'],
        where: { restaurantId: { in: trialing.map((row) => row.restaurantId) }, day: { gte: since } },
      })
    : [];
  const adoption = new Map<FeatureKey, number>();
  for (const entry of usage) {
    if (isFeatureKey(entry.featureKey)) adoption.set(entry.featureKey, (adoption.get(entry.featureKey) ?? 0) + 1);
  }

  const versus = new Map<string, { recommended: PlanCode | null; chosen: PlanCode; restaurants: number }>();
  for (const [id, value] of converted) {
    const recommendation = await recommendPlan(prisma, id, value.at);
    const key = `${recommendation?.planCode ?? 'NONE'}>${value.plan}`;
    const entry = versus.get(key) ?? { recommended: recommendation?.planCode ?? null, chosen: value.plan, restaurants: 0 };
    entry.restaurants += 1;
    versus.set(key, entry);
  }

  const verified = await prisma.subscriptionPayment.findMany({
    where: { status: 'VERIFIED' },
    select: { amountPaisa: true, verifiedAt: true, createdAt: true },
  });
  const months = new Map<string, { amountPaisa: number; payments: number }>();
  for (const payment of verified) {
    const month = (payment.verifiedAt ?? payment.createdAt).toISOString().slice(0, 7);
    const entry = months.get(month) ?? { amountPaisa: 0, payments: 0 };
    entry.amountPaisa += payment.amountPaisa;
    entry.payments += 1;
    months.set(month, entry);
  }

  const plans = await loadPlans(prisma, now);
  let mrr = 0;
  for (const row of rows) {
    if (row.status !== 'ACTIVE' || row.grandfathered || row.planCode === null) continue;
    const plan = plans.find((candidate) => candidate.code === row.planCode);
    if (!plan) continue;
    const interval = row.interval ?? 'MONTH';
    const price = currentPrice(plan, interval, now);
    if (price) mrr += interval === 'YEAR' ? Math.round(price.amountPaisa / 12) : price.amountPaisa;
  }

  const in30 = now.getTime() + 30 * DAY_MS;
  return {
    generatedAt: now.toISOString(),
    counts,
    byPlan,
    trials: {
      active: trialing.length,
      newLast7Days: [...trialStart.values()].filter((at) => at.getTime() > now.getTime() - 7 * DAY_MS).length,
      endingIn3Days: trialing.filter((row) => row.trialEndsAt !== null && Date.parse(row.trialEndsAt) - now.getTime() < 3 * DAY_MS).length,
      expired: rows.filter((row) => row.status === 'EXPIRED' && row.planCode === null).length,
      extended,
      converted: converted.size,
      conversionRate: finished === 0 ? null : converted.size / finished,
      averageDaysToConvert: daysToConvert.length === 0 ? null : daysToConvert.reduce((a, b) => a + b, 0) / daysToConvert.length,
    },
    trialFeatureAdoption: FEATURES.map((feature) => ({ key: feature.key, restaurants: adoption.get(feature.key) ?? 0 })).filter(
      (entry) => entry.restaurants > 0,
    ),
    recommendedVsChosen: [...versus.values()],
    revenue: {
      byMonth: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([month, value]) => ({ month, ...value })),
      monthlyRecurringPaisa: mrr,
    },
    upcomingRenewals: rows
      .filter((row) => row.currentPeriodEnd !== null && Date.parse(row.currentPeriodEnd) > now.getTime() && Date.parse(row.currentPeriodEnd) < in30)
      .sort((a, b) => Date.parse(a.currentPeriodEnd!) - Date.parse(b.currentPeriodEnd!)),
    pendingPayments: rows.reduce((sum, row) => sum + row.pendingPayments, 0),
  };
}

export async function platformPayments(prisma: NayaroPrismaClient, status?: string): Promise<PlatformPaymentRow[]> {
  const rows = await prisma.subscriptionPayment.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: 'desc' },
    take: 300,
    include: { restaurant: { select: { name: true, slug: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    restaurantId: row.restaurantId,
    restaurantName: row.restaurant.name,
    workspace: row.restaurant.slug,
    planCode: row.planCode as PlanCode,
    interval: row.interval,
    amountPaisa: row.amountPaisa,
    method: row.method,
    reference: row.reference,
    status: row.status as PlatformPaymentRow['status'],
    periodStart: row.periodStart?.toISOString() ?? null,
    periodEnd: row.periodEnd?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    rejectedReason: row.rejectedReason,
    note: row.note,
  }));
}

export async function platformTenantSubscription(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  now = new Date(),
): Promise<PlatformTenantSubscription> {
  const exists = await prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } });
  if (!exists) throw new ApiError(404, 'TENANT_NOT_FOUND', 'No restaurant with that id.');
  const [summary, recommendation, payments, history, overrides, compliance, sub] = await Promise.all([
    subscriptionSummary(prisma, restaurantId, now),
    recommendPlan(prisma, restaurantId, now),
    platformPayments(prisma).then((rows) => rows.filter((row) => row.restaurantId === restaurantId)),
    subscriptionEvents(prisma, restaurantId, 100),
    prisma.entitlementOverride.findMany({ where: { restaurantId }, orderBy: { createdAt: 'desc' } }),
    prisma.complianceActivation.findMany({ where: { restaurantId } }),
    prisma.subscription.findUnique({ where: { restaurantId } }),
  ]);
  return {
    summary,
    recommendation,
    payments,
    history,
    overrides: overrides.map((row) => ({
      id: row.id,
      featureKey: row.featureKey !== null && isFeatureKey(row.featureKey) ? row.featureKey : null,
      granted: row.granted,
      limitKey: (row.limitKey as LimitKey | null) ?? null,
      limitValue: row.limitValue,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? null,
      reason: row.reason,
      revokedAt: row.revokedAt?.toISOString() ?? null,
    })),
    compliance: compliance.map((row) => ({ kind: row.kind, status: row.status, note: row.note, updatedAt: row.updatedAt.toISOString() })),
    lockedPricePaisa: sub?.lockedPricePaisa ?? null,
    trialDeniedReason: sub?.trialDeniedReason ?? null,
  };
}

export async function platformCatalogue(prisma: NayaroPrismaClient, now = new Date()): Promise<PlatformCatalogue> {
  const [plans, settings, publicCatalogue] = await Promise.all([loadPlans(prisma, now), loadSettings(prisma, now), loadCatalogue(prisma, now)]);
  return {
    plans: plans.map((plan) => {
      const dto = publicCatalogue.plans.find((candidate) => candidate.code === plan.code);
      return {
        ...(dto ?? {
          code: plan.code,
          name: plan.name,
          rank: plan.rank,
          tagline: plan.tagline,
          description: plan.description,
          version: plan.version,
          features: [...cumulativeFeatures(plans, plan.code)],
          addedFeatures: [...plan.ownFeatures],
          limits: plan.limits,
          prices: [],
        }),
        isActive: plan.isActive,
        isPublic: plan.isPublic,
        ownFeatures: plan.ownFeatures,
        priceHistory: plan.prices.map((price) => ({
          interval: price.interval,
          amountPaisa: price.amountPaisa,
          currencyCode: price.currencyCode,
          isPromotional: price.isPromotional,
          label: price.label,
          effectiveFrom: price.effectiveFrom.toISOString(),
          effectiveTo: price.effectiveTo?.toISOString() ?? null,
        })),
      };
    }),
    features: FEATURES,
    settings,
  };
}
