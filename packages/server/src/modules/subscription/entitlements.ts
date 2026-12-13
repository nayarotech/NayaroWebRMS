import {
  FEATURES,
  type AccessMode,
  type FeatureBlock,
  type FeatureKey,
  type LimitKey,
  type PlanCode,
  type SubscriptionStatus,
} from '@nayaro/shared';

/**
 * The entitlement engine's pure core. No database, no clock of its own: every
 * input is passed in, so the same answer comes out in a request, in the
 * housekeeping sweep and in a test.
 *
 * Six things stay separate and ALL must allow an action:
 *   1. tenant isolation      the session's restaurant (authentication wall);
 *   2. staff permissions     role and duties (requireRole, per route);
 *   3. subscription          this file: which features the restaurant has;
 *   4. regulatory approval   IRD / CBMS activation, never granted by a plan;
 *   5. integration setup     e.g. online ordering switched on in Settings;
 *   6. usage limits          staff accounts, locations.
 */

export interface PlanDefinition {
  readonly code: PlanCode;
  readonly rank: number;
  readonly isActive: boolean;
  readonly version: number;
  /** Features this plan adds itself. */
  readonly ownFeatures: readonly FeatureKey[];
  readonly limits: Readonly<Partial<Record<LimitKey, number | null>>>;
}

export interface SubscriptionState {
  readonly status: SubscriptionStatus;
  readonly planCode: PlanCode | null;
  readonly trialStartedAt: Date | null;
  readonly trialEndsAt: Date | null;
  readonly currentPeriodEnd: Date | null;
  readonly graceEndsAt: Date | null;
  readonly scheduledPlanCode: PlanCode | null;
  readonly scheduledChangeAt: Date | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly grandfathered: boolean;
}

export interface OverrideState {
  readonly featureKey: string | null;
  readonly granted: boolean;
  readonly limitKey: string | null;
  readonly limitValue: number | null;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface ResolutionInput {
  readonly subscription: SubscriptionState | null;
  readonly plans: readonly PlanDefinition[];
  readonly overrides: readonly OverrideState[];
  /** Operator account switch (Restaurant.status / isActive). */
  readonly accountBlocked: boolean;
  /** A subscription payment is reported and waiting for verification. */
  readonly paymentPending: boolean;
  readonly graceDays: number;
  readonly irdApproved: boolean;
  /** Compliance kinds this restaurant has ACTIVE. */
  readonly complianceActive: ReadonlySet<string>;
  readonly now: Date;
}

export interface Resolution {
  readonly status: SubscriptionStatus;
  readonly access: AccessMode;
  /** The plan in force now (a scheduled change counts once its date passes). */
  readonly planCode: PlanCode | null;
  readonly isTrial: boolean;
  /** Features usable right now. */
  readonly features: ReadonlySet<FeatureKey>;
  /** Features the plan includes that are still off. */
  readonly blocked: ReadonlyMap<FeatureKey, FeatureBlock>;
  readonly limits: Readonly<Partial<Record<LimitKey, number | null>>>;
  /** When the current status will next change by itself, if known. */
  readonly accessEndsAt: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Statuses in which the restaurant operates normally. */
const FULL_ACCESS: ReadonlySet<SubscriptionStatus> = new Set([
  'TRIALING',
  'ACTIVE',
  'PAYMENT_PENDING',
  'PAST_DUE',
  'GRACE',
]);

/**
 * Every transition the lifecycle allows. Anything else is a bug or a stale
 * request and is refused, so a double-clicked "suspend" or a replayed
 * webhook can never jump a subscription somewhere it should not be.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<SubscriptionStatus, readonly SubscriptionStatus[]>> = {
  TRIALING: ['ACTIVE', 'PAYMENT_PENDING', 'EXPIRED', 'CANCELLED', 'SUSPENDED', 'TRIALING'],
  ACTIVE: ['PAYMENT_PENDING', 'PAST_DUE', 'GRACE', 'CANCELLED', 'SUSPENDED', 'EXPIRED', 'ACTIVE'],
  PAYMENT_PENDING: ['ACTIVE', 'PAST_DUE', 'GRACE', 'EXPIRED', 'CANCELLED', 'SUSPENDED', 'TRIALING'],
  PAST_DUE: ['ACTIVE', 'PAYMENT_PENDING', 'GRACE', 'EXPIRED', 'CANCELLED', 'SUSPENDED'],
  GRACE: ['ACTIVE', 'PAYMENT_PENDING', 'EXPIRED', 'CANCELLED', 'SUSPENDED', 'GRACE'],
  SUSPENDED: ['TRIALING', 'ACTIVE', 'PAYMENT_PENDING', 'PAST_DUE', 'GRACE', 'EXPIRED', 'CANCELLED'],
  CANCELLED: ['ACTIVE', 'TRIALING', 'GRACE', 'SUSPENDED'],
  EXPIRED: ['ACTIVE', 'TRIALING', 'GRACE', 'PAYMENT_PENDING', 'SUSPENDED', 'CANCELLED'],
};

export function canTransition(from: SubscriptionStatus, to: SubscriptionStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * The status a stored subscription is in at `now`. Stored rows only change
 * on writes; time moves on without them, so a trial that ended at 02:00 is
 * EXPIRED at 02:01 whether or not the housekeeping sweep has run yet.
 */
export function deriveStatus(
  sub: SubscriptionState,
  now: Date,
  graceDays: number,
  paymentPending: boolean,
): { status: SubscriptionStatus; accessEndsAt: Date | null } {
  const t = now.getTime();
  const graceAfter = (end: Date): Date => new Date(end.getTime() + graceDays * DAY_MS);

  switch (sub.status) {
    case 'SUSPENDED':
    case 'EXPIRED':
      return { status: sub.status, accessEndsAt: null };
    case 'CANCELLED':
      // Cancelled at period end keeps full access until then.
      if (sub.currentPeriodEnd !== null && sub.currentPeriodEnd.getTime() > t) {
        return { status: 'ACTIVE', accessEndsAt: sub.currentPeriodEnd };
      }
      return { status: 'CANCELLED', accessEndsAt: null };
    case 'GRACE':
      if (sub.graceEndsAt !== null && sub.graceEndsAt.getTime() > t) {
        return { status: 'GRACE', accessEndsAt: sub.graceEndsAt };
      }
      // A payment recorded during grace moves the period on; otherwise expire.
      if (sub.currentPeriodEnd !== null && sub.currentPeriodEnd.getTime() > t) {
        return { status: 'ACTIVE', accessEndsAt: sub.currentPeriodEnd };
      }
      return { status: 'EXPIRED', accessEndsAt: null };
    case 'TRIALING': {
      const trialEnd = sub.trialEndsAt;
      if (trialEnd === null || trialEnd.getTime() > t) return { status: 'TRIALING', accessEndsAt: trialEnd };
      // Trial over. Paid already (early purchase)? Then the paid period runs.
      if (sub.planCode !== null && sub.currentPeriodEnd !== null && sub.currentPeriodEnd.getTime() > t) {
        return { status: 'ACTIVE', accessEndsAt: sub.currentPeriodEnd };
      }
      // Paid but Nayaro has not verified it yet: keep working for the grace window.
      if (paymentPending && graceAfter(trialEnd).getTime() > t) {
        return { status: 'PAYMENT_PENDING', accessEndsAt: graceAfter(trialEnd) };
      }
      return { status: 'EXPIRED', accessEndsAt: null };
    }
    case 'ACTIVE':
    case 'PAYMENT_PENDING':
    case 'PAST_DUE': {
      const end = sub.currentPeriodEnd;
      // No end date: an open-ended (grandfathered or manually managed) account.
      if (end === null || end.getTime() > t) {
        if (sub.status === 'PAST_DUE') return { status: 'ACTIVE', accessEndsAt: end };
        return { status: sub.status === 'PAYMENT_PENDING' && !paymentPending ? 'ACTIVE' : sub.status, accessEndsAt: end };
      }
      if (sub.cancelAtPeriodEnd) return { status: 'CANCELLED', accessEndsAt: null };
      const graceEnd = graceAfter(end);
      if (graceEnd.getTime() > t) {
        return { status: paymentPending ? 'PAYMENT_PENDING' : 'PAST_DUE', accessEndsAt: graceEnd };
      }
      return { status: 'EXPIRED', accessEndsAt: null };
    }
  }
}

export function accessFor(status: SubscriptionStatus, accountBlocked: boolean): AccessMode {
  if (accountBlocked || status === 'SUSPENDED') return 'BLOCKED';
  return FULL_ACCESS.has(status) ? 'FULL' : 'READ_ONLY';
}

/** A plan's features including everything it inherits from lower ranks. */
export function cumulativeFeatures(plans: readonly PlanDefinition[], code: PlanCode): Set<FeatureKey> {
  const plan = plans.find((candidate) => candidate.code === code);
  const result = new Set<FeatureKey>();
  if (!plan) return result;
  for (const candidate of plans) {
    if (candidate.isActive && candidate.rank <= plan.rank) {
      for (const key of candidate.ownFeatures) result.add(key);
    }
  }
  // An inactive plan still serves the restaurants already on it.
  for (const key of plan.ownFeatures) result.add(key);
  return result;
}

/** The highest-ranked active plan: what a trial or grandfathered account gets. */
export function topPlan(plans: readonly PlanDefinition[]): PlanDefinition | null {
  return [...plans].filter((plan) => plan.isActive).sort((a, b) => b.rank - a.rank)[0] ?? null;
}

function overrideLive(override: OverrideState, now: Date): boolean {
  if (override.revokedAt !== null) return false;
  if (override.startsAt.getTime() > now.getTime()) return false;
  return override.endsAt === null || override.endsAt.getTime() > now.getTime();
}

export function resolveEntitlements(input: ResolutionInput): Resolution {
  const { subscription: sub, plans, now } = input;
  if (sub === null) {
    // No subscription row: a restaurant that predates plans and was not
    // migrated (created by an operator script, say). Same rule as the
    // migration: never downgrade an existing restaurant by accident.
    return resolveEntitlements({
      ...input,
      subscription: {
        status: 'ACTIVE',
        planCode: topPlan(plans)?.code ?? null,
        trialStartedAt: null,
        trialEndsAt: null,
        currentPeriodEnd: null,
        graceEndsAt: null,
        scheduledPlanCode: null,
        scheduledChangeAt: null,
        cancelAtPeriodEnd: false,
        grandfathered: true,
      },
    });
  }

  const derived = deriveStatus(sub, now, input.graceDays, input.paymentPending);
  const status = derived.status;
  const access = accessFor(status, input.accountBlocked);

  // A downgrade scheduled for the end of a paid period takes over once that
  // date passes. An upgrade never applies by date alone: it starts when its
  // payment is verified, which writes planCode directly.
  const rankOf = (code: PlanCode | null): number => plans.find((plan) => plan.code === code)?.rank ?? 0;
  const planCode =
    sub.scheduledPlanCode !== null &&
    sub.scheduledChangeAt !== null &&
    sub.scheduledChangeAt.getTime() <= now.getTime() &&
    status !== 'TRIALING' &&
    sub.planCode !== null &&
    rankOf(sub.scheduledPlanCode) < rankOf(sub.planCode)
      ? sub.scheduledPlanCode
      : sub.planCode;

  const isTrial = status === 'TRIALING';
  const top = topPlan(plans);
  let planFeatures: Set<FeatureKey>;
  let limits: Partial<Record<LimitKey, number | null>>;
  if (isTrial || sub.grandfathered || planCode === null) {
    // A trial is the full product, whatever plan the owner has picked for
    // later. A trial that has ended without a plan keeps the same set, but
    // read-only (access below), so work started during the trial can finish.
    planFeatures = top ? cumulativeFeatures(plans, top.code) : new Set();
    limits = { ...(top?.limits ?? {}) };
  } else if (planCode !== null) {
    planFeatures = cumulativeFeatures(plans, planCode);
    limits = { ...(plans.find((plan) => plan.code === planCode)?.limits ?? {}) };
  } else {
    planFeatures = new Set();
    limits = {};
  }

  for (const override of input.overrides) {
    if (!overrideLive(override, now)) continue;
    if (override.featureKey !== null) {
      const key = override.featureKey as FeatureKey;
      if (override.granted) planFeatures.add(key);
      else planFeatures.delete(key);
    }
    if (override.limitKey !== null) {
      limits[override.limitKey as LimitKey] = override.limitValue;
    }
  }

  const features = new Set<FeatureKey>();
  const blocked = new Map<FeatureKey, FeatureBlock>();
  for (const key of planFeatures) {
    const definition = FEATURES.find((feature) => feature.key === key);
    if (!definition) continue;
    if (definition.availability === 'NOT_YET_AVAILABLE') {
      blocked.set(key, 'NOT_YET_AVAILABLE');
      continue;
    }
    if (definition.regulated) {
      const kind = key === 'compliance.ird_einvoice' ? 'IRD_EINVOICE' : 'CBMS';
      // A plan is a commercial promise; it never makes a restaurant
      // authorised to issue regulated invoices. Both checks must pass.
      if (!input.irdApproved || !input.complianceActive.has(kind)) {
        blocked.set(key, 'REGULATORY');
        continue;
      }
    }
    if (access !== 'FULL') {
      blocked.set(key, 'READ_ONLY');
      continue;
    }
    features.add(key);
  }

  return {
    status,
    access,
    planCode,
    isTrial,
    features,
    blocked,
    limits,
    accessEndsAt: derived.accessEndsAt,
  };
}

/** The feature set a restaurant would have on a plan, for upgrade/downgrade previews. */
export function featuresOfPlan(plans: readonly PlanDefinition[], code: PlanCode): Set<FeatureKey> {
  return cumulativeFeatures(plans, code);
}
