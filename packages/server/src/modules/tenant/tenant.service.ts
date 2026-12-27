import type { NayaroPrismaClient, TenantStatus } from '@nayaro/database';
import type { TenantSummary } from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import { hashPassword } from '../auth/password';
import { registerTenantSchema, type RegisterTenantInput } from './tenant.schema';
import { createTrialSubscription } from '../subscription/subscription.service';

/**
 * Settings every new restaurant starts with. Money-affecting switches (VAT,
 * service charge, abbreviated invoices) start OFF: turning them on is a claim
 * about the business that only its owner can make.
 */
export const NEW_TENANT_SETTINGS = {
  currencyCode: 'NPR',
  timezone: 'Asia/Kathmandu',
  businessDayStartsAtMinutes: 240,
  roundGrandTotalToRupee: true,

  vatEnabled: false,
  vatRateBp: 1300,
  // Nepal: a VAT-registered restaurant's menu price includes VAT.
  pricesIncludeVat: true,

  serviceChargeEnabled: false,
  serviceChargeRateBp: 1000,
  serviceChargeAppliesToTakeaway: false,

  defaultInvoiceType: 'STANDARD',
  abbreviatedInvoiceAuthorized: false,
  abbreviatedInvoiceCeilingPaisa: 1_000_000,
  invoicePrefix: 'INV',
} as const;

export const TRIAL_DAYS = 14;

export interface RegisterTenantResult {
  readonly restaurantId: string;
  readonly restaurantName: string;
  readonly workspace: string;
  readonly ownerStaffId: string;
  readonly ownerUsername: string;
}

/** Why a tenant may not operate right now, or null when it may. */
export type TenantBlock = 'TENANT_SUSPENDED' | 'SUBSCRIPTION_EXPIRED';

export interface TenantAccessFields {
  readonly isActive: boolean;
  readonly status: TenantStatus;
  readonly subscriptionEndsAt?: Date | null;
}

/**
 * The operator's account switch only: a suspended or closed account cannot
 * sign in or be used at all. An ENDED subscription is not a block any more:
 * the restaurant can still sign in, read its records and finish orders
 * already in progress (read-only mode), which the entitlement wall
 * (middleware/entitlements.ts) enforces. Cutting a cashier off mid-payment
 * because a date passed would be worse than useless.
 */
export function tenantBlock(tenant: TenantAccessFields): TenantBlock | null {
  if (!tenant.isActive || tenant.status === 'SUSPENDED' || tenant.status === 'CANCELLED') {
    return 'TENANT_SUSPENDED';
  }
  return null;
}

export function tenantBlockedError(block: TenantBlock): ApiError {
  return block === 'SUBSCRIPTION_EXPIRED'
    ? new ApiError(
        403,
        'SUBSCRIPTION_EXPIRED',
        'This restaurant’s subscription has ended. Contact Nayaro Technology to renew.',
      )
    : new ApiError(
        403,
        'TENANT_SUSPENDED',
        'This restaurant’s account is not active. Contact Nayaro Technology for help.',
      );
}

/**
 * Creates a restaurant, its settings, its counters and its first owner in one
 * transaction. A half-created tenant - a restaurant with no owner, or an owner
 * with no settings - would be impossible to sign in to or to bill from.
 */
export async function registerTenant(
  prisma: NayaroPrismaClient,
  rawInput: unknown,
  options: { readonly trialDays?: number; readonly status?: TenantStatus } = {},
): Promise<RegisterTenantResult> {
  const input: RegisterTenantInput = registerTenantSchema.parse(rawInput);
  // An email given here is NOT verified, so it is not stored: only the
  // verified sign-up (registration.service.ts) attaches one to the owner.
  return createTenant(prisma, input, await hashPassword(input.owner.password), null, options);
}

export interface TenantCreationOptions {
  readonly trialDays?: number;
  readonly status?: TenantStatus;
  /**
   * Refuse a second free trial for a PAN, phone or email that already had
   * one. On for public self-service sign-up; off for operator and test setup.
   */
  readonly trialAbuseCheck?: boolean;
}

/**
 * The transaction behind both sign-up paths, taking an already-hashed password
 * so the verified path never has to hold the plain text between its two steps.
 */
export async function createTenant(
  prisma: NayaroPrismaClient,
  input: RegisterTenantInput,
  passwordHash: string,
  verifiedEmail: string | null,
  options: TenantCreationOptions = {},
): Promise<RegisterTenantResult> {
  const settings = { ...NEW_TENANT_SETTINGS, ...(input.settings ?? {}) };
  const trialDays = options.trialDays ?? TRIAL_DAYS;
  const status = options.status ?? 'TRIAL';

  return prisma.$transaction(async (tx) => {
    const taken = await tx.restaurant.findUnique({
      where: { slug: input.restaurant.slug },
      select: { id: true },
    });
    if (taken) {
      throw new ApiError(
        409,
        'WORKSPACE_TAKEN',
        'That workspace code is already in use. Choose another.',
      );
    }

    if (verifiedEmail !== null) {
      const emailTaken = await tx.staff.findUnique({ where: { email: verifiedEmail }, select: { id: true } });
      if (emailTaken) {
        throw new ApiError(409, 'EMAIL_TAKEN', 'An account already uses that email. Sign in instead.');
      }
    }

    const restaurant = await tx.restaurant.create({
      data: {
        slug: input.restaurant.slug,
        name: input.restaurant.name,
        address: input.restaurant.address ?? '',
        phone: input.restaurant.phone ?? '',
        panNumber: input.restaurant.panNumber ?? '',
        contactEmail: input.restaurant.contactEmail || null,
        status,
        subscriptionEndsAt:
          status === 'TRIAL' ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null,
      },
    });

    await tx.restaurantSettings.create({
      data: {
        restaurantId: restaurant.id,
        currencyCode: settings.currencyCode,
        timezone: settings.timezone,
        businessDayStartsAtMinutes: settings.businessDayStartsAtMinutes,
        roundGrandTotalToRupee: settings.roundGrandTotalToRupee,
        vatEnabled: settings.vatEnabled,
        vatRateBp: settings.vatRateBp,
        pricesIncludeVat: settings.pricesIncludeVat,
        serviceChargeEnabled: settings.serviceChargeEnabled,
        serviceChargeRateBp: settings.serviceChargeRateBp,
        serviceChargeAppliesToTakeaway: settings.serviceChargeAppliesToTakeaway,
        defaultInvoiceType: settings.defaultInvoiceType,
        abbreviatedInvoiceAuthorized: settings.abbreviatedInvoiceAuthorized,
        abbreviatedInvoiceCeilingPaisa: settings.abbreviatedInvoiceCeilingPaisa,
        invoicePrefix: settings.invoicePrefix,
      },
    });

    const owner = await tx.staff.create({
      data: {
        restaurantId: restaurant.id,
        name: input.owner.name,
        username: input.owner.username,
        passwordHash,
        role: 'OWNER',
        isActive: true,
        ...(verifiedEmail === null ? {} : { email: verifiedEmail, emailVerifiedAt: new Date() }),
      },
    });

    await tx.restaurantCounter.createMany({
      data: [
        { restaurantId: restaurant.id, name: 'ORDER', nextValue: 1 },
        { restaurantId: restaurant.id, name: 'KOT', nextValue: 1 },
      ],
    });

    // Every new restaurant starts on the full-access trial. No plan is
    // chosen and nothing is charged; the owner picks a plan when ready.
    await createTrialSubscription(
      tx,
      restaurant.id,
      options.trialAbuseCheck === true
        ? { email: verifiedEmail, panNumber: input.restaurant.panNumber ?? null, phone: input.restaurant.phone ?? null }
        : {},
      { trialDays },
    );
    if (status !== 'TRIAL') {
      // Operator-created paying account: open-ended full access until a plan is assigned.
      await tx.subscription.update({
        where: { restaurantId: restaurant.id },
        data: { status: status === 'ACTIVE' ? 'ACTIVE' : status === 'SUSPENDED' ? 'SUSPENDED' : 'CANCELLED', grandfathered: true, planCode: 'PRO', trialEndsAt: null },
      });
      await tx.restaurant.update({ where: { id: restaurant.id }, data: { status, subscriptionEndsAt: null, plan: 'PRO' } });
    }

    return {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      workspace: restaurant.slug,
      ownerStaffId: owner.id,
      ownerUsername: owner.username,
    };
  });
}

export async function getTenantSummary(
  prisma: NayaroPrismaClient,
  restaurantId: string,
): Promise<TenantSummary> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      slug: true,
      name: true,
      status: true,
      plan: true,
      subscriptionEndsAt: true,
    },
  });
  if (!restaurant) throw new ApiError(404, 'TENANT_NOT_FOUND', 'Restaurant not found.');
  return {
    id: restaurant.id,
    workspace: restaurant.slug,
    name: restaurant.name,
    status: restaurant.status,
    plan: restaurant.plan,
    subscriptionEndsAt: restaurant.subscriptionEndsAt?.toISOString() ?? null,
  };
}

/**
 * Public: the display name behind a workspace code, so the sign-in screen can
 * confirm "Signing in to Himalayan Kitchen". Returns the same 404 for an
 * unknown code and for a tenant that cannot operate.
 */
export async function lookupWorkspace(
  prisma: NayaroPrismaClient,
  workspace: string,
): Promise<{ readonly workspace: string; readonly name: string }> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: workspace },
    select: { slug: true, name: true, isActive: true, status: true, subscriptionEndsAt: true },
  });
  if (!restaurant || tenantBlock(restaurant) !== null) {
    throw new ApiError(404, 'WORKSPACE_NOT_FOUND', 'No active restaurant uses that workspace code.');
  }
  return { workspace: restaurant.slug, name: restaurant.name };
}

/** Platform administration: used by the operator CLI, never exposed to tenants. */
export async function setTenantStatus(
  prisma: NayaroPrismaClient,
  workspace: string,
  change: {
    readonly status: TenantStatus;
    readonly subscriptionEndsAt?: Date | null;
    readonly reason?: string;
  },
): Promise<TenantSummary> {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: workspace },
    select: { id: true },
  });
  if (!restaurant) throw new ApiError(404, 'TENANT_NOT_FOUND', `No tenant "${workspace}".`);

  await prisma.$transaction(async (tx) => {
    await tx.restaurant.update({
      where: { id: restaurant.id },
      data: {
        status: change.status,
        isActive: change.status !== 'SUSPENDED' && change.status !== 'CANCELLED',
        statusReason: change.reason ?? null,
        ...(change.subscriptionEndsAt === undefined
          ? {}
          : { subscriptionEndsAt: change.subscriptionEndsAt }),
      },
    });
    // The operator CLI speaks in the older terms (TRIAL/ACTIVE plus an end
    // date). Translate them onto the subscription, which is what decides access.
    const sub = await tx.subscription.findUnique({ where: { restaurantId: restaurant.id } });
    if (!sub) return;
    const ends = change.subscriptionEndsAt;
    const data =
      change.status === 'TRIAL'
        ? { status: 'TRIALING' as const, ...(ends === undefined ? {} : { trialEndsAt: ends }) }
        : change.status === 'ACTIVE'
          ? {
              status: 'ACTIVE' as const,
              planCode: sub.planCode ?? 'PRO',
              grandfathered: sub.planCode === null ? true : sub.grandfathered,
              graceEndsAt: null,
              ...(ends === undefined ? {} : { currentPeriodEnd: ends }),
            }
          : change.status === 'SUSPENDED'
            ? { status: 'SUSPENDED' as const, suspendedFromStatus: sub.status === 'SUSPENDED' ? sub.suspendedFromStatus : sub.status }
            : { status: 'CANCELLED' as const };
    await tx.subscription.update({ where: { id: sub.id }, data: { ...data, version: { increment: 1 } } });
    await tx.subscriptionEvent.create({
      data: {
        restaurantId: restaurant.id,
        type: 'OPERATOR_STATUS',
        fromStatus: sub.status,
        toStatus: data.status,
        actorType: 'PLATFORM_ADMIN',
        reason: change.reason ?? `Account set to ${change.status.toLowerCase()}`,
      },
    });
  });
  return getTenantSummary(prisma, restaurant.id);
}
