import { Router, type Request } from 'express';
import type { NayaroPrismaClient } from '@nayaro/database';
import { ApiError } from '../../utils/apiError';
import type { Logger } from '../../utils/logger';
import { clientAddress } from '../../utils/clientAddress';
import { requireAuthContext, requireRole } from '../../middleware/authentication';
import { requirePlatformAdmin, requirePlatformContext } from '../platform/platform.auth';
import { recordAudit } from '../audit/audit.service';
import {
  applyAdminAction,
  applyCatalogueAction,
  choosePlan,
  dismissTrialNotice,
  loadCatalogue,
  previewPlanChange,
  rejectSubscriptionPayment,
  reportSubscriptionPayment,
  subscriptionDetail,
  subscriptionSummary,
  verifySubscriptionPayment,
} from './subscription.service';
import {
  platformCatalogue,
  platformPayments,
  platformSubscriptionMetrics,
  platformSubscriptionRows,
  platformTenantSubscription,
} from './subscription.platform';

function requestKey(req: Request, required: boolean): string | null {
  const key = req.get('Idempotency-Key');
  if (key === undefined) {
    if (required) throw new ApiError(400, 'REQUEST_KEY_REQUIRED', 'This request needs an Idempotency-Key header.');
    return null;
  }
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(key)) throw new ApiError(400, 'INVALID_REQUEST_KEY', 'The request identifier is invalid.');
  return key;
}

/** Restaurant-facing subscription API, plus the public plan catalogue. */
export function createSubscriptionRouter(deps: { prisma: NayaroPrismaClient; logger: Logger }): Router {
  const router = Router();
  const owner = requireRole('OWNER');

  router.get('/public/plans', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(await loadCatalogue(deps.prisma));
  });

  // Every signed-in role: the app needs it to know which screens exist.
  router.get('/subscription/summary', async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await subscriptionSummary(deps.prisma, staff.restaurantId));
  });

  router.post('/subscription/notices/:day/read', async (req, res) => {
    const { staff } = requireAuthContext(req);
    const day = Number(req.params['day']);
    if (!Number.isInteger(day) || day < 0 || day > 90) throw ApiError.badRequest('Unknown notice.');
    await dismissTrialNotice(deps.prisma, staff.restaurantId, day);
    res.status(204).end();
  });

  router.get('/subscription', owner, async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await subscriptionDetail(deps.prisma, staff.restaurantId));
  });

  router.post('/subscription/preview', owner, async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await previewPlanChange(deps.prisma, staff.restaurantId, req.body));
  });

  router.post('/subscription/choose', owner, async (req, res) => {
    const { staff } = requireAuthContext(req);
    const preview = await choosePlan(
      deps.prisma,
      staff.restaurantId,
      { type: 'STAFF', id: staff.id, name: staff.name },
      req.body,
      requestKey(req, false),
    );
    res.json({ preview, detail: await subscriptionDetail(deps.prisma, staff.restaurantId) });
  });

  router.post('/subscription/payments', owner, async (req, res) => {
    const { staff } = requireAuthContext(req);
    const payment = await reportSubscriptionPayment(deps.prisma, staff.restaurantId, staff.id, req.body, requestKey(req, true)!);
    res.status(201).json({ payment, detail: await subscriptionDetail(deps.prisma, staff.restaurantId) });
  });

  return router;
}

/** Operator API for subscriptions, under the platform console's own guard. */
export function createPlatformSubscriptionRouter(deps: { prisma: NayaroPrismaClient; logger: Logger }): Router {
  const router = Router();
  const guard = requirePlatformAdmin(deps.prisma);

  router.get('/platform/subscriptions', guard, async (req, res) => {
    const status = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
    const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
    res.json({
      rows: await platformSubscriptionRows(deps.prisma, { ...(status ? { status } : {}), ...(q ? { q } : {}) }),
    });
  });

  router.get('/platform/subscriptions/metrics', guard, async (_req, res) => {
    res.json(await platformSubscriptionMetrics(deps.prisma));
  });

  router.get('/platform/subscriptions/payments', guard, async (req, res) => {
    const status = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;
    res.json({ payments: await platformPayments(deps.prisma, status) });
  });

  router.post('/platform/subscriptions/payments/:id/verify', guard, async (req, res) => {
    const { admin } = requirePlatformContext(req);
    await verifySubscriptionPayment(deps.prisma, String(req.params['id']), admin);
    res.json({ payments: await platformPayments(deps.prisma, 'PENDING') });
  });

  router.post('/platform/subscriptions/payments/:id/reject', guard, async (req, res) => {
    const { admin } = requirePlatformContext(req);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 3) throw ApiError.badRequest('Say why the payment is rejected.');
    await rejectSubscriptionPayment(deps.prisma, String(req.params['id']), admin, reason.slice(0, 300));
    res.json({ payments: await platformPayments(deps.prisma, 'PENDING') });
  });

  router.get('/platform/tenants/:id/subscription', guard, async (req, res) => {
    res.json(await platformTenantSubscription(deps.prisma, String(req.params['id'])));
  });

  router.post('/platform/tenants/:id/subscription/actions', guard, async (req, res) => {
    const { admin } = requirePlatformContext(req);
    const restaurantId = String(req.params['id']);
    const summary = await applyAdminAction(deps.prisma, restaurantId, admin, req.body, requestKey(req, false));
    await recordAudit(
      deps.prisma,
      { restaurantId, action: 'PLATFORM_ACCOUNT_CHANGED', summary: `Nayaro (${admin.name}): ${summary}`, ipAddress: clientAddress(req) },
      deps.logger,
    );
    res.json(await platformTenantSubscription(deps.prisma, restaurantId));
  });

  router.get('/platform/catalogue', guard, async (_req, res) => {
    res.json(await platformCatalogue(deps.prisma));
  });

  router.post('/platform/catalogue/actions', guard, async (req, res) => {
    const { admin } = requirePlatformContext(req);
    const summary = await applyCatalogueAction(deps.prisma, admin, req.body);
    deps.logger.info(`Catalogue change by ${admin.email}: ${summary}`);
    res.json(await platformCatalogue(deps.prisma));
  });

  return router;
}
