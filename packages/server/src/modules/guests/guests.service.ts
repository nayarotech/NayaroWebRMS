import { randomUUID } from 'node:crypto';
import type { NayaroPrismaClient } from '@nayaro/database';
import {
  DEFAULT_GUEST_TEMPLATES,
  GUEST_MESSAGE_KINDS,
  GUEST_SEGMENTS,
  PROMOTIONAL_KINDS,
  mapUrlFor,
  normalizeNepaliMobile,
  type BirthdayCalendar,
  type GuestDetailResponse,
  type GuestGender,
  type GuestListResponse,
  type GuestLookupResponse,
  type GuestMessageDto,
  type GuestMessageKind,
  type GuestRowDto,
  type GuestSegment,
  type GuestSettingsDto,
  type GuestTablesResponse,
  type OrderGuestResponse,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import {
  BIRTHDAY_WINDOW_DAYS,
  DEFAULT_REGULAR_RULE,
  daysBetween,
  formatMobile,
  guestToday,
  isMissing,
  isRegular,
  loadVisitStats,
  nextBirthday,
  usualGap,
  type RegularRule,
  type VisitStats,
} from './guests.core';
import {
  createGuestSchema,
  guestListQuerySchema,
  guestLookupQuerySchema,
  guestMessageSchema,
  setOrderGuestSchema,
  updateGuestSettingsSchema,
} from './guests.schema';
import { orderOffers } from './guests.offers';

type Db = NayaroPrismaClient;

/** Rows in one list response. Search narrows "All guests" further. */
const LIST_LIMIT = 300;
/** Check-ins this recent at an order's table are offered to the cashier. */
const SUGGESTION_WINDOW_MS = 4 * 60 * 60 * 1000;

const EMPTY_STATS: VisitStats = { dates: [], spentPaisa: 0, spentByDate: new Map() };

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  phoneKey: string | null;
  gender: string | null;
  marketingOptIn: boolean;
  source: string;
  dateOfBirth: string | null;
  birthdayCalendar: string | null;
  createdAt: Date;
}

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  phoneKey: true,
  gender: true,
  marketingOptIn: true,
  source: true,
  dateOfBirth: true,
  birthdayCalendar: true,
  createdAt: true,
} as const;

function toRow(
  customer: CustomerRow,
  stats: VisitStats,
  today: string,
  lastMessage: { kind: string; createdAt: Date } | undefined,
): GuestRowDto {
  const last = stats.dates.at(-1) ?? null;
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    whatsappPhone: customer.phoneKey ?? (customer.phone ? normalizeNepaliMobile(customer.phone) : null),
    gender: (customer.gender as GuestGender | null) ?? null,
    marketingOptIn: customer.marketingOptIn,
    source: customer.source === 'QR' ? 'QR' : 'STAFF',
    visits: stats.dates.length,
    visitsLast30Days: stats.dates.filter((date) => daysBetween(date, today) < 30).length,
    lastVisitDate: last,
    daysSinceLastVisit: last === null ? null : daysBetween(last, today),
    usualGapDays: usualGap(stats.dates),
    spentPaisa: stats.spentPaisa,
    birthday: nextBirthday(customer.dateOfBirth, customer.birthdayCalendar, today),
    lastMessage: lastMessage ? { kind: lastMessage.kind as GuestMessageKind, at: lastMessage.createdAt.toISOString() } : null,
    joinedAt: customer.createdAt.toISOString(),
  };
}

function inSegment(
  row: GuestRowDto,
  segment: GuestSegment,
  today: string,
  regular: (customerId: string) => boolean,
): boolean {
  switch (segment) {
    case 'today':
      return row.lastVisitDate === today;
    case 'missing':
      return isMissing(row.visits, row.daysSinceLastVisit, row.usualGapDays);
    case 'birthdays':
      return row.birthday !== null && row.birthday.inDays < BIRTHDAY_WINDOW_DAYS;
    case 'regulars':
      return regular(row.id);
    case 'all':
      return true;
  }
}

function sortFor(segment: GuestSegment): (a: GuestRowDto, b: GuestRowDto) => number {
  switch (segment) {
    case 'missing':
      return (a, b) => (a.daysSinceLastVisit ?? 0) - (b.daysSinceLastVisit ?? 0) || b.visits - a.visits;
    case 'birthdays':
      return (a, b) => (a.birthday?.inDays ?? 0) - (b.birthday?.inDays ?? 0);
    case 'regulars':
      return (a, b) => b.visitsLast30Days - a.visitsLast30Days || b.visits - a.visits;
    case 'today':
      return (a, b) => a.name.localeCompare(b.name);
    case 'all':
      return (a, b) =>
        (b.lastVisitDate ?? '').localeCompare(a.lastVisitDate ?? '') || b.joinedAt.localeCompare(a.joinedAt);
  }
}

export async function regularRule(prisma: Pick<Db, 'guestSettings'>, restaurantId: string): Promise<RegularRule> {
  const settings = await prisma.guestSettings.findUnique({
    where: { restaurantId },
    select: { regularVisits: true, regularWindowDays: true },
  });
  return settings === null ? DEFAULT_REGULAR_RULE : { visits: settings.regularVisits, windowDays: settings.regularWindowDays };
}

async function latestMessages(prisma: Db, restaurantId: string, customerIds?: readonly string[]) {
  const rows = await prisma.guestMessage.findMany({
    where: { restaurantId, ...(customerIds ? { customerId: { in: [...customerIds] } } : {}) },
    orderBy: { createdAt: 'desc' },
    distinct: ['customerId'],
    select: { customerId: true, kind: true, createdAt: true },
  });
  return new Map(rows.map((row) => [row.customerId, row]));
}

export async function listGuests(prisma: Db, restaurantId: string, rawQuery: unknown): Promise<GuestListResponse> {
  const query = guestListQuerySchema.parse(rawQuery);
  const [today, customers, stats, messages, rule] = await Promise.all([
    guestToday(prisma, restaurantId),
    prisma.customer.findMany({ where: { restaurantId, isActive: true }, select: CUSTOMER_SELECT }),
    loadVisitStats(prisma, restaurantId),
    latestMessages(prisma, restaurantId),
    regularRule(prisma, restaurantId),
  ]);
  const regular = (customerId: string): boolean => isRegular(stats.get(customerId)?.dates ?? [], today, rule);
  const rows = customers.map((customer) =>
    toRow(customer, stats.get(customer.id) ?? EMPTY_STATS, today, messages.get(customer.id)),
  );

  const counts = Object.fromEntries(
    GUEST_SEGMENTS.map((segment) => [segment, rows.filter((row) => inSegment(row, segment, today, regular)).length]),
  ) as Record<GuestSegment, number>;

  const term = query.q?.toLocaleLowerCase() ?? '';
  const digits = term.replace(/\D/g, '');
  const matches = (row: GuestRowDto): boolean =>
    term.length === 0 ||
    row.name.toLocaleLowerCase().includes(term) ||
    (digits.length >= 3 && (row.phone ?? '').replace(/\D/g, '').includes(digits));

  return {
    segment: query.segment,
    today,
    counts,
    rows: rows
      .filter((row) => inSegment(row, query.segment, today, regular) && matches(row))
      .sort(sortFor(query.segment))
      .slice(0, LIST_LIMIT),
  };
}

async function findGuest(prisma: Db, restaurantId: string, customerId: string) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, restaurantId },
    select: { ...CUSTOMER_SELECT, isActive: true },
  });
  if (customer === null) throw new ApiError(404, 'GUEST_NOT_FOUND', 'That guest does not exist.');
  return customer;
}

function messageDto(row: { id: string; kind: string; body: string; createdAt: Date; staff: { name: string } }): GuestMessageDto {
  return { id: row.id, kind: row.kind as GuestMessageKind, body: row.body, at: row.createdAt.toISOString(), staffName: row.staff.name };
}

export async function getGuest(prisma: Db, restaurantId: string, customerId: string): Promise<GuestDetailResponse> {
  const customer = await findGuest(prisma, restaurantId, customerId);
  const [today, stats, messages] = await Promise.all([
    guestToday(prisma, restaurantId),
    loadVisitStats(prisma, restaurantId, [customerId]),
    prisma.guestMessage.findMany({
      where: { restaurantId, customerId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { staff: { select: { name: true } } },
    }),
  ]);
  const guestStats = stats.get(customerId) ?? EMPTY_STATS;
  const row = toRow(customer, guestStats, today, messages[0]);
  return {
    guest: {
      ...row,
      dateOfBirth: customer.dateOfBirth,
      birthdayCalendar: (customer.birthdayCalendar as BirthdayCalendar | null) ?? null,
    },
    visits: [...guestStats.dates]
      .reverse()
      .slice(0, 30)
      .map((businessDate) => ({ businessDate, spentPaisa: guestStats.spentByDate.get(businessDate) ?? 0 })),
    messages: messages.map(messageDto),
  };
}

export async function recordGuestMessage(
  prisma: Db,
  restaurantId: string,
  staffId: string,
  customerId: string,
  rawInput: unknown,
): Promise<GuestMessageDto> {
  const input = guestMessageSchema.parse(rawInput);
  const customer = await findGuest(prisma, restaurantId, customerId);
  if (PROMOTIONAL_KINDS.has(input.kind) && !customer.marketingOptIn) {
    throw new ApiError(
      409,
      'GUEST_NOT_OPTED_IN',
      'This guest has not agreed to receive offers. Only a thank-you message can be sent.',
    );
  }
  const whatsapp = customer.phoneKey ?? (customer.phone ? normalizeNepaliMobile(customer.phone) : null);
  if (whatsapp === null) {
    throw new ApiError(409, 'GUEST_NO_MOBILE', 'This guest has no Nepali mobile number for WhatsApp.');
  }
  const row = await prisma.guestMessage.create({
    data: { restaurantId, customerId, staffId, kind: input.kind, body: input.body },
    include: { staff: { select: { name: true } } },
  });
  return messageDto(row);
}

// ---------------------------------------------------------------------------
// Settings and table QR codes
// ---------------------------------------------------------------------------

function parseTemplates(raw: string): Partial<Record<GuestMessageKind, string>> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const result: Partial<Record<GuestMessageKind, string>> = {};
    for (const kind of GUEST_MESSAGE_KINDS) {
      const value = (parsed as Record<string, unknown>)[kind];
      if (typeof value === 'string' && value.trim().length > 0) result[kind] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export async function getGuestSettings(prisma: Db, restaurantId: string): Promise<GuestSettingsDto> {
  const [restaurant, settings, online] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { name: true, address: true, slug: true } }),
    prisma.guestSettings.findUnique({ where: { restaurantId } }),
    prisma.onlineSettings.findUnique({ where: { restaurantId }, select: { storeLat: true, storeLng: true, storeAddress: true } }),
  ]);
  const custom = parseTemplates(settings?.templates ?? '{}');
  const address = online?.storeAddress?.trim() || restaurant.address;
  const pin = online?.storeLat != null && online.storeLng != null ? { lat: online.storeLat, lng: online.storeLng } : null;
  return {
    signupEnabled: settings?.signupEnabled ?? false,
    bannerTitle: settings?.bannerTitle ?? 'Join our guest list',
    bannerBody: settings?.bannerBody ?? 'Get birthday treats and offers on WhatsApp.',
    templates: Object.fromEntries(
      GUEST_MESSAGE_KINDS.map((kind) => [kind, custom[kind] ?? DEFAULT_GUEST_TEMPLATES[kind]]),
    ) as Record<GuestMessageKind, string>,
    customised: GUEST_MESSAGE_KINDS.filter((kind) => custom[kind] !== undefined),
    footer: { restaurantName: restaurant.name, address, mapUrl: mapUrlFor(restaurant.name, address, pin) },
    workspace: restaurant.slug,
    offers: {
      welcomeOfferBp: settings?.welcomeOfferBp ?? 0,
      birthdayOfferBp: settings?.birthdayOfferBp ?? 0,
      regularOfferBp: settings?.regularOfferBp ?? 0,
      regularVisits: settings?.regularVisits ?? DEFAULT_REGULAR_RULE.visits,
      regularWindowDays: settings?.regularWindowDays ?? DEFAULT_REGULAR_RULE.windowDays,
    },
    version: settings?.version ?? 0,
  };
}

export async function updateGuestSettings(prisma: Db, restaurantId: string, rawInput: unknown): Promise<GuestSettingsDto> {
  const input = updateGuestSettingsSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const current = await tx.guestSettings.findUnique({ where: { restaurantId } });
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw new ApiError(409, 'STALE_SETTINGS', 'Someone else changed these settings. Refresh and try again.');
    }
    const templates = parseTemplates(current?.templates ?? '{}');
    for (const [kind, text] of Object.entries(input.templates ?? {}) as [GuestMessageKind, string | null][]) {
      if (text === null || text === DEFAULT_GUEST_TEMPLATES[kind]) delete templates[kind];
      else templates[kind] = text;
    }
    const data = {
      ...(input.signupEnabled === undefined ? {} : { signupEnabled: input.signupEnabled }),
      ...(input.bannerTitle === undefined ? {} : { bannerTitle: input.bannerTitle }),
      ...(input.bannerBody === undefined ? {} : { bannerBody: input.bannerBody }),
      ...(input.offers ?? {}),
      templates: JSON.stringify(templates),
    };
    if (current === null) {
      await tx.guestSettings.create({ data: { restaurantId, ...data, version: 1 } });
    } else {
      await tx.guestSettings.update({ where: { restaurantId }, data: { ...data, version: { increment: 1 } } });
    }
  });
  return getGuestSettings(prisma, restaurantId);
}

export async function listGuestTables(prisma: Db, restaurantId: string): Promise<GuestTablesResponse> {
  const [restaurant, tables] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { slug: true } }),
    prisma.restaurantTable.findMany({
      where: { restaurantId, isActive: true },
      orderBy: [{ area: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, qrToken: true, area: { select: { name: true } } },
    }),
  ]);
  return {
    workspace: restaurant.slug,
    tables: tables.map((table) => ({ id: table.id, name: table.name, areaName: table.area.name, qrToken: table.qrToken })),
  };
}

/** A printed code leaked (photographed, taken home): the old one stops working. */
export async function reissueTableQr(prisma: Db, restaurantId: string, tableId: string): Promise<GuestTablesResponse> {
  const updated = await prisma.restaurantTable.updateMany({
    where: { id: tableId, restaurantId },
    data: { qrToken: randomUUID() },
  });
  if (updated.count === 0) throw new ApiError(404, 'TABLE_NOT_FOUND', 'That table does not exist.');
  return listGuestTables(prisma, restaurantId);
}

// ---------------------------------------------------------------------------
// At billing: lookup, quick add and the order's guest
// ---------------------------------------------------------------------------

export async function lookupGuests(prisma: Db, restaurantId: string, rawQuery: unknown): Promise<GuestLookupResponse> {
  const { q } = guestLookupQuerySchema.parse(rawQuery);
  const digits = q.replace(/\D/g, '');
  const customers = await prisma.customer.findMany({
    where: {
      restaurantId,
      isActive: true,
      OR:
        digits.length >= 3 && digits.length === q.replace(/[\s+-]/g, '').length
          ? [{ phoneKey: { contains: digits.replace(/^977/, '') } }, { phone: { contains: digits } }]
          : [{ name: { contains: q, mode: 'insensitive' } }],
    },
    orderBy: { name: 'asc' },
    take: 8,
    select: { id: true, name: true, phone: true },
  });
  const stats = await loadVisitStats(prisma, restaurantId, customers.map((row) => row.id));
  return {
    matches: customers.map((row) => ({ ...row, visits: stats.get(row.id)?.dates.length ?? 0 })),
  };
}

/** The cashier adds a guest who did not scan. An existing number returns that guest. */
export async function createGuest(prisma: Db, restaurantId: string, rawInput: unknown) {
  const input = createGuestSchema.parse(rawInput);
  const phoneKey = normalizeNepaliMobile(input.phone);
  if (phoneKey === null) {
    throw new ApiError(400, 'INVALID_PHONE', 'Enter a Nepali mobile number, e.g. 98XXXXXXXX.');
  }
  return prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({
      where: { restaurantId_phoneKey: { restaurantId, phoneKey } },
      select: { id: true, name: true, phone: true, isActive: true },
    });
    if (existing !== null) {
      if (!existing.isActive) await tx.customer.update({ where: { id: existing.id }, data: { isActive: true } });
      return { id: existing.id, name: existing.name, phone: existing.phone, created: false };
    }
    const created = await tx.customer.create({
      data: { restaurantId, name: input.name, phone: formatMobile(phoneKey), phoneKey, source: 'STAFF' },
      select: { id: true, name: true, phone: true },
    });
    return { ...created, created: true };
  });
}

export async function getOrderGuest(prisma: Db, restaurantId: string, orderId: string): Promise<OrderGuestResponse> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, restaurantId },
    select: { id: true, tableId: true, createdAt: true, guestCustomerId: true, loyaltyCustomerId: true },
  });
  if (order === null) throw new ApiError(404, 'ORDER_NOT_FOUND', 'That order does not exist.');
  const guestId = order.guestCustomerId ?? order.loyaltyCustomerId;
  const guestCustomer =
    guestId === null
      ? null
      : await prisma.customer.findUnique({ where: { id: guestId }, select: { id: true, name: true, phone: true } });

  let suggestions: OrderGuestResponse['suggestions'] = [];
  if (order.tableId !== null) {
    const since = new Date(Math.max(Date.now() - SUGGESTION_WINDOW_MS, order.createdAt.getTime() - 60 * 60 * 1000));
    const checkIns = await prisma.guestCheckIn.findMany({
      where: { restaurantId, tableId: order.tableId, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { id: true, name: true, phoneKey: true, phone: true, isActive: true } } },
    });
    const seen = new Set<string>(guestId === null ? [] : [guestId]);
    suggestions = checkIns
      .filter((row) => row.customer.isActive && !seen.has(row.customerId) && seen.add(row.customerId))
      .map((row) => {
        const digits = row.customer.phoneKey ?? row.customer.phone?.replace(/\D/g, '') ?? '';
        return {
          checkInId: row.id,
          customerId: row.customerId,
          name: row.customer.name,
          phoneHint: digits.length >= 3 ? `•••${digits.slice(-3)}` : null,
          minutesAgo: Math.max(0, Math.round((Date.now() - row.createdAt.getTime()) / 60_000)),
        };
      });
  }

  const stats = guestCustomer === null ? null : (await loadVisitStats(prisma, restaurantId, [guestCustomer.id])).get(guestCustomer.id);
  return {
    ...(await orderOffers(prisma, restaurantId, order.id, guestCustomer?.id ?? null)),
    orderId: order.id,
    guest:
      guestCustomer === null
        ? null
        : { ...guestCustomer, visits: stats?.dates.length ?? 0, lastVisitDate: stats?.dates.at(-1) ?? null },
    suggestions,
  };
}

/**
 * Links (or unlinks) the guest an order is for. Not money: it changes no
 * total and does not bump the order's version, so a bill being paid at the
 * same moment is never refused for it. Allowed after payment too, for the
 * cashier who remembers once the guest has left.
 */
export async function setOrderGuest(
  prisma: Db,
  restaurantId: string,
  orderId: string,
  rawInput: unknown,
): Promise<OrderGuestResponse> {
  const input = setOrderGuestSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, restaurantId }, select: { id: true, status: true } });
    if (order === null) throw new ApiError(404, 'ORDER_NOT_FOUND', 'That order does not exist.');
    if (order.status === 'VOID') throw new ApiError(409, 'ORDER_VOID', 'This order was voided.');
    if ((await tx.guestOfferRedemption.count({ where: { orderId } })) > 0) {
      throw new ApiError(409, 'GUEST_OFFER_PRESENT', 'Remove the guest offer from this bill before changing the guest.');
    }
    if (input.customerId !== null) {
      const customer = await tx.customer.findFirst({
        where: { id: input.customerId, restaurantId, isActive: true },
        select: { id: true },
      });
      if (customer === null) throw new ApiError(404, 'GUEST_NOT_FOUND', 'Choose a guest from this restaurant.');
    }
    await tx.order.update({ where: { id: order.id }, data: { guestCustomerId: input.customerId } });
  });
  return getOrderGuest(prisma, restaurantId, orderId);
}
