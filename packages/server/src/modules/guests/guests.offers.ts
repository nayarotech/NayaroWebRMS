import type { NayaroPrismaClient } from '@nayaro/database';
import {
  GUEST_OFFER_KINDS,
  type GuestOfferKind,
  type OrderGuestOffer,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import { resolveBusinessDate } from '../../utils/businessDate';
import {
  BIRTHDAY_OFFER_DAYS,
  birthdayInOfferWindow,
  daysBetween,
  guestToday,
  isRegular,
  loadVisitStats,
  type RegularRule,
} from './guests.core';
import { applyGuestOfferSchema } from './guests.schema';

/**
 * Guest offers at billing.
 *
 * The owner sets the rates in Guests > Sign-up and messages; the cashier sees
 * which ones this guest can have and applies one. Applying sets the order's
 * percentage discount, exactly as a manager's discount would, so every bill,
 * invoice and report treats it the same way. What makes it a guest offer is
 * the redemption row beside it, which is also what makes "once" stick: the
 * welcome offer once ever, the birthday treat once per birthday.
 *
 * A cashier may apply one, unlike a manual discount, because the owner already
 * decided the amount and the rule; the cashier only confirms the guest.
 */

type Db = NayaroPrismaClient;
type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

interface OfferConfig {
  readonly rates: Readonly<Record<GuestOfferKind, number>>;
  readonly rule: RegularRule;
}

async function offerConfig(db: Pick<Db, 'guestSettings'>, restaurantId: string): Promise<OfferConfig> {
  const s = await db.guestSettings.findUnique({ where: { restaurantId } });
  return {
    rates: {
      WELCOME: s?.welcomeOfferBp ?? 0,
      BIRTHDAY: s?.birthdayOfferBp ?? 0,
      REGULAR: s?.regularOfferBp ?? 0,
    },
    rule: { visits: s?.regularVisits ?? 3, windowDays: s?.regularWindowDays ?? 30 },
  };
}

interface Eligibility {
  readonly offer: OrderGuestOffer;
  /** The "once" key a redemption stores; null when not available. */
  readonly periodKey: string | null;
}

/**
 * Which offers this guest can have on this order, and why not when they
 * cannot. Pure reads; `orderId` keys the per-bill regular offer.
 */
async function eligibility(db: Tx | Db, restaurantId: string, customerId: string, orderId: string): Promise<Eligibility[]> {
  const [config, today, customer, firstDevice, redemptions, settings] = await Promise.all([
    offerConfig(db, restaurantId),
    guestToday(db, restaurantId),
    db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { dateOfBirth: true, birthdayCalendar: true } }),
    db.guestDevice.findFirst({ where: { restaurantId, customerId }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
    db.guestOfferRedemption.findMany({ where: { customerId }, select: { periodKey: true, orderId: true } }),
    db.restaurantSettings.findUnique({ where: { restaurantId }, select: { businessDayStartsAtMinutes: true, timezone: true } }),
  ]);
  const used = new Map(redemptions.map((row) => [row.periodKey, row.orderId]));
  const stats = (await loadVisitStats(db, restaurantId, [customerId])).get(customerId);
  const dates = stats?.dates ?? [];
  const result: Eligibility[] = [];

  for (const kind of GUEST_OFFER_KINDS) {
    const discountBp = config.rates[kind];
    if (discountBp === 0) continue;
    const no = (note: string): Eligibility => ({ offer: { kind, discountBp, available: false, note }, periodKey: null });
    const yes = (note: string, periodKey: string): Eligibility => ({ offer: { kind, discountBp, available: true, note }, periodKey });

    if (kind === 'WELCOME') {
      if (firstDevice === null) {
        result.push(no('For guests who joined from the table QR code.'));
        continue;
      }
      const used_ = used.get('WELCOME');
      if (used_ !== undefined && used_ !== orderId) {
        result.push(no('Already used.'));
        continue;
      }
      const joined = resolveBusinessDate(firstDevice.createdAt, settings?.businessDayStartsAtMinutes ?? 240, settings?.timezone);
      result.push(
        daysBetween(joined, today) >= 1 ? yes('Their next visit after joining.', 'WELCOME') : no('From their next visit: they joined today.'),
      );
    } else if (kind === 'BIRTHDAY') {
      const birthday = birthdayInOfferWindow(customer.dateOfBirth, customer.birthdayCalendar, today);
      if (customer.dateOfBirth === null) {
        result.push(no('No birthday on file.'));
      } else if (birthday === null) {
        result.push(no(`Only within ${String(BIRTHDAY_OFFER_DAYS)} days of their birthday.`));
      } else {
        const key = `BIRTHDAY:${birthday}`;
        const usedOn = used.get(key);
        if (usedOn !== undefined && usedOn !== orderId) result.push(no('Already used for this birthday.'));
        else {
          const inDays = daysBetween(today, birthday);
          result.push(
            yes(inDays === 0 ? 'Birthday today! 🎂' : inDays > 0 ? `Birthday in ${String(inDays)} days.` : `Birthday was ${String(-inDays)} days ago.`, key),
          );
        }
      }
    } else {
      // Visits before today: today's is the one being billed, so the offer
      // starts on the visit after they become a regular.
      const regular = isRegular(dates.filter((date) => date < today), today, config.rule);
      result.push(
        regular
          ? yes(`${String(config.rule.visits)}+ visits in ${String(config.rule.windowDays)} days.`, `REGULAR:${orderId}`)
          : no(`After ${String(config.rule.visits)} visits in ${String(config.rule.windowDays)} days.`),
      );
    }
  }
  return result;
}

/** The offers block of the order's guest panel. */
export async function orderOffers(
  db: Db,
  restaurantId: string,
  orderId: string,
  customerId: string | null,
): Promise<{ offers: OrderGuestOffer[]; appliedOffer: { kind: GuestOfferKind; discountBp: number } | null }> {
  const applied = await db.guestOfferRedemption.findUnique({ where: { orderId }, select: { kind: true, discountBp: true } });
  const offers = customerId === null ? [] : (await eligibility(db, restaurantId, customerId, orderId)).map((row) => row.offer);
  return {
    offers,
    appliedOffer: applied === null ? null : { kind: applied.kind as GuestOfferKind, discountBp: applied.discountBp },
  };
}

async function billableOrder(tx: Tx, restaurantId: string, orderId: string) {
  const order = await tx.order.findFirst({
    where: { id: orderId, restaurantId },
    select: { id: true, status: true, guestCustomerId: true, loyaltyCustomerId: true, loyaltyPointsToRedeem: true, discountType: true, tableId: true },
  });
  if (order === null) throw new ApiError(404, 'ORDER_NOT_FOUND', 'That order does not exist.');
  if (order.status === 'PAID' || order.status === 'VOID') {
    throw new ApiError(409, 'ORDER_CLOSED', 'This order is closed and can no longer be billed.');
  }
  if ((await tx.invoice.count({ where: { orderId, status: 'ACTIVE' } })) > 0) {
    throw new ApiError(409, 'ORDER_ALREADY_BILLED', 'A bill has already been issued for this order.');
  }
  return order;
}

/** Applies a guest offer as the order's discount. Returns the order's table, for the realtime event. */
export async function applyGuestOffer(
  prisma: Db,
  restaurantId: string,
  staffId: string,
  orderId: string,
  rawInput: unknown,
): Promise<{ tableId: string | null }> {
  const { kind } = applyGuestOfferSchema.parse(rawInput);
  try {
    return await prisma.$transaction(async (tx) => {
      const order = await billableOrder(tx, restaurantId, orderId);
      const customerId = order.guestCustomerId ?? order.loyaltyCustomerId;
      if (customerId === null) throw new ApiError(409, 'NO_GUEST', 'Link the guest to this bill first.');
      if ((await tx.guestOfferRedemption.count({ where: { orderId } })) > 0) {
        throw new ApiError(409, 'GUEST_OFFER_PRESENT', 'This bill already has a guest offer. Remove it to choose another.');
      }
      if (order.loyaltyPointsToRedeem > 0) {
        throw new ApiError(409, 'LOYALTY_REWARD_PRESENT', 'Clear the loyalty reward before applying a guest offer.');
      }
      if (order.discountType !== 'NONE') {
        throw new ApiError(409, 'DISCOUNT_PRESENT', 'This bill already has a discount. Remove it before applying a guest offer.');
      }
      const match = (await eligibility(tx, restaurantId, customerId, orderId)).find((row) => row.offer.kind === kind);
      if (match === undefined) throw new ApiError(409, 'OFFER_OFF', 'The restaurant does not give this offer.');
      if (match.periodKey === null) throw new ApiError(409, 'OFFER_NOT_AVAILABLE', match.offer.note);

      await tx.order.update({
        where: { id: orderId },
        data: {
          discountType: 'PERCENT',
          discountValue: match.offer.discountBp,
          discountApprovedByStaffId: staffId,
          // A pre-bill another terminal is looking at no longer matches.
          version: { increment: 1 },
        },
      });
      await tx.guestOfferRedemption.create({
        data: {
          restaurantId,
          customerId,
          orderId,
          kind,
          periodKey: match.periodKey,
          discountBp: match.offer.discountBp,
          staffId,
        },
      });
      return { tableId: order.tableId };
    });
  } catch (error) {
    // Two tills redeeming the same once-only offer: the unique key decides.
    if ((error as { code?: unknown } | null)?.code === 'P2002') {
      throw new ApiError(409, 'OFFER_NOT_AVAILABLE', 'This offer was just used on another bill.');
    }
    throw error;
  }
}

/** Takes the guest offer off the bill, giving the guest their "once" back. */
export async function removeGuestOffer(prisma: Db, restaurantId: string, orderId: string): Promise<{ tableId: string | null }> {
  return prisma.$transaction(async (tx) => {
    const order = await billableOrder(tx, restaurantId, orderId);
    const removed = await tx.guestOfferRedemption.deleteMany({ where: { orderId } });
    if (removed.count === 0) throw new ApiError(404, 'NO_GUEST_OFFER', 'This bill has no guest offer.');
    await tx.order.update({
      where: { id: orderId },
      data: { discountType: 'NONE', discountValue: 0, discountApprovedByStaffId: null, version: { increment: 1 } },
    });
    return { tableId: order.tableId };
  });
}
