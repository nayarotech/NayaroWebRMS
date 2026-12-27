import type { NayaroPrismaClient } from '@nayaro/database';
import {
  normalizeNepaliMobile,
  type BirthdayCalendar,
  type GuestBirthdayDto,
} from '@nayaro/shared';
import { resolveBusinessDate } from '../../utils/businessDate';
import {
  BIKRAM_SAMBAT_MONTHS,
  bikramSambatDaysInMonth,
  fromBikramSambat,
  toBikramSambat,
} from '../../utils/nepaliCalendar';

type Db = Pick<
  NayaroPrismaClient,
  'customer' | 'restaurantSettings' | '$queryRaw'
>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from one "YYYY-MM-DD" to another (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The restaurant's current business date. */
export async function guestToday(db: Db, restaurantId: string): Promise<string> {
  const settings = await db.restaurantSettings.findUnique({
    where: { restaurantId },
    select: { businessDayStartsAtMinutes: true, timezone: true },
  });
  return resolveBusinessDate(new Date(), settings?.businessDayStartsAtMinutes ?? 240, settings?.timezone);
}

/**
 * The 10-digit key for `phone` if no other customer of this restaurant holds
 * it; otherwise null, so an existing record is never stolen or merged by a
 * staff edit.
 */
export async function availablePhoneKey(
  db: Db,
  restaurantId: string,
  phone: string | null | undefined,
  exceptCustomerId?: string,
): Promise<string | null> {
  const key = phone ? normalizeNepaliMobile(phone) : null;
  if (key === null) return null;
  const holder = await db.customer.findUnique({
    where: { restaurantId_phoneKey: { restaurantId, phoneKey: key } },
    select: { id: true },
  });
  return holder === null || holder.id === exceptCustomerId ? key : null;
}

/** "9841234567" -> "984-1234567", readable on a bill and in a list. */
export function formatMobile(key: string): string {
  return `${key.slice(0, 3)}-${key.slice(3)}`;
}

const AD_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * The next time the guest celebrates, on or after `today`.
 *
 * A BS birthday is converted afresh every year: 12 Poush falls on a different
 * Gregorian date each year, so storing one Gregorian date would drift. A day
 * a month lacks in a given year (32 Ashadh, 29 February) falls on its last day.
 */
export function nextBirthday(
  dateOfBirth: string | null,
  calendar: string | null,
  today: string,
): GuestBirthdayDto | null {
  if (dateOfBirth === null) return null;
  const celebrates: BirthdayCalendar = calendar === 'BS' ? 'BS' : 'AD';
  try {
    let nextDate: string;
    let label: string;
    if (celebrates === 'BS') {
      const born = toBikramSambat(dateOfBirth);
      const thisYear = toBikramSambat(today).year;
      const onYear = (year: number): string =>
        fromBikramSambat(year, born.month, Math.min(born.day, bikramSambatDaysInMonth(year, born.month)));
      nextDate = onYear(thisYear);
      if (nextDate < today) nextDate = onYear(thisYear + 1);
      label = `${String(born.day)} ${BIKRAM_SAMBAT_MONTHS[born.month - 1] ?? ''} (BS)`;
    } else {
      const [, month, day] = dateOfBirth.split('-').map(Number) as [number, number, number];
      const thisYear = Number(today.slice(0, 4));
      const onYear = (year: number): string => {
        const d = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
        return `${String(year)}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      };
      nextDate = onYear(thisYear);
      if (nextDate < today) nextDate = onYear(thisYear + 1);
      label = `${String(day)} ${AD_MONTHS[month - 1] ?? ''}`;
    }
    return { nextDate, inDays: daysBetween(today, nextDate), calendar: celebrates, label };
  } catch {
    // Outside the calendar library's range: no reminder rather than a wrong one.
    return null;
  }
}

export interface VisitStats {
  /** Business dates with a paid order, ascending. */
  readonly dates: readonly string[];
  readonly spentPaisa: number;
  readonly spentByDate: ReadonlyMap<string, number>;
}

/**
 * Visits, read from paid orders: one visit per business date a paid order was
 * linked to the guest (Guest CRM link, else the loyalty customer). Derived on
 * read, so paying a bill writes nothing extra and the counts cannot drift.
 */
export async function loadVisitStats(
  db: Db,
  restaurantId: string,
  customerIds?: readonly string[],
): Promise<Map<string, VisitStats>> {
  const rows = customerIds
    ? await db.$queryRaw<{ cid: string; d: string; spent: bigint | number | null }[]>`
        SELECT COALESCE(o."guestCustomerId", o."loyaltyCustomerId") AS cid, o."businessDate" AS d,
               SUM(i."grandTotalPaisa") AS spent
        FROM "Order" o
        LEFT JOIN "Invoice" i ON i."orderId" = o."id" AND i."status" = 'ACTIVE'
        WHERE o."restaurantId" = ${restaurantId} AND o."status" = 'PAID'
          AND COALESCE(o."guestCustomerId", o."loyaltyCustomerId") = ANY(${[...customerIds]}::text[])
        GROUP BY 1, 2`
    : await db.$queryRaw<{ cid: string; d: string; spent: bigint | number | null }[]>`
        SELECT COALESCE(o."guestCustomerId", o."loyaltyCustomerId") AS cid, o."businessDate" AS d,
               SUM(i."grandTotalPaisa") AS spent
        FROM "Order" o
        LEFT JOIN "Invoice" i ON i."orderId" = o."id" AND i."status" = 'ACTIVE'
        WHERE o."restaurantId" = ${restaurantId} AND o."status" = 'PAID'
          AND COALESCE(o."guestCustomerId", o."loyaltyCustomerId") IS NOT NULL
        GROUP BY 1, 2`;

  const building = new Map<string, { dates: string[]; spentPaisa: number; spentByDate: Map<string, number> }>();
  for (const row of rows) {
    const entry = building.get(row.cid) ?? { dates: [], spentPaisa: 0, spentByDate: new Map<string, number>() };
    const spent = Number(row.spent ?? 0);
    entry.dates.push(row.d);
    entry.spentPaisa += spent;
    entry.spentByDate.set(row.d, spent);
    building.set(row.cid, entry);
  }
  for (const entry of building.values()) entry.dates.sort();
  return building;
}

/** Median gap in days between consecutive visits; null with fewer than two. */
export function usualGap(dates: readonly string[]): number | null {
  if (dates.length < 2) return null;
  const gaps: number[] = [];
  for (let index = 1; index < dates.length; index += 1) gaps.push(daysBetween(dates[index - 1]!, dates[index]!));
  gaps.sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  return gaps.length % 2 === 1 ? gaps[middle]! : Math.round((gaps[middle - 1]! + gaps[middle]!) / 2);
}

/**
 * "Missing you": a regular gone well past their usual rhythm (twice their
 * usual gap, and at least two weeks), or a one-time guest a month on. After a
 * year they are no longer missed, just gone.
 */
export function isMissing(visits: number, daysSince: number | null, gap: number | null): boolean {
  if (daysSince === null || daysSince > 365) return false;
  if (visits >= 2) return daysSince >= Math.max(14, 2 * (gap ?? 7));
  return visits === 1 && daysSince >= 30;
}

/** Who counts as a regular. Set by the owner; 3 visits in 30 days by default. */
export interface RegularRule {
  readonly visits: number;
  readonly windowDays: number;
}
export const DEFAULT_REGULAR_RULE: RegularRule = { visits: 3, windowDays: 30 };

/** Visits on or before today within the rule's window (today counts as day 0). */
export function isRegular(dates: readonly string[], today: string, rule: RegularRule): boolean {
  return dates.filter((date) => date <= today && daysBetween(date, today) < rule.windowDays).length >= rule.visits;
}

/** A birthday offer can be used this many days either side of the birthday. */
export const BIRTHDAY_OFFER_DAYS = 7;

/**
 * The birthday whose offer window contains `today`, as its Gregorian date
 * (which also keys "once a year"), or null outside every window.
 */
export function birthdayInOfferWindow(dateOfBirth: string | null, calendar: string | null, today: string): string | null {
  const next = nextBirthday(dateOfBirth, calendar, addDays(today, -BIRTHDAY_OFFER_DAYS));
  return next !== null && next.nextDate <= addDays(today, BIRTHDAY_OFFER_DAYS) ? next.nextDate : null;
}
/** Birthdays this many days ahead (today included) are listed. */
export const BIRTHDAY_WINDOW_DAYS = 7;
