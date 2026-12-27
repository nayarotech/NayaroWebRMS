import { randomBytes } from 'node:crypto';
import { ONLINE_FEE_CATEGORY, ONLINE_FEE_ITEM } from './online.constants';
import type { NayaroPrismaClient } from '@nayaro/database';
import type {
  DeliveryTier,
  OnlineHoursWindow,
  OnlineMenuItemsResponse,
  OnlineOrderDto,
  OnlineOrderLineDto,
  OnlineOrderStatus,
  OnlineFulfilment,
  OnlineOrdersResponse,
  OnlineSettingsDto,
  OnlineSettingsResponse,
  PlaceOnlineOrderResponse,
  OnlineOrderEventPayload,
  PublicOnlineOrderStatus,
  PublicOnlineResponse,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import { activeOffers, offerPrice } from '../offers/offers.service';
import { availability } from '../inventory/inventory.service';
import { publicFeatureAvailable } from '../subscription/subscription.service';
import { tenantBlock } from '../tenant/tenant.service';
import { createOrderFromOnline } from '../orders/orders.service';
import {
  declineOnlineOrderSchema,
  deliveryTierSchema,
  hoursWindowSchema,
  onlineSettingsSchema,
  placeOnlineOrderSchema,
  trackingTokenSchema,
  updateOnlineMenuSchema,
} from './online.schema';

/**
 * Online ordering: pickup and delivery orders placed by guests on a public page.
 *
 * A guest order is only a request until staff accept it. Accepting turns it
 * into an ordinary TAKEAWAY order, so the kitchen ticket, the bill, payments
 * and the end-of-day report need nothing special. Prices, distance and the
 * delivery fee are always worked out here, never trusted from the browser.
 */

type Tx = Parameters<Parameters<NayaroPrismaClient['$transaction']>[0]>[0];

const DEFAULT_SETTINGS: OnlineSettingsDto = {
  enabled: false,
  paused: false,
  pickupEnabled: true,
  deliveryEnabled: false,
  pickupPrepMinutes: 20,
  deliveryPrepMinutes: 40,
  minOrderPaisa: 0,
  storeLat: null,
  storeLng: null,
  storeAddress: null,
  deliveryTiers: [],
  hours: [],
  checkoutNote: null,
};

const FEE_CATEGORY = ONLINE_FEE_CATEGORY;
const FEE_ITEM = ONLINE_FEE_ITEM;

const UNAVAILABLE = (): ApiError =>
  new ApiError(404, 'ONLINE_UNAVAILABLE', 'Online ordering is not available for this restaurant.');

// --- settings -----------------------------------------------------------------

interface SettingsRow {
  enabled: boolean;
  paused: boolean;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  pickupPrepMinutes: number;
  deliveryPrepMinutes: number;
  minOrderPaisa: number;
  storeLat: number | null;
  storeLng: number | null;
  storeAddress: string | null;
  deliveryTiers: string;
  hours: string;
  checkoutNote: string | null;
}

function toSettingsDto(row: SettingsRow | null): OnlineSettingsDto {
  if (!row) return DEFAULT_SETTINGS;
  return {
    enabled: row.enabled,
    paused: row.paused,
    pickupEnabled: row.pickupEnabled,
    deliveryEnabled: row.deliveryEnabled,
    pickupPrepMinutes: row.pickupPrepMinutes,
    deliveryPrepMinutes: row.deliveryPrepMinutes,
    minOrderPaisa: row.minOrderPaisa,
    storeLat: row.storeLat,
    storeLng: row.storeLng,
    storeAddress: row.storeAddress,
    deliveryTiers: parseList(row.deliveryTiers, deliveryTierSchema).sort((a, b) => a.upToKm - b.upToKm),
    hours: parseList(row.hours, hoursWindowSchema),
    checkoutNote: row.checkoutNote,
  };
}

/** Stored JSON is re-validated on the way out: a damaged row degrades to "nothing set", never a crash. */
function parseList<T>(raw: string, schema: { safeParse: (value: unknown) => { success: boolean; data?: T } }): T[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry) => {
      const parsed = schema.safeParse(entry);
      return parsed.success && parsed.data !== undefined ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export async function getOnlineSettings(
  prisma: NayaroPrismaClient,
  restaurantId: string,
): Promise<OnlineSettingsResponse> {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: { slug: true, settings: { select: { timezone: true } }, onlineSettings: true },
  });
  return {
    settings: toSettingsDto(restaurant.onlineSettings),
    workspace: restaurant.slug,
    timezone: restaurant.settings?.timezone ?? 'Asia/Kathmandu',
  };
}

export async function updateOnlineSettings(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawInput: unknown,
): Promise<OnlineSettingsResponse> {
  const input = onlineSettingsSchema.parse(rawInput);
  const data = {
    enabled: input.enabled,
    paused: input.paused,
    pickupEnabled: input.pickupEnabled,
    deliveryEnabled: input.deliveryEnabled,
    pickupPrepMinutes: input.pickupPrepMinutes,
    deliveryPrepMinutes: input.deliveryPrepMinutes,
    minOrderPaisa: input.minOrderPaisa,
    storeLat: input.storeLat,
    storeLng: input.storeLng,
    storeAddress: input.storeAddress === '' ? null : input.storeAddress,
    deliveryTiers: JSON.stringify([...input.deliveryTiers].sort((a, b) => a.upToKm - b.upToKm)),
    hours: JSON.stringify(input.hours),
    checkoutNote: input.checkoutNote === '' ? null : input.checkoutNote,
  };
  await prisma.onlineSettings.upsert({
    where: { restaurantId },
    create: { restaurantId, ...data },
    update: data,
  });
  return getOnlineSettings(prisma, restaurantId);
}

// --- which dishes are online -----------------------------------------------------

export async function listOnlineMenuItems(
  prisma: NayaroPrismaClient,
  restaurantId: string,
): Promise<OnlineMenuItemsResponse> {
  const items = await prisma.menuItem.findMany({
    where: { restaurantId, isActive: true, category: { isActive: true } },
    orderBy: [{ category: { sortOrder: 'asc' } }, { category: { name: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      pricePaisa: true,
      onlineEnabled: true,
      isAvailable: true,
      category: { select: { id: true, name: true } },
    },
  });
  return {
    items: items.map((item) => ({
      id: item.id,
      name: item.name,
      categoryId: item.category.id,
      category: item.category.name,
      pricePaisa: item.pricePaisa,
      onlineEnabled: item.onlineEnabled,
      isAvailable: item.isAvailable,
    })),
  };
}

export async function updateOnlineMenu(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  rawInput: unknown,
): Promise<OnlineMenuItemsResponse> {
  const input = updateOnlineMenuSchema.parse(rawInput);
  await prisma.menuItem.updateMany({
    where: { restaurantId, id: { in: [...input.itemIds] } },
    data: { onlineEnabled: input.onlineEnabled },
  });
  return listOnlineMenuItems(prisma, restaurantId);
}

// --- opening hours ------------------------------------------------------------------

function localDayAndMinutes(timezone: string, now: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const read = (type: string): string => parts.find((part) => part.type === type)?.value ?? '0';
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    day: Math.max(0, days.indexOf(read('weekday'))),
    minutes: Number(read('hour')) * 60 + Number(read('minute')),
  };
}

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':');
  return Number(h) * 60 + Number(m);
};

/** Inside any window today, or the tail of an overnight window that started yesterday. */
export function isWithinHours(hours: readonly OnlineHoursWindow[], timezone: string, now = new Date()): boolean {
  const { day, minutes } = localDayAndMinutes(timezone, now);
  return hours.some((window) => {
    const open = toMinutes(window.open);
    const close = toMinutes(window.close);
    if (close > open) return window.day === day && minutes >= open && minutes < close;
    // Overnight, e.g. 18:00 - 02:00.
    return (window.day === day && minutes >= open) || (window.day === (day + 6) % 7 && minutes < close);
  });
}

// --- distance -------------------------------------------------------------------------

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

export function tierFor(tiers: readonly DeliveryTier[], meters: number): DeliveryTier | null {
  return [...tiers].sort((a, b) => a.upToKm - b.upToKm).find((tier) => meters <= tier.upToKm * 1000) ?? null;
}

// --- public page -----------------------------------------------------------------------

async function loadPublicRestaurant(prisma: NayaroPrismaClient | Tx, workspace: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: workspace },
    select: {
      id: true,
      name: true,
      address: true,
      phone: true,
      isActive: true,
      status: true,
      subscriptionEndsAt: true,
      settings: { select: { timezone: true } },
      onlineSettings: true,
    },
  });
  if (!restaurant || tenantBlock(restaurant) !== null || !restaurant.onlineSettings?.enabled) throw UNAVAILABLE();
  // Guests can order only while the restaurant's plan includes online ordering
  // and its subscription is running; otherwise the page says it is unavailable.
  if (!(await publicFeatureAvailable(prisma, restaurant.id, 'online.ordering'))) throw UNAVAILABLE();
  const settings = toSettingsDto(restaurant.onlineSettings);
  const timezone = restaurant.settings?.timezone ?? 'Asia/Kathmandu';
  const deliveryReady =
    settings.deliveryEnabled && settings.storeLat !== null && settings.storeLng !== null && settings.deliveryTiers.length > 0;
  const withinHours = isWithinHours(settings.hours, timezone);
  const closedReason = settings.paused
    ? 'The restaurant has paused online orders for a short while. Please try again soon.'
    : !withinHours
      ? 'The restaurant is not taking online orders right now. See the opening hours below.'
      : !settings.pickupEnabled && !deliveryReady
        ? 'Online ordering is not set up yet.'
        : null;
  return { restaurant, settings, timezone, deliveryReady, closedReason };
}

async function onlineMenu(tx: Tx, restaurantId: string) {
  const items = await tx.menuItem.findMany({
    where: { restaurantId, isActive: true, onlineEnabled: true, category: { isActive: true } },
    orderBy: [{ category: { sortOrder: 'asc' } }, { category: { name: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      nameNp: true,
      pricePaisa: true,
      isAvailable: true,
      categoryId: true,
      category: { select: { name: true } },
    },
  });
  const offers = await activeOffers(tx, restaurantId);
  const stock = await availability(tx, restaurantId);
  const inStock = new Set(stock.items.filter((row) => row.stockAvailable).map((row) => row.id));
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    nameNp: item.nameNp,
    categoryId: item.categoryId,
    category: item.category.name,
    pricePaisa: offerPrice(offers, item).pricePaisa,
    isAvailable: item.isAvailable && inStock.has(item.id),
  }));
}

export async function getPublicOnline(prisma: NayaroPrismaClient, workspace: string): Promise<PublicOnlineResponse> {
  return prisma.$transaction(async (tx) => {
    const { restaurant, settings, timezone, deliveryReady, closedReason } = await loadPublicRestaurant(tx, workspace);
    const items = await onlineMenu(tx, restaurant.id);
    const categories = new Map<string, { id: string; name: string; items: PublicOnlineResponse['categories'][number]['items'][number][] }>();
    for (const item of items) {
      const category = categories.get(item.categoryId) ?? { id: item.categoryId, name: item.category, items: [] };
      category.items.push({ id: item.id, name: item.name, nameNp: item.nameNp, pricePaisa: item.pricePaisa, isAvailable: item.isAvailable });
      categories.set(item.categoryId, category);
    }
    return {
      restaurant: { name: restaurant.name, address: restaurant.address, phone: restaurant.phone },
      isOpen: closedReason === null,
      closedReason,
      pickupEnabled: settings.pickupEnabled,
      deliveryEnabled: deliveryReady,
      pickupPrepMinutes: settings.pickupPrepMinutes,
      deliveryPrepMinutes: settings.deliveryPrepMinutes,
      minOrderPaisa: settings.minOrderPaisa,
      store: deliveryReady && settings.storeLat !== null && settings.storeLng !== null ? { lat: settings.storeLat, lng: settings.storeLng } : null,
      deliveryTiers: deliveryReady ? settings.deliveryTiers : [],
      hours: settings.hours,
      timezone,
      checkoutNote: settings.checkoutNote,
      categories: [...categories.values()],
    };
  });
}

export async function placeOnlineOrder(
  prisma: NayaroPrismaClient,
  rawInput: unknown,
): Promise<{
  response: PlaceOnlineOrderResponse;
  restaurantId: string;
  onlineOrderId: string;
  summary: NonNullable<OnlineOrderEventPayload['summary']>;
}> {
  const input = placeOnlineOrderSchema.parse(rawInput);
  return prisma.$transaction(async (tx) => {
    const { restaurant, settings, deliveryReady, closedReason } = await loadPublicRestaurant(tx, input.workspace);
    if (closedReason !== null) throw new ApiError(409, 'ONLINE_CLOSED', closedReason);
    if (input.fulfilment === 'PICKUP' && !settings.pickupEnabled) {
      throw new ApiError(409, 'PICKUP_OFF', 'This restaurant is not taking pickup orders right now.');
    }
    if (input.fulfilment === 'DELIVERY' && !deliveryReady) {
      throw new ApiError(409, 'DELIVERY_OFF', 'This restaurant is not delivering right now.');
    }

    // Merge repeated dishes, then price every line from the live menu.
    const quantities = new Map<string, number>();
    for (const line of input.lines) quantities.set(line.menuItemId, (quantities.get(line.menuItemId) ?? 0) + line.quantity);
    const menu = new Map((await onlineMenu(tx, restaurant.id)).map((item) => [item.id, item]));
    const lines: OnlineOrderLineDto[] = [];
    for (const [menuItemId, quantity] of quantities) {
      const item = menu.get(menuItemId);
      if (!item) throw new ApiError(409, 'ITEM_NOT_ONLINE', 'A dish in your basket is no longer on the online menu. Please refresh.');
      if (!item.isAvailable) throw new ApiError(409, 'ITEM_SOLD_OUT', `"${item.name}" has just sold out. Please remove it.`);
      if (quantity > 50) throw new ApiError(422, 'TOO_MANY', `Please call the restaurant to order more than 50 of "${item.name}".`);
      lines.push({ menuItemId, name: item.name, quantity, unitPricePaisa: item.pricePaisa });
    }
    const subtotalPaisa = lines.reduce((sum, line) => sum + line.quantity * line.unitPricePaisa, 0);

    let deliveryFeePaisa = 0;
    let meters: number | null = null;
    if (input.fulfilment === 'DELIVERY') {
      meters = distanceMeters(
        { lat: settings.storeLat ?? 0, lng: settings.storeLng ?? 0 },
        { lat: input.deliveryLat ?? 0, lng: input.deliveryLng ?? 0 },
      );
      const tier = tierFor(settings.deliveryTiers, meters);
      if (!tier) {
        const max = settings.deliveryTiers.at(-1)?.upToKm ?? 0;
        throw new ApiError(422, 'OUT_OF_AREA', `Sorry, this address is ${(meters / 1000).toFixed(1)} km away. We deliver up to ${String(max)} km.`);
      }
      if (subtotalPaisa < tier.minOrderPaisa) {
        throw new ApiError(422, 'BELOW_MINIMUM', `Delivery to this distance needs an order of at least Rs ${String(tier.minOrderPaisa / 100)}.`);
      }
      deliveryFeePaisa = tier.feePaisa;
    }
    if (subtotalPaisa < settings.minOrderPaisa) {
      throw new ApiError(422, 'BELOW_MINIMUM', `The minimum online order is Rs ${String(settings.minOrderPaisa / 100)}.`);
    }

    const counter = await tx.restaurantCounter.upsert({
      where: { restaurantId_name: { restaurantId: restaurant.id, name: 'ONLINE' } },
      create: { restaurantId: restaurant.id, name: 'ONLINE', nextValue: 2 },
      update: { nextValue: { increment: 1 } },
      select: { nextValue: true },
    });
    const trackingToken = randomBytes(18).toString('base64url');
    const created = await tx.onlineOrder.create({
      data: {
        restaurantId: restaurant.id,
        number: counter.nextValue - 1,
        fulfilment: input.fulfilment,
        trackingToken,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        deliveryAddress: input.fulfilment === 'DELIVERY' ? (input.deliveryAddress ?? null) : null,
        deliveryLat: input.fulfilment === 'DELIVERY' ? (input.deliveryLat ?? null) : null,
        deliveryLng: input.fulfilment === 'DELIVERY' ? (input.deliveryLng ?? null) : null,
        distanceMeters: meters,
        note: input.note === undefined || input.note === '' ? null : input.note,
        lines: JSON.stringify(lines),
        subtotalPaisa,
        deliveryFeePaisa,
        totalPaisa: subtotalPaisa + deliveryFeePaisa,
      },
    });
    return {
      response: { trackingToken, order: toPublicStatus(created, restaurant) },
      restaurantId: restaurant.id,
      onlineOrderId: created.id,
      summary: {
        number: created.number,
        fulfilment: input.fulfilment,
        // First name only: the event reaches every signed-in terminal, kitchen included.
        customerName: input.customerName.trim().split(/\s+/)[0] ?? '',
        totalPaisa: created.totalPaisa,
      },
    };
  });
}

function toPublicStatus(
  row: { number: number; status: string; fulfilment: string; totalPaisa: number; declineReason: string | null; createdAt: Date },
  restaurant: { name: string; phone: string },
): PublicOnlineOrderStatus {
  return {
    number: row.number,
    status: row.status as OnlineOrderStatus,
    fulfilment: row.fulfilment as OnlineFulfilment,
    totalPaisa: row.totalPaisa,
    declineReason: row.declineReason,
    createdAt: row.createdAt.toISOString(),
    restaurantName: restaurant.name,
    restaurantPhone: restaurant.phone,
  };
}

export async function getPublicOrderStatus(prisma: NayaroPrismaClient, rawToken: unknown): Promise<PublicOnlineOrderStatus> {
  const token = trackingTokenSchema.safeParse(rawToken);
  const row = token.success
    ? await prisma.onlineOrder.findUnique({
        where: { trackingToken: token.data },
        include: { restaurant: { select: { name: true, phone: true } } },
      })
    : null;
  if (!row) throw new ApiError(404, 'ORDER_NOT_FOUND', 'We could not find that order.');
  return toPublicStatus(row, row.restaurant);
}

// --- staff queue ----------------------------------------------------------------------------

type OnlineRow = Awaited<ReturnType<NayaroPrismaClient['onlineOrder']['findFirstOrThrow']>>;

async function toDtos(prisma: NayaroPrismaClient | Tx, rows: readonly OnlineRow[]): Promise<OnlineOrderDto[]> {
  const orderIds = rows.flatMap((row) => (row.orderId === null ? [] : [row.orderId]));
  const staffIds = rows.flatMap((row) => (row.decidedById === null ? [] : [row.decidedById]));
  const [orders, staff] = await Promise.all([
    orderIds.length === 0
      ? []
      : prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, orderNumber: true, status: true } }),
    staffIds.length === 0 ? [] : prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }),
  ]);
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const staffById = new Map(staff.map((person) => [person.id, person.name]));
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    fulfilment: row.fulfilment as OnlineFulfilment,
    status: row.status as OnlineOrderStatus,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    deliveryAddress: row.deliveryAddress,
    deliveryLat: row.deliveryLat,
    deliveryLng: row.deliveryLng,
    distanceMeters: row.distanceMeters,
    note: row.note,
    lines: parseLines(row.lines),
    subtotalPaisa: row.subtotalPaisa,
    deliveryFeePaisa: row.deliveryFeePaisa,
    totalPaisa: row.totalPaisa,
    order: row.orderId === null ? null : (orderById.get(row.orderId) ?? null),
    declineReason: row.declineReason,
    decidedBy: row.decidedById === null ? null : (staffById.get(row.decidedById) ?? null),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

function parseLines(raw: string): OnlineOrderLineDto[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? (value as OnlineOrderLineDto[]) : [];
  } catch {
    return [];
  }
}

export async function listOnlineOrders(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  scope: unknown,
): Promise<OnlineOrdersResponse> {
  const since = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const rows =
    scope === 'pending'
      ? await prisma.onlineOrder.findMany({ where: { restaurantId, status: 'PENDING' }, orderBy: { createdAt: 'asc' } })
      : await prisma.onlineOrder.findMany({
          where: { restaurantId, status: { not: 'PENDING' }, createdAt: { gte: since } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        });
  return { orders: await toDtos(prisma, rows) };
}

async function feeMenuItemId(tx: Tx, restaurantId: string): Promise<string> {
  const existing = await tx.menuItem.findFirst({
    where: { restaurantId, name: FEE_ITEM, category: { name: FEE_CATEGORY } },
    select: { id: true, isActive: true, isAvailable: true },
  });
  if (existing) {
    // The kitchen dispatch refuses inactive or sold-out dishes, so keep this one sellable.
    if (!existing.isActive || !existing.isAvailable) {
      await tx.menuItem.update({ where: { id: existing.id }, data: { isActive: true, isAvailable: true } });
    }
    return existing.id;
  }
  const category = await tx.menuCategory.upsert({
    where: { restaurantId_name: { restaurantId, name: FEE_CATEGORY } },
    create: { restaurantId, name: FEE_CATEGORY, isActive: false, sortOrder: 9999 },
    update: {},
    select: { id: true },
  });
  const item = await tx.menuItem.create({
    data: { restaurantId, categoryId: category.id, name: FEE_ITEM, pricePaisa: 0, isActive: true, onlineEnabled: false },
    select: { id: true },
  });
  return item.id;
}

/** Claims the order (one terminal wins), creates the takeaway order, links it. */
export async function acceptOnlineOrder(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  staffId: string,
  onlineOrderId: string,
): Promise<{ onlineOrder: OnlineOrderDto; orderId: string }> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.onlineOrder.updateMany({
      where: { id: onlineOrderId, restaurantId, status: 'PENDING' },
      data: { status: 'ACCEPTED', decidedById: staffId, decidedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new ApiError(409, 'ALREADY_DECIDED', 'Someone has already accepted or declined this order.');
    }
    const row = await tx.onlineOrder.findFirstOrThrow({ where: { id: onlineOrderId } });
    const label = `Online #${String(row.number).padStart(4, '0')} · ${row.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'} · ${row.customerName} · ${row.customerPhone}`;
    const extra =
      row.deliveryFeePaisa > 0
        ? [{ menuItemId: await feeMenuItemId(tx, restaurantId), name: FEE_ITEM, quantity: 1, unitPricePaisa: row.deliveryFeePaisa }]
        : [];
    const order = await createOrderFromOnline(
      tx,
      restaurantId,
      staffId,
      label,
      parseLines(row.lines).map((line, index) => ({
        menuItemId: line.menuItemId,
        quantity: line.quantity,
        unitPricePaisa: line.unitPricePaisa,
        // The guest's note rides on the first dish so the kitchen sees it.
        note: index === 0 && row.note !== null ? row.note.slice(0, 120) : null,
      })),
      extra,
    );
    const updated = await tx.onlineOrder.update({ where: { id: row.id }, data: { orderId: order.id } });
    const [dto] = await toDtos(tx, [updated]);
    if (!dto) throw new Error('unreachable');
    return { onlineOrder: dto, orderId: order.id };
  });
}

export async function declineOnlineOrder(
  prisma: NayaroPrismaClient,
  restaurantId: string,
  staffId: string,
  onlineOrderId: string,
  rawInput: unknown,
): Promise<OnlineOrderDto> {
  const { reason } = declineOnlineOrderSchema.parse(rawInput);
  const claimed = await prisma.onlineOrder.updateMany({
    where: { id: onlineOrderId, restaurantId, status: 'PENDING' },
    data: { status: 'DECLINED', declineReason: reason, decidedById: staffId, decidedAt: new Date() },
  });
  if (claimed.count === 0) {
    throw new ApiError(409, 'ALREADY_DECIDED', 'Someone has already accepted or declined this order.');
  }
  const row = await prisma.onlineOrder.findFirstOrThrow({ where: { id: onlineOrderId } });
  const [dto] = await toDtos(prisma, [row]);
  if (!dto) throw new Error('unreachable');
  return dto;
}
