import type { RequestHandler } from 'express';
import type { NayaroPrismaClient } from '@nayaro/database';
import { featureDefinition, type FeatureKey } from '@nayaro/shared';
import { ApiError } from '../utils/apiError';
import { allowedWhileReadOnly, bodyFeatures, ruleFor } from '../modules/subscription/routeFeatures';
import { recordFeatureUsage, resolveRestaurant } from '../modules/subscription/subscription.service';
import type { Logger } from '../utils/logger';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Present on every authenticated request that passed the entitlement wall. */
      entitlements?: {
        readonly features: ReadonlySet<FeatureKey>;
        readonly access: 'FULL' | 'READ_ONLY' | 'BLOCKED';
        readonly limits: Readonly<Record<string, number | null | undefined>>;
      };
    }
  }
}

const SAFE = new Set(['GET', 'HEAD']);

/**
 * The subscription wall, mounted once right after authentication, so a new
 * route is covered the moment it appears in routeFeatures.ts and no handler
 * has to remember a plan check. It enforces only the subscription: role
 * checks, tenant isolation and regulatory activation stay where they are.
 *
 * Order of questions, for an authenticated request:
 *   1. Account suspended?             403 TENANT_SUSPENDED
 *   2. Subscription ended (read-only) and this is a write that does not
 *      finish work already in progress?  403 SUBSCRIPTION_EXPIRED
 *   3. Route or request needs a feature the plan does not include?
 *      A GET on a history-keeping feature is still allowed.  403 FEATURE_NOT_IN_PLAN
 *   4. Creating staff past the plan's account limit?  403 PLAN_LIMIT_REACHED
 */
export function createEntitlementMiddleware(deps: { prisma: NayaroPrismaClient; logger: Logger }): RequestHandler {
  return (req, res, next) => {
    const auth = req.auth;
    if (!auth || req.path === '/platform' || req.path.startsWith('/platform/')) {
      next();
      return;
    }
    const restaurantId = auth.staff.restaurantId;
    const method = req.method.toUpperCase();

    resolveRestaurant(deps.prisma, restaurantId)
      .then(async ({ resolution, timezone }) => {
        req.entitlements = { features: resolution.features, access: resolution.access, limits: resolution.limits };

        if (resolution.access === 'BLOCKED') {
          throw new ApiError(403, 'TENANT_SUSPENDED', 'This restaurant’s account is not active. Contact Nayaro Technology for help.');
        }

        const writing = !SAFE.has(method);
        const continuing = allowedWhileReadOnly(req.path);
        if (writing && resolution.access === 'READ_ONLY' && !continuing) {
          throw new ApiError(
            403,
            'SUBSCRIPTION_EXPIRED',
            'This restaurant’s subscription has ended. Records stay readable and open orders can be finished; choose a plan to keep taking new orders.',
          );
        }

        const rule = ruleFor(method, req.path);
        const needs: FeatureKey[] = [
          ...(rule ? [rule.feature] : []),
          ...bodyFeatures(method, req.path, req.body, req.query as Record<string, unknown>),
        ];
        // An amount-only partial payment is a split too. Check the tenant's
        // issued document instead of trusting the client to label it.
        if (method === 'POST' && /^\/invoices\/[^/]+\/payments\/?$/.test(req.path)) {
          const body = req.body as { amountPaisa?: unknown } | undefined;
          if (typeof body?.amountPaisa === 'number') {
            const invoice = await deps.prisma.invoice.findFirst({ where: { id: req.path.split('/')[2], restaurantId }, select: { grandTotalPaisa: true } });
            if (invoice && body.amountPaisa < invoice.grandTotalPaisa) needs.push('payments.split');
          }
        }
        for (const feature of needs) {
          if (resolution.features.has(feature)) continue;
          // Read-only restaurants finish in-progress work with features their plan had.
          if (resolution.blocked.get(feature) === 'READ_ONLY' && (!writing || continuing)) continue;
          // History stays readable after a downgrade or a lapsed trial.
          if (!writing && rule?.feature === feature && rule.history) continue;
          throw new ApiError(
            403,
            'FEATURE_NOT_IN_PLAN',
            `${featureDefinition(feature).label} is not included in this restaurant’s plan.`,
          );
        }

        if (method === 'POST' && /^\/management\/staff\/?$/.test(req.path)) {
          await assertStaffLimit(deps.prisma, restaurantId, resolution.limits['staff.accounts']);
        }
        if (method === 'PATCH' && /^\/management\/staff\/[^/]+\/?$/.test(req.path) && (req.body as { isActive?: unknown } | undefined)?.isActive === true) {
          const target = await deps.prisma.staff.findFirst({
            where: { id: String(req.path.split('/')[3]), restaurantId },
            select: { isActive: true },
          });
          if (target && !target.isActive) await assertStaffLimit(deps.prisma, restaurantId, resolution.limits['staff.accounts']);
        }

        // Count what the restaurant actually uses, for the end-of-trial recommendation.
        if (needs.length > 0) {
          res.on('finish', () => {
            if (res.statusCode >= 400) return;
            void recordFeatureUsage(deps.prisma, restaurantId, needs, timezone, { onceADay: !writing }).catch((error: unknown) => {
              deps.logger.warn('Feature usage was not recorded', error);
            });
          });
        }
        next();
      })
      .catch((error: unknown) => {
        next(error);
      });
  };
}

async function assertStaffLimit(prisma: NayaroPrismaClient, restaurantId: string, limit: number | null | undefined): Promise<void> {
  if (limit === null || limit === undefined) return;
  const active = await prisma.staff.count({ where: { restaurantId, isActive: true } });
  if (active >= limit) {
    throw new ApiError(
      403,
      'PLAN_LIMIT_REACHED',
      `This plan includes ${String(limit)} active staff accounts. Deactivate one or choose a larger plan.`,
    );
  }
}
