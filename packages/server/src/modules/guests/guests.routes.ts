import { Router, type Response } from 'express';
import type { NayaroPrismaClient } from '@nayaro/database';
import { requireAuthContext, requireRole } from '../../middleware/authentication';
import { createRateLimit } from '../../middleware/rateLimit';
import type { RealtimeEmitter } from '../../socket/realtimeEmitter';
import type { Logger } from '../../utils/logger';
import * as campaigns from './guests.campaigns';
import { applyGuestOffer, removeGuestOffer } from './guests.offers';
import { checkInGuest, getPublicGuestInfo, getPublicGuestMe, signUpGuest } from './guests.public';
import * as guests from './guests.service';

export interface GuestsRouterDeps {
  readonly prisma: NayaroPrismaClient;
  readonly logger: Logger;
  readonly realtime: RealtimeEmitter;
}

/** The guest list and messages are the owner's and manager's. */
const MANAGE = ['OWNER', 'MANAGER'] as const;
/** Linking a guest to a bill is part of billing. */
const BILLING = ['OWNER', 'MANAGER', 'CASHIER'] as const;

function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

export function createGuestsRouter(deps: GuestsRouterDeps): Router {
  const { prisma } = deps;
  const router = Router();

  // --- public: the table QR code ----------------------------------------------
  router.get('/public/guest', async (req, res) => {
    noStore(res);
    res.json(await getPublicGuestInfo(prisma, req.query));
  });

  router.post(
    '/public/guest/signup',
    // A table of friends signs up one by one; a script filling the list is abuse.
    createRateLimit({ windowMs: 10 * 60 * 1000, max: 10, message: 'Too many sign-ups from this device. Please try again later.' }),
    async (req, res) => {
      noStore(res);
      const result = await signUpGuest(prisma, req.body);
      deps.logger.info('guest signed up');
      res.status(201).json(result.response);
    },
  );

  router.get('/public/guest/me', async (req, res) => {
    noStore(res);
    res.json(await getPublicGuestMe(prisma, req.query));
  });

  router.post(
    '/public/guest/checkin',
    createRateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many check-ins from this device. Please ask a member of staff.' }),
    async (req, res) => {
      noStore(res);
      const result = await checkInGuest(prisma, req.body);
      res.status(201).json(result.response);
    },
  );

  // --- staff ----------------------------------------------------------------------
  router.get('/guests/settings', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.getGuestSettings(prisma, staff.restaurantId));
  });

  router.patch('/guests/settings', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.updateGuestSettings(prisma, staff.restaurantId, req.body));
  });

  router.get('/guests/tables', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.listGuestTables(prisma, staff.restaurantId));
  });

  router.post('/guests/tables/:tableId/reissue', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.reissueTableQr(prisma, staff.restaurantId, String(req.params['tableId'])));
  });

  router.get('/guests/lookup', requireRole(...BILLING), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.lookupGuests(prisma, staff.restaurantId, req.query));
  });

  router.get('/guests', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.listGuests(prisma, staff.restaurantId, req.query));
  });

  router.post('/guests', requireRole(...BILLING), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const result = await guests.createGuest(prisma, staff.restaurantId, req.body);
    res.status(result.created ? 201 : 200).json(result);
  });

  // --- campaigns (before /guests/:customerId, which would swallow the path) ----
  router.get('/guests/campaigns', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await campaigns.listCampaigns(prisma, staff.restaurantId));
  });

  router.post('/guests/campaigns', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.status(201).json(await campaigns.createCampaign(prisma, staff.restaurantId, staff.id, req.body));
  });

  router.get('/guests/campaigns/:campaignId', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await campaigns.getCampaign(prisma, staff.restaurantId, String(req.params['campaignId'])));
  });

  router.post('/guests/campaigns/:campaignId/messages', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res
      .status(201)
      .json(
        await campaigns.recordCampaignMessage(prisma, staff.restaurantId, staff.id, String(req.params['campaignId']), req.body),
      );
  });

  router.get('/guests/:customerId', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.getGuest(prisma, staff.restaurantId, String(req.params['customerId'])));
  });

  router.post('/guests/:customerId/messages', requireRole(...MANAGE), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res
      .status(201)
      .json(await guests.recordGuestMessage(prisma, staff.restaurantId, staff.id, String(req.params['customerId']), req.body));
  });

  router.get('/orders/:orderId/guest', requireRole(...BILLING), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.getOrderGuest(prisma, staff.restaurantId, String(req.params['orderId'])));
  });

  router.post('/orders/:orderId/guest', requireRole(...BILLING), async (req, res) => {
    const { staff } = requireAuthContext(req);
    res.json(await guests.setOrderGuest(prisma, staff.restaurantId, String(req.params['orderId']), req.body));
  });

  // --- guest offers on a bill ----------------------------------------------------
  const offerChanged = (restaurantId: string, orderId: string, tableId: string | null): void => {
    deps.realtime.orderUpdated({ restaurantId, orderId, tableId, deleted: false });
  };

  router.post('/orders/:orderId/guest/offer', requireRole(...BILLING), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const orderId = String(req.params['orderId']);
    const { tableId } = await applyGuestOffer(prisma, staff.restaurantId, staff.id, orderId, req.body);
    offerChanged(staff.restaurantId, orderId, tableId);
    res.json(await guests.getOrderGuest(prisma, staff.restaurantId, orderId));
  });

  router.delete('/orders/:orderId/guest/offer', requireRole(...BILLING), async (req, res) => {
    const { staff } = requireAuthContext(req);
    const orderId = String(req.params['orderId']);
    const { tableId } = await removeGuestOffer(prisma, staff.restaurantId, orderId);
    offerChanged(staff.restaurantId, orderId, tableId);
    res.json(await guests.getOrderGuest(prisma, staff.restaurantId, orderId));
  });

  return router;
}
