import { createHash, randomBytes } from 'node:crypto';
import type { NayaroPrismaClient } from '@nayaro/database';
import {
  firstName,
  normalizeNepaliMobile,
  type GuestCheckInResponse,
  type GuestSignupResponse,
  type PublicGuestInfoResponse,
  type PublicGuestMeResponse,
} from '@nayaro/shared';
import { ApiError } from '../../utils/apiError';
import { fromBikramSambat, NepaliCalendarError } from '../../utils/nepaliCalendar';
import { publicFeatureAvailable } from '../subscription/subscription.service';
import { tenantBlock } from '../tenant/tenant.service';
import { formatMobile } from './guests.core';
import {
  guestCheckInSchema,
  guestInfoQuerySchema,
  guestMeQuerySchema,
  guestSignupSchema,
} from './guests.schema';

/**
 * The guest's side, reached from the table QR code with no staff session.
 *
 * Privacy rules, enforced here:
 *   - Nothing reveals whether a phone number is already known: sign-up answers
 *     the same way for a new and an existing guest.
 *   - Nothing returns a stored customer's name. "Welcome back" uses the name
 *     typed on that device, so holding someone's number teaches you nothing.
 *   - An existing guest's details are only filled in, never overwritten, so a
 *     stranger cannot rename someone else's record.
 */

type Db = NayaroPrismaClient;

const unavailable = (): ApiError =>
  new ApiError(404, 'GUESTS_UNAVAILABLE', 'Guest sign-up is not available here. Please ask a member of staff.');

/** Repeated check-ins at the same table within this window are one check-in. */
const CHECK_IN_DEDUPE_MS = 2 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

async function openRestaurant(prisma: Db, workspace: string) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: workspace },
    select: { id: true, name: true, isActive: true, status: true, subscriptionEndsAt: true, guestSettings: true },
  });
  if (
    !restaurant ||
    tenantBlock(restaurant) !== null ||
    !restaurant.guestSettings?.signupEnabled ||
    !(await publicFeatureAvailable(prisma, restaurant.id, 'guests.marketing'))
  ) {
    throw unavailable();
  }
  return { ...restaurant, settings: restaurant.guestSettings };
}

async function tableFor(prisma: Db, restaurantId: string, token: string | undefined) {
  if (token === undefined) return null;
  return prisma.restaurantTable.findFirst({
    where: { restaurantId, qrToken: token, isActive: true },
    select: { id: true, name: true },
  });
}

export async function getPublicGuestInfo(prisma: Db, rawQuery: unknown): Promise<PublicGuestInfoResponse> {
  const query = guestInfoQuerySchema.safeParse(rawQuery);
  if (!query.success) throw unavailable();
  const restaurant = await openRestaurant(prisma, query.data.workspace);
  const table = await tableFor(prisma, restaurant.id, query.data.table);
  return {
    restaurantName: restaurant.name,
    bannerTitle: restaurant.settings.bannerTitle,
    bannerBody: restaurant.settings.bannerBody,
    table: table === null ? null : { name: table.name },
  };
}

function birthdayToGregorian(input: { calendar: 'AD' | 'BS'; year: number; month: number; day: number }): string {
  let date: string;
  if (input.calendar === 'BS') {
    try {
      date = fromBikramSambat(input.year, input.month, input.day);
    } catch (error: unknown) {
      if (error instanceof NepaliCalendarError) {
        throw new ApiError(400, 'INVALID_BIRTHDAY', 'That B.S. date does not exist. Check the day and month.');
      }
      throw error;
    }
  } else {
    date = `${String(input.year)}-${String(input.month).padStart(2, '0')}-${String(input.day).padStart(2, '0')}`;
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new ApiError(400, 'INVALID_BIRTHDAY', 'That date does not exist. Check the day and month.');
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  if (date >= today || date < '1900-01-01') {
    throw new ApiError(400, 'INVALID_BIRTHDAY', 'Enter your real date of birth.');
  }
  return date;
}

export async function signUpGuest(
  prisma: Db,
  rawInput: unknown,
): Promise<{ response: GuestSignupResponse; restaurantId: string }> {
  const input = guestSignupSchema.parse(rawInput);
  const phoneKey = normalizeNepaliMobile(input.phone);
  if (phoneKey === null) {
    throw new ApiError(400, 'INVALID_PHONE', 'Enter a Nepali mobile number, e.g. 98XXXXXXXX.');
  }
  const dateOfBirth = input.birthday ? birthdayToGregorian(input.birthday) : null;
  const restaurant = await openRestaurant(prisma, input.workspace);
  const table = await tableFor(prisma, restaurant.id, input.table);
  const deviceToken = randomBytes(32).toString('base64url');

  await prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({
      where: { restaurantId_phoneKey: { restaurantId: restaurant.id, phoneKey } },
    });
    const now = new Date();
    const customer =
      existing === null
        ? await tx.customer.create({
            data: {
              restaurantId: restaurant.id,
              name: input.name,
              phone: formatMobile(phoneKey),
              phoneKey,
              dateOfBirth,
              birthdayCalendar: dateOfBirth === null ? null : input.celebrates,
              gender: input.gender,
              marketingOptIn: input.marketingOptIn,
              marketingOptInAt: input.marketingOptIn ? now : null,
              source: 'QR',
            },
          })
        : await tx.customer.update({
            where: { id: existing.id },
            data: {
              // Fill in what is missing; never overwrite what the restaurant has.
              ...(existing.dateOfBirth === null && dateOfBirth !== null
                ? { dateOfBirth, birthdayCalendar: input.celebrates }
                : {}),
              ...(existing.gender === null ? { gender: input.gender } : {}),
              ...(input.marketingOptIn && !existing.marketingOptIn
                ? { marketingOptIn: true, marketingOptInAt: now }
                : {}),
              ...(existing.isActive ? {} : { isActive: true }),
            },
          });
    await tx.guestDevice.create({
      data: {
        restaurantId: restaurant.id,
        customerId: customer.id,
        tokenHash: hashToken(deviceToken),
        displayName: input.name,
      },
    });
    if (table !== null) {
      await tx.guestCheckIn.create({
        data: { restaurantId: restaurant.id, customerId: customer.id, tableId: table.id },
      });
    }
  });

  return {
    restaurantId: restaurant.id,
    response: {
      deviceToken,
      firstName: firstName(input.name),
      checkedIn: table !== null,
      tableName: table?.name ?? null,
    },
  };
}

async function deviceFor(prisma: Db, restaurantId: string, token: string) {
  const device = await prisma.guestDevice.findUnique({ where: { tokenHash: hashToken(token) } });
  if (device === null || device.restaurantId !== restaurantId) {
    throw new ApiError(404, 'GUEST_DEVICE_UNKNOWN', 'Please fill in the form again.');
  }
  return device;
}

export async function getPublicGuestMe(prisma: Db, rawQuery: unknown): Promise<PublicGuestMeResponse> {
  const query = guestMeQuerySchema.safeParse(rawQuery);
  if (!query.success) throw new ApiError(404, 'GUEST_DEVICE_UNKNOWN', 'Please fill in the form again.');
  const restaurant = await openRestaurant(prisma, query.data.workspace);
  const device = await deviceFor(prisma, restaurant.id, query.data.token);
  await prisma.guestDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  return { firstName: firstName(device.displayName) };
}

export async function checkInGuest(
  prisma: Db,
  rawInput: unknown,
): Promise<{ response: GuestCheckInResponse; restaurantId: string; tableId: string }> {
  const input = guestCheckInSchema.parse(rawInput);
  const restaurant = await openRestaurant(prisma, input.workspace);
  const device = await deviceFor(prisma, restaurant.id, input.token);
  const table = await tableFor(prisma, restaurant.id, input.table);
  if (table === null) {
    throw new ApiError(404, 'TABLE_UNKNOWN', 'This table code is not valid any more. Please ask a member of staff.');
  }
  await prisma.$transaction(async (tx) => {
    const recent = await tx.guestCheckIn.findFirst({
      where: {
        restaurantId: restaurant.id,
        customerId: device.customerId,
        tableId: table.id,
        createdAt: { gte: new Date(Date.now() - CHECK_IN_DEDUPE_MS) },
      },
      select: { id: true },
    });
    if (recent === null) {
      await tx.guestCheckIn.create({
        data: { restaurantId: restaurant.id, customerId: device.customerId, tableId: table.id },
      });
    }
    await tx.guestDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  });
  return {
    restaurantId: restaurant.id,
    tableId: table.id,
    response: { firstName: firstName(device.displayName), tableName: table.name },
  };
}
