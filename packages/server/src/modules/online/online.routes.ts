import { Router, type Request } from 'express';
import type { NayaroPrismaClient } from '@nayaro/database';
import { requireAuthContext, requireRole } from '../../middleware/authentication';
import { createRateLimit } from '../../middleware/rateLimit';
import type { RealtimeEmitter } from '../../socket/realtimeEmitter';
import type { Logger } from '../../utils/logger';
import { ApiError } from '../../utils/apiError';
import * as ordersService from '../orders/orders.service';
import * as online from './online.service';

export interface OnlineRouterDeps {
  readonly prisma: NayaroPrismaClient;
  readonly logger: Logger;
  readonly realtime: RealtimeEmitter;
}

/** Settings and the dish list are the owner's; the incoming queue is anyone who bills. */
const MANAGE = ['OWNER', 'MANAGER'] as const;
const HANDLE_ORDERS = ['OWNER', 'MANAGER', 'CASHIER'] as const;

export function createOnlineRouter(deps: OnlineRouterDeps): Router {
  const router = Router();

  // --- public: the guest ordering page ---------------------------------------
  const noStore = (res: { setHeader: (name: string, value: string) => void }): void => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  };

  router.get('/public/online', async (req, res) => {
    noStore(res);
    const workspace = typeof req.query['workspace'] === 'string' ? req.query['workspace'].trim().toLowerCase() : '';
    if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(workspace)) {
      throw new ApiError(404, 'ONLINE_UNAVAILABLE', 'Online ordering is not available for this restaurant.');
    }
    res.json(await online.getPublicOnline(deps.prisma, workspace));
  });

  router.post(
    '/public/online/orders',
    // A guest places one order; a script placing hundreds is abuse.
    createRateLimit({ windowMs: 10 * 60 * 1000, max: 8, message: 'Too many orders from this device. Please call the restaurant.' }),
    async (req, res) => {
      noStore(res);
      const placed = await online.placeOnlineOrder(deps.prisma, req.body);
      deps.realtime.onlineOrder({ restaurantId: placed.restaurantId, onlineOrderId: placed.onlineOrderId, kind: 'placed' });
      deps.logger.info('online order placed');
      res.status(201).json(placed.response);
    },
  );

  router.get('/public/online/order', async (req, res) => {
    noStore(res);
    res.json(await online.getPublicOrderStatus(deps.prisma, req.query['token']));
  });

  // --- staff ----------------------------------------------------------------------
  router.get('/online/settings', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await online.getOnlineSettings(deps.prisma, staff.restaurantId));
  });

  router.patch('/online/settings', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await online.updateOnlineSettings(deps.prisma, staff.restaurantId, req.body));
  });

  router.get('/online/menu', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await online.listOnlineMenuItems(deps.prisma, staff.restaurantId));
  });

  router.patch('/online/menu', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await online.updateOnlineMenu(deps.prisma, staff.restaurantId, req.body));
  });

  router.get('/online/orders', requireRole(...HANDLE_ORDERS), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await online.listOnlineOrders(deps.prisma, staff.restaurantId, req.query['scope']));
  });

  router.post('/online/orders/:id/accept', requireRole(...HANDLE_ORDERS), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const result = await online.acceptOnlineOrder(deps.prisma, staff.restaurantId, staff.id, pathParam(req, 'id'));
    deps.realtime.orderUpdated({ restaurantId: staff.restaurantId, orderId: result.orderId, tableId: null, deleted: false });

    // Straight to the kitchen: an accepted order is one the restaurant has promised to cook.
    // If this fails (a dish ran out of stock a second ago) the order stays a draft
    // in Takeaway, where staff can fix it and send it themselves.
    let sentToKitchen = false;
    try {
      const sent = await ordersService.sendToKitchen(deps.prisma, staff.restaurantId, staff.id, result.orderId, { expectedVersion: 1 });
      deps.realtime.kotCreated({
        restaurantId: staff.restaurantId,
        kotId: sent.kot.id,
        kotNumber: sent.kot.kotNumber,
        orderId: result.orderId,
        tableId: null,
      });
      deps.realtime.orderUpdated({ restaurantId: staff.restaurantId, orderId: result.orderId, tableId: null, deleted: false });
      sentToKitchen = true;
    } catch (error: unknown) {
      deps.logger.warn(`online order accepted but not sent to kitchen: ${error instanceof Error ? error.message : String(error)}`);
    }
    deps.realtime.onlineOrder({ restaurantId: staff.restaurantId, onlineOrderId: result.onlineOrder.id, kind: 'decided' });
    res.json({ order: result.onlineOrder, sentToKitchen });
  });

  router.post('/online/orders/:id/decline', requireRole(...HANDLE_ORDERS), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const order = await online.declineOnlineOrder(deps.prisma, staff.restaurantId, staff.id, pathParam(req, 'id'), req.body);
    deps.realtime.onlineOrder({ restaurantId: staff.restaurantId, onlineOrderId: order.id, kind: 'decided' });
    res.json({ order });
  });

  return router;
}

function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    throw new ApiError(404, 'NOT_FOUND', 'That online order no longer exists.');
  }
  return value;
}
