/** Guest CRM: QR sign-up, privacy, check-ins, visits, birthdays, WhatsApp messages and the Pro wall. */
import assert from 'node:assert/strict';
import {
  normalizeNepaliMobile,
  renderGuestMessage,
  whatsappLink,
  type GuestCampaignDetail,
  type GuestCampaignListResponse,
  type GuestDetailResponse,
  type GuestListResponse,
  type GuestLookupResponse,
  type GuestMessageDto,
  type GuestSettingsDto,
  type GuestSignupResponse,
  type GuestTablesResponse,
  type InvoiceDto,
  type LoginResponse,
  type OrderGuestResponse,
  type OrderResponse,
  type PreBillDto,
  type PublicGuestInfoResponse,
} from '@nayaro/shared';
import { startNayaroServer, stopNayaroServer } from '../src/server';
import { hashPassword } from '../src/modules/auth/password';
import { addDays, birthdayInOfferWindow, isMissing, isRegular, nextBirthday } from '../src/modules/guests/guests.core';
import { fromBikramSambat, toBikramSambat } from '../src/utils/nepaliCalendar';
import { createTestDatabase } from './testDatabase';

const databaseUrl = await createTestDatabase();
let handle: Awaited<ReturnType<typeof startNayaroServer>> | undefined;
let checks = 0;
const PASSWORD = 'guests-test-password';

async function call<T>(method: string, path: string, status: number, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(`${handle!.baseUrl}${path}`, {
    method,
    headers: {
      Connection: 'close',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result: unknown = await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
  checks++;
  return result as T;
}

const login = async (workspace: string, username: string) =>
  (await call<LoginResponse>('POST', '/auth/login', 200, undefined, { workspace, username, password: PASSWORD })).token;

try {
  // --- pure rules -------------------------------------------------------------
  assert.equal(normalizeNepaliMobile('+977 984-1234567'), '9841234567');
  assert.equal(normalizeNepaliMobile('9661234567'), null, 'not a mobile prefix');
  assert.equal(normalizeNepaliMobile('977 9741234567'), '9741234567', 'NTC 97x with country code');
  assert.equal(normalizeNepaliMobile('01-5555555'), null, 'landline');
  assert.match(whatsappLink('9841234567', 'Hi & bye'), /^https:\/\/wa\.me\/9779841234567\?text=Hi%20%26%20bye$/);
  const rendered = renderGuestMessage('Happy birthday {name}! See you at {restaurant}.', 'Sita Sharma', {
    restaurantName: 'Himalayan Kitchen',
    address: 'Jhamsikhel, Lalitpur',
    mapUrl: 'https://maps.google.com/?q=27.6,85.3',
  });
  assert.ok(rendered.startsWith('Happy birthday Sita! See you at Himalayan Kitchen.'));
  assert.ok(rendered.endsWith('— Himalayan Kitchen\n📍 Jhamsikhel, Lalitpur\nhttps://maps.google.com/?q=27.6,85.3'));
  assert.equal(nextBirthday('2000-02-29', 'AD', '2026-12-27')?.nextDate, '2027-02-28', 'leap-day birthday in a common year');
  assert.equal(nextBirthday('1990-12-27', 'AD', '2026-12-27')?.inDays, 0, 'birthday today');
  assert.equal(nextBirthday('1990-12-26', 'AD', '2026-12-27')?.nextDate, '2027-12-26', 'passed this year: next year');
  // 12 Poush is 27 Dec in 2026 but a different Gregorian day in 2027: BS birthdays are recomputed yearly.
  const poush12 = nextBirthday(fromBikramSambat(2050, 9, 12), 'BS', '2026-12-28');
  assert.equal(poush12?.nextDate, fromBikramSambat(2084, 9, 12));
  assert.equal(poush12?.label, '12 Poush (BS)');
  assert.equal(isMissing(3, 30, 7), true, 'weekly guest gone a month');
  assert.equal(isMissing(3, 10, 7), false, 'not yet twice the usual gap and two weeks');
  assert.equal(isMissing(1, 31, null), true, 'one-time guest a month on');
  assert.equal(isMissing(5, 400, 7), false, 'after a year: gone, not missed');
  checks += 14;

  handle = await startNayaroServer({
    allowDirectRegistration: true,
    host: '127.0.0.1',
    port: 0,
    databaseUrl,
    silent: true,
    apiRequestsPerMinute: 100_000,
  });
  const prisma = handle.prisma;

  const register = async (workspace: string) =>
    (
      await call<{ restaurantId: string }>('POST', '/tenants/register', 201, undefined, {
        restaurant: { slug: workspace, name: workspace === 'himalayan' ? 'Himalayan Kitchen' : workspace },
        owner: { name: 'Owner', username: 'owner', password: PASSWORD },
      })
    ).restaurantId;
  const restaurantId = await register('himalayan');
  const owner = await login('himalayan', 'owner');
  for (const [username, role] of [
    ['cashier', 'CASHIER'],
    ['waiter', 'WAITER'],
  ] as const) {
    await prisma.staff.create({
      data: { restaurantId, name: username, username, passwordHash: await hashPassword(PASSWORD), role },
    });
  }
  const cashier = await login('himalayan', 'cashier');
  const waiter = await login('himalayan', 'waiter');
  const area = await prisma.restaurantArea.create({ data: { restaurantId, name: 'Main Hall' } });
  const table = await prisma.restaurantTable.create({ data: { restaurantId, areaId: area.id, name: 'T5' } });
  const category = await prisma.menuCategory.create({ data: { restaurantId, name: 'Food' } });
  const momo = await prisma.menuItem.create({
    data: { restaurantId, categoryId: category.id, name: 'Momo', pricePaisa: 25000 },
  });

  // --- off until the owner turns it on ------------------------------------------
  await call('GET', '/public/guest?workspace=himalayan', 404);
  await call('GET', '/public/guest?workspace=nobody-here', 404);
  let settings = await call<GuestSettingsDto>('GET', '/guests/settings', 200, owner);
  assert.equal(settings.signupEnabled, false);
  assert.match(settings.footer.mapUrl, /^https:\/\/maps\.google\.com\/\?q=/);
  await call('PATCH', '/guests/settings', 403, cashier, { expectedVersion: 0, signupEnabled: true });
  settings = await call<GuestSettingsDto>('PATCH', '/guests/settings', 200, owner, {
    expectedVersion: 0,
    signupEnabled: true,
    bannerTitle: '10% off your next visit 🎁',
    bannerBody: 'Join and we’ll send birthday treats on WhatsApp.',
  });
  assert.equal(settings.version, 1);
  await call('PATCH', '/guests/settings', 409, owner, { expectedVersion: 0, bannerTitle: 'Stale' });

  // --- the table QR code -----------------------------------------------------------
  await call('GET', '/guests/tables', 403, cashier);
  const tables = await call<GuestTablesResponse>('GET', '/guests/tables', 200, owner);
  assert.equal(tables.workspace, 'himalayan');
  const qr = tables.tables.find((row) => row.name === 'T5')!;
  assert.equal(qr.areaName, 'Main Hall');
  let info = await call<PublicGuestInfoResponse>('GET', `/public/guest?workspace=himalayan&table=${qr.qrToken}`, 200);
  assert.deepEqual(info, {
    restaurantName: 'Himalayan Kitchen',
    bannerTitle: '10% off your next visit 🎁',
    bannerBody: 'Join and we’ll send birthday treats on WhatsApp.',
    table: { name: 'T5' },
  });
  info = await call<PublicGuestInfoResponse>('GET', '/public/guest?workspace=himalayan&table=00000000-0000-0000-0000-000000000000', 200);
  assert.equal(info.table, null, 'an unknown table code is just the menu');

  // --- sign-up ---------------------------------------------------------------------
  const today = toBikramSambat(new Date().toISOString().slice(0, 10));
  const signup = {
    workspace: 'himalayan',
    table: qr.qrToken,
    name: 'Sita Sharma',
    phone: '+977 980-0000001',
    // Born on today's BS day and month: the birthday is today.
    birthday: { calendar: 'BS', year: 2055, month: today.month, day: Math.min(today.day, 29) },
    celebrates: 'BS',
    gender: 'FEMALE',
    marketingOptIn: true,
  };
  await call('POST', '/public/guest/signup', 400, undefined, { ...signup, phone: '01-5555555' });
  await call('POST', '/public/guest/signup', 400, undefined, { ...signup, birthday: { calendar: 'AD', year: 2001, month: 2, day: 30 } });
  await call('POST', '/public/guest/signup', 400, undefined, { ...signup, birthday: { calendar: 'AD', year: 2090, month: 1, day: 1 } });
  await call('POST', '/public/guest/signup', 400, undefined, { ...signup, name: ' ' });
  const sita = await call<GuestSignupResponse>('POST', '/public/guest/signup', 201, undefined, signup);
  assert.match(sita.deviceToken, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual({ ...sita, deviceToken: '' }, { deviceToken: '', firstName: 'Sita', checkedIn: true, tableName: 'T5' });
  const sitaRow = await prisma.customer.findFirstOrThrow({ where: { restaurantId, phoneKey: '9800000001' } });
  assert.equal(sitaRow.name, 'Sita Sharma');
  assert.equal(sitaRow.phone, '980-0000001');
  assert.equal(sitaRow.source, 'QR');
  assert.equal(sitaRow.birthdayCalendar, 'BS');
  assert.ok(sitaRow.marketingOptIn && sitaRow.marketingOptInAt !== null);

  // Someone types Sita's number: same answer as for a new guest, nothing overwritten, nothing revealed.
  const stranger = await call<GuestSignupResponse>('POST', '/public/guest/signup', 201, undefined, {
    workspace: 'himalayan',
    name: 'Somebody Else',
    phone: '9800000001',
    birthday: { calendar: 'AD', year: 1980, month: 1, day: 1 },
    celebrates: 'AD',
    gender: 'MALE',
    marketingOptIn: false,
  });
  assert.equal(stranger.firstName, 'Somebody', 'greets with the typed name, never the stored one');
  assert.equal(stranger.checkedIn, false);
  const afterStranger = await prisma.customer.findUniqueOrThrow({ where: { id: sitaRow.id } });
  assert.equal(afterStranger.name, 'Sita Sharma');
  assert.equal(afterStranger.dateOfBirth, sitaRow.dateOfBirth);
  assert.equal(afterStranger.gender, 'FEMALE');
  assert.equal(afterStranger.marketingOptIn, true, 'consent is never withdrawn by someone else');
  assert.equal(await prisma.customer.count({ where: { restaurantId, phoneKey: '9800000001' } }), 1);
  assert.equal(
    (await call<{ firstName: string }>('GET', `/public/guest/me?workspace=himalayan&token=${stranger.deviceToken}`, 200)).firstName,
    'Somebody',
  );
  assert.equal(
    (await call<{ firstName: string }>('GET', `/public/guest/me?workspace=himalayan&token=${sita.deviceToken}`, 200)).firstName,
    'Sita',
  );
  await call('GET', `/public/guest/me?workspace=himalayan&token=${'x'.repeat(43)}`, 404);
  await call('GET', '/public/guest/me?workspace=himalayan&token=short', 404);

  // --- check-in: one per table visit ------------------------------------------------
  const checkIns = () => prisma.guestCheckIn.count({ where: { customerId: sitaRow.id, tableId: table.id } });
  const before = await checkIns();
  await call('POST', '/public/guest/checkin', 201, undefined, { workspace: 'himalayan', token: sita.deviceToken, table: qr.qrToken });
  assert.equal(await checkIns(), before, 'a repeat check-in within two hours is the same visit');
  await call('POST', '/public/guest/checkin', 404, undefined, {
    workspace: 'himalayan',
    token: sita.deviceToken,
    table: '00000000-0000-0000-0000-000000000000',
  });

  // --- at billing: the check-in is a suggestion, the cashier links -----------------
  let { order } = await call<OrderResponse>('POST', '/orders/items', 201, cashier, {
    target: { kind: 'TABLE', tableId: table.id },
    menuItemId: momo.id,
    quantity: 2,
  });
  await call('GET', `/orders/${order.id}/guest`, 403, waiter);
  let orderGuest = await call<OrderGuestResponse>('GET', `/orders/${order.id}/guest`, 200, cashier);
  assert.equal(orderGuest.guest, null);
  assert.deepEqual(
    orderGuest.suggestions.map((row) => [row.customerId, row.name, row.phoneHint]),
    [[sitaRow.id, 'Sita Sharma', '•••001']],
  );
  await call('POST', `/orders/${order.id}/guest`, 404, cashier, { customerId: 'nobody' });
  orderGuest = await call<OrderGuestResponse>('POST', `/orders/${order.id}/guest`, 200, cashier, { customerId: sitaRow.id });
  assert.equal(orderGuest.guest?.id, sitaRow.id);
  assert.equal(orderGuest.suggestions.length, 0, 'the linked guest is no longer suggested');
  const versionBefore = (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).version;
  assert.equal(versionBefore, order.version, 'linking a guest does not touch the order version');

  ({ order } = await call<OrderResponse>('POST', `/orders/${order.id}/send-kot`, 201, cashier, { expectedVersion: order.version }));
  const { invoice } = await call<{ invoice: InvoiceDto }>('POST', `/orders/${order.id}/invoice`, 201, cashier, {
    expectedVersion: order.version,
  });
  await call('POST', '/shifts', 201, cashier, { openingFloatPaisa: 5000 });
  await call('POST', `/invoices/${invoice.id}/payments`, 201, cashier, {
    expectedOrderVersion: invoice.orderVersion,
    method: 'CASH',
    amountPaisa: invoice.grandTotalPaisa,
    tenderedPaisa: invoice.grandTotalPaisa,
  });

  // --- visits and segments ------------------------------------------------------------
  let list = await call<GuestListResponse>('GET', '/guests?segment=today', 200, owner);
  await call('GET', '/guests', 403, cashier);
  const businessToday = list.today;
  assert.equal(list.counts.today, 1);
  assert.equal(list.rows[0]!.id, sitaRow.id);
  assert.equal(list.rows[0]!.visits, 1);
  assert.equal(list.rows[0]!.spentPaisa, invoice.grandTotalPaisa);
  assert.equal(list.rows[0]!.whatsappPhone, '9800000001');

  // The cashier adds a guest who did not scan; the same number again is the same guest.
  const ram = await call<{ id: string; created: boolean }>('POST', '/guests', 201, cashier, { name: 'Ram Thapa', phone: '9811111111' });
  const again = await call<{ id: string; created: boolean }>('POST', '/guests', 200, cashier, { name: 'Ram T', phone: '+977-9811111111' });
  assert.equal(again.id, ram.id);
  assert.equal(again.created, false);
  await call('POST', '/guests', 400, cashier, { name: 'Ram', phone: '12345' });
  await call('POST', '/guests', 403, waiter, { name: 'Ram', phone: '9811111112' });

  let orderNumber = 1000;
  const ownerStaff = await prisma.staff.findFirstOrThrow({ where: { restaurantId, username: 'owner' } });
  const visit = (customerId: string, daysAgo: number) =>
    prisma.order.create({
      data: {
        restaurantId,
        orderNumber: orderNumber++,
        type: 'TAKEAWAY',
        status: 'PAID',
        closedAt: new Date(),
        openedByStaffId: ownerStaff.id,
        businessDate: addDays(businessToday, -daysAgo),
        guestCustomerId: customerId,
      },
    });
  // Sita: weekly, and three visits in the last 30 days. Ram: every ten days, gone fifty.
  for (const daysAgo of [40, 33, 26, 10]) await visit(sitaRow.id, daysAgo);
  await visit(sitaRow.id, 10); // a second bill the same day is the same visit
  for (const daysAgo of [60, 50]) await visit(ram.id, daysAgo);

  list = await call<GuestListResponse>('GET', '/guests?segment=all', 200, owner);
  const sitaGuest = list.rows.find((row) => row.id === sitaRow.id)!;
  const ramGuest = list.rows.find((row) => row.id === ram.id)!;
  assert.equal(sitaGuest.visits, 5, 'one visit per business date');
  assert.equal(sitaGuest.visitsLast30Days, 3);
  assert.equal(sitaGuest.daysSinceLastVisit, 0);
  assert.equal(sitaGuest.usualGapDays, 9, 'median of 7, 7, 10 and 16 days');
  assert.equal(ramGuest.visits, 2);
  assert.equal(ramGuest.daysSinceLastVisit, 50);
  assert.equal(ramGuest.marketingOptIn, false);
  assert.equal(ramGuest.source, 'STAFF');
  assert.deepEqual(
    (await call<GuestListResponse>('GET', '/guests?segment=missing', 200, owner)).rows.map((row) => row.id),
    [ram.id],
  );
  assert.deepEqual(
    (await call<GuestListResponse>('GET', '/guests?segment=regulars', 200, owner)).rows.map((row) => row.id),
    [sitaRow.id],
  );
  const birthdays = await call<GuestListResponse>('GET', '/guests?segment=birthdays', 200, owner);
  assert.equal(birthdays.rows[0]?.id, sitaRow.id);
  assert.equal(birthdays.rows[0]?.birthday?.calendar, 'BS');
  assert.match(birthdays.rows[0]?.birthday?.label ?? '', /\(BS\)$/);
  assert.ok((birthdays.rows[0]?.birthday?.inDays ?? 99) <= 1, 'born on today’s BS date');
  assert.deepEqual(
    (await call<GuestListResponse>('GET', '/guests?segment=all&q=981111', 200, owner)).rows.map((row) => row.id),
    [ram.id],
  );
  assert.deepEqual(
    (await call<GuestListResponse>('GET', '/guests?segment=all&q=sita', 200, owner)).rows.map((row) => row.id),
    [sitaRow.id],
  );
  await call('GET', '/guests?segment=everyone', 400, owner);

  // --- cashier lookup ----------------------------------------------------------------------
  assert.deepEqual(
    (await call<GuestLookupResponse>('GET', '/guests/lookup?q=0000001', 200, cashier)).matches.map((row) => [row.id, row.visits]),
    [[sitaRow.id, 5]],
  );
  assert.deepEqual(
    (await call<GuestLookupResponse>('GET', '/guests/lookup?q=RAM', 200, cashier)).matches.map((row) => row.id),
    [ram.id],
  );
  await call('GET', '/guests/lookup?q=a', 400, cashier);
  await call('GET', '/guests/lookup?q=ram', 403, waiter);

  // --- WhatsApp messages: consent first ------------------------------------------------------
  const body = renderGuestMessage(settings.templates.BIRTHDAY, 'Sita Sharma', settings.footer);
  const sent = await call<GuestMessageDto>('POST', `/guests/${sitaRow.id}/messages`, 201, owner, { kind: 'BIRTHDAY', body });
  assert.equal(sent.kind, 'BIRTHDAY');
  assert.equal(sent.staffName, 'Owner');
  await call('POST', `/guests/${ram.id}/messages`, 409, owner, { kind: 'MISS_YOU', body: 'Come back!' });
  await call('POST', `/guests/${ram.id}/messages`, 201, owner, { kind: 'THANKS', body: 'Thanks for coming!' });
  await call('POST', `/guests/${sitaRow.id}/messages`, 403, cashier, { kind: 'THANKS', body: 'Hi' });
  await call('POST', `/guests/${sitaRow.id}/messages`, 400, owner, { kind: 'SPAM', body: 'Hi' });
  list = await call<GuestListResponse>('GET', '/guests?segment=all', 200, owner);
  assert.equal(list.rows.find((row) => row.id === sitaRow.id)!.lastMessage?.kind, 'BIRTHDAY');
  const detail = await call<GuestDetailResponse>('GET', `/guests/${sitaRow.id}`, 200, owner);
  assert.equal(detail.guest.birthdayCalendar, 'BS');
  assert.equal(detail.visits[0]!.businessDate, businessToday, 'newest visit first');
  assert.equal(detail.visits[0]!.spentPaisa, invoice.grandTotalPaisa);
  assert.equal(detail.messages.length, 1);
  assert.ok(detail.messages[0]!.body.includes(settings.footer.mapUrl), 'the footer carries the location');

  // --- templates: the owner's words, or the built-in ones ------------------------------------
  settings = await call<GuestSettingsDto>('PATCH', '/guests/settings', 200, owner, {
    expectedVersion: settings.version,
    templates: { BIRTHDAY: 'Happy birthday {name}! 15% off this week 🎂' },
  });
  assert.equal(settings.templates.BIRTHDAY, 'Happy birthday {name}! 15% off this week 🎂');
  assert.deepEqual(settings.customised, ['BIRTHDAY']);
  settings = await call<GuestSettingsDto>('PATCH', '/guests/settings', 200, owner, {
    expectedVersion: settings.version,
    templates: { BIRTHDAY: null },
  });
  assert.deepEqual(settings.customised, []);
  await call('PATCH', '/guests/settings', 400, owner, { expectedVersion: settings.version, templates: { BIRTHDAY: '' } });

  // --- a leaked QR code is reissued ------------------------------------------------------------
  const reissued = await call<GuestTablesResponse>('POST', `/guests/tables/${table.id}/reissue`, 200, owner);
  const newToken = reissued.tables.find((row) => row.id === table.id)!.qrToken;
  assert.notEqual(newToken, qr.qrToken);
  assert.equal(
    (await call<PublicGuestInfoResponse>('GET', `/public/guest?workspace=himalayan&table=${qr.qrToken}`, 200)).table,
    null,
  );
  await call('POST', '/public/guest/checkin', 404, undefined, { workspace: 'himalayan', token: sita.deviceToken, table: qr.qrToken });
  await call('POST', '/public/guest/checkin', 201, undefined, { workspace: 'himalayan', token: sita.deviceToken, table: newToken });

  // --- part B: the rules, directly ------------------------------------------------------------------
  assert.equal(isRegular(['2026-12-01', '2026-12-10', '2026-12-20'], '2026-12-27', { visits: 3, windowDays: 30 }), true);
  assert.equal(isRegular(['2026-11-20', '2026-12-10', '2026-12-20'], '2026-12-27', { visits: 3, windowDays: 30 }), false, '37 days ago is outside 30');
  assert.equal(isRegular(['2026-12-21', '2026-12-26'], '2026-12-27', { visits: 2, windowDays: 7 }), true, 'six days ago is inside 7');
  assert.equal(birthdayInOfferWindow('1990-12-30', 'AD', '2026-12-27'), '2026-12-30', 'three days before');
  assert.equal(birthdayInOfferWindow('1990-12-20', 'AD', '2026-12-27'), '2026-12-20', 'seven days after');
  assert.equal(birthdayInOfferWindow('1990-12-19', 'AD', '2026-12-27'), null, 'eight days after');
  assert.equal(birthdayInOfferWindow('1990-01-02', 'AD', '2026-12-27'), '2027-01-02', 'across the new year');
  assert.equal(birthdayInOfferWindow(null, null, '2026-12-27'), null);
  checks += 8;

  // --- part B: guest offers at billing ---------------------------------------------------------------
  await call('PATCH', '/guests/settings', 400, owner, { expectedVersion: settings.version, offers: { regularVisits: 1 } });
  await call('PATCH', '/guests/settings', 400, owner, { expectedVersion: settings.version, offers: { welcomeOfferBp: 10001 } });
  settings = await call<GuestSettingsDto>('PATCH', '/guests/settings', 200, owner, {
    expectedVersion: settings.version,
    offers: { welcomeOfferBp: 1000, birthdayOfferBp: 1500, regularOfferBp: 500 },
  });
  assert.deepEqual(settings.offers, { welcomeOfferBp: 1000, birthdayOfferBp: 1500, regularOfferBp: 500, regularVisits: 3, regularWindowDays: 30 });

  const openOrder = async (customerId: string | null) => {
    const created = await call<OrderResponse>('POST', '/orders/items', 201, cashier, {
      target: { kind: 'TAKEAWAY' },
      menuItemId: momo.id,
      quantity: 2,
    });
    const sent = await call<OrderResponse>('POST', `/orders/${created.order.id}/send-kot`, 201, cashier, {
      expectedVersion: created.order.version,
    });
    if (customerId !== null) await call('POST', `/orders/${sent.order.id}/guest`, 200, cashier, { customerId });
    return sent.order.id;
  };
  const preBill = async (orderId: string) =>
    (await call<{ preBill: PreBillDto }>('GET', `/orders/${orderId}/billing`, 200, cashier)).preBill;
  const offerOf = (response: OrderGuestResponse, kind: string) => response.offers.find((row) => row.kind === kind)!;

  const noGuest = await openOrder(null);
  await call('POST', `/orders/${noGuest}/guest/offer`, 409, cashier, { kind: 'WELCOME' });

  const first = await openOrder(sitaRow.id);
  let offers = await call<OrderGuestResponse>('GET', `/orders/${first}/guest`, 200, cashier);
  assert.equal(offerOf(offers, 'WELCOME').available, false, 'she joined today: the welcome offer is for her next visit');
  assert.equal(offerOf(offers, 'REGULAR').available, false, 'two earlier visits in 30 days is not yet a regular');
  assert.equal(offerOf(offers, 'BIRTHDAY').note, 'Birthday today! 🎂', 'she signed up with today as her BS birthday');
  await call('POST', `/orders/${first}/guest/offer`, 409, cashier, { kind: 'WELCOME' });

  // She joined two days ago, and her birthday is in three days.
  await prisma.guestDevice.updateMany({ where: { customerId: sitaRow.id }, data: { createdAt: new Date(Date.now() - 2 * 86_400_000) } });
  const birthday = addDays(businessToday, 3);
  await prisma.customer.update({ where: { id: sitaRow.id }, data: { dateOfBirth: `1995${birthday.slice(4)}`, birthdayCalendar: 'AD' } });
  offers = await call<OrderGuestResponse>('GET', `/orders/${first}/guest`, 200, cashier);
  assert.equal(offerOf(offers, 'WELCOME').available, true);
  assert.equal(offerOf(offers, 'BIRTHDAY').available, true);
  assert.equal(offerOf(offers, 'BIRTHDAY').note, 'Birthday in 3 days.');

  await call('POST', `/orders/${first}/guest/offer`, 403, waiter, { kind: 'WELCOME' });
  const versionBeforeOffer = (await preBill(first)).orderVersion;
  offers = await call<OrderGuestResponse>('POST', `/orders/${first}/guest/offer`, 200, cashier, { kind: 'WELCOME' });
  assert.deepEqual(offers.appliedOffer, { kind: 'WELCOME', discountBp: 1000 });
  let bill = await preBill(first);
  assert.equal(bill.discount.type, 'PERCENT');
  assert.equal(bill.discount.amountPaisa, 5000, '10% off Rs 500');
  assert.equal(bill.orderVersion, versionBeforeOffer + 1, 'a stale pre-bill on another till is refused');
  await call('POST', `/orders/${first}/guest/offer`, 409, cashier, { kind: 'BIRTHDAY' });
  await call('POST', `/orders/${first}/guest`, 409, cashier, { customerId: ram.id });

  // Taking it off gives the welcome offer back.
  offers = await call<OrderGuestResponse>('DELETE', `/orders/${first}/guest/offer`, 200, cashier);
  assert.equal(offers.appliedOffer, null);
  assert.equal((await preBill(first)).discount.amountPaisa, 0);
  assert.equal(offerOf(offers, 'WELCOME').available, true);
  await call('DELETE', `/orders/${first}/guest/offer`, 404, cashier);

  // The birthday treat, billed and paid: once per birthday.
  await call('POST', `/orders/${first}/guest/offer`, 200, cashier, { kind: 'BIRTHDAY' });
  bill = await preBill(first);
  assert.equal(bill.discount.amountPaisa, 7500, '15% off Rs 500');
  const birthdayBill = await call<{ invoice: InvoiceDto }>('POST', `/orders/${first}/invoice`, 201, cashier, { expectedVersion: bill.orderVersion });
  assert.equal(birthdayBill.invoice.discount.amountPaisa, 7500);
  await call('DELETE', `/orders/${first}/guest/offer`, 409, cashier);

  const second = await openOrder(sitaRow.id);
  offers = await call<OrderGuestResponse>('GET', `/orders/${second}/guest`, 200, cashier);
  assert.equal(offerOf(offers, 'BIRTHDAY').available, false);
  assert.equal(offerOf(offers, 'BIRTHDAY').note, 'Already used for this birthday.');
  assert.equal(offerOf(offers, 'WELCOME').available, true, 'the welcome offer was never used');

  // Two tills, one welcome offer: exactly one bill gets it.
  const third = await openOrder(sitaRow.id);
  const raced = await Promise.all(
    [second, third].map((orderId) =>
      fetch(`${handle!.baseUrl}/orders/${orderId}/guest/offer`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cashier}` },
        body: JSON.stringify({ kind: 'WELCOME' }),
      }).then((response) => response.status),
    ),
  );
  assert.deepEqual([...raced].sort(), [200, 409], `one welcome offer per guest, got ${raced.join(',')}`);
  assert.equal(await prisma.guestOfferRedemption.count({ where: { customerId: sitaRow.id, kind: 'WELCOME' } }), 1);

  // A regular after one more visit; a manager's discount replaces the offer.
  await visit(sitaRow.id, 5);
  const fourth = await openOrder(sitaRow.id);
  offers = await call<OrderGuestResponse>('GET', `/orders/${fourth}/guest`, 200, cashier);
  assert.equal(offerOf(offers, 'REGULAR').available, true);
  await call('POST', `/orders/${fourth}/guest/offer`, 200, cashier, { kind: 'REGULAR' });
  assert.equal((await preBill(fourth)).discount.amountPaisa, 2500, '5% off Rs 500');
  await call('PATCH', `/orders/${fourth}/discount`, 200, owner, {
    expectedVersion: (await preBill(fourth)).orderVersion,
    discountType: 'FIXED',
    discountValue: 1000,
  });
  assert.equal(await prisma.guestOfferRedemption.count({ where: { orderId: fourth } }), 0);
  await call('POST', `/orders/${fourth}/guest/offer`, 409, cashier, { kind: 'REGULAR' });

  // An owner who switches an offer off: it is no longer listed.
  settings = await call<GuestSettingsDto>('PATCH', '/guests/settings', 200, owner, {
    expectedVersion: settings.version,
    offers: { regularOfferBp: 0, regularVisits: 2, regularWindowDays: 61 },
  });
  offers = await call<OrderGuestResponse>('GET', `/orders/${noGuest}/guest`, 200, cashier);
  assert.equal(offers.offers.length, 0, 'no guest, no offers');
  offers = await call<OrderGuestResponse>('GET', `/orders/${fourth}/guest`, 200, cashier);
  assert.equal(offers.offers.some((row) => row.kind === 'REGULAR'), false);
  assert.ok(
    (await call<GuestListResponse>('GET', '/guests?segment=regulars', 200, owner)).rows.some((row) => row.id === ram.id),
    'Ram: visits 60 and 50 days ago are 2 in 61 days under the new rule',
  );
  checks += 40;

  // --- part B: campaigns ------------------------------------------------------------------------------
  await call('GET', '/guests/campaigns', 403, cashier);
  const reachable = await prisma.customer.count({ where: { restaurantId, isActive: true, marketingOptIn: true, phoneKey: { not: null } } });
  let campaignList = await call<GuestCampaignListResponse>('GET', '/guests/campaigns', 200, owner);
  assert.equal(campaignList.reachable, reachable);
  assert.equal(campaignList.campaigns.length, 0);
  await call('POST', '/guests/campaigns', 400, owner, { kind: 'THANKS', template: 'Hi {name}' });
  await call('POST', '/guests/campaigns', 400, owner, { kind: 'DASHAIN', template: '' });
  const dashain = await call<GuestCampaignDetail>('POST', '/guests/campaigns', 201, owner, {
    kind: 'DASHAIN',
    template: 'Dashain ko subhakamana, {name}! 🪁',
  });
  assert.equal(dashain.recipients.length, reachable);
  assert.ok(dashain.recipients.every((row) => row.sentAt === null));
  assert.ok(dashain.recipients.some((row) => row.customerId === sitaRow.id));
  assert.ok(!dashain.recipients.some((row) => row.customerId === ram.id), 'Ram did not agree to offers');
  await call('POST', `/guests/campaigns/${dashain.campaign.id}/messages`, 409, owner, { customerId: ram.id, body: 'Hi Ram' });
  await call('POST', `/guests/campaigns/${dashain.campaign.id}/messages`, 201, owner, { customerId: sitaRow.id, body: 'Dashain ko subhakamana, Sita! 🪁' });
  const afterSend = await call<GuestCampaignDetail>('GET', `/guests/campaigns/${dashain.campaign.id}`, 200, owner);
  assert.equal(afterSend.campaign.sent, 1);
  assert.notEqual(afterSend.recipients.find((row) => row.customerId === sitaRow.id)!.sentAt, null);
  assert.equal(afterSend.recipients.at(-1)!.customerId, sitaRow.id, 'done guests move to the end');
  campaignList = await call<GuestCampaignListResponse>('GET', '/guests/campaigns', 200, owner);
  assert.equal(campaignList.campaigns[0]!.sent, 1);
  const sitaDetail = await call<GuestDetailResponse>('GET', `/guests/${sitaRow.id}`, 200, owner);
  assert.equal(sitaDetail.messages[0]!.kind, 'DASHAIN', 'campaign messages show in the guest history');
  checks += 16;

  // --- tenant isolation ----------------------------------------------------------------------------
  await register('everest');
  const otherOwner = await login('everest', 'owner');
  await call('GET', `/guests/${sitaRow.id}`, 404, otherOwner);
  await call('POST', `/guests/${sitaRow.id}/messages`, 404, otherOwner, { kind: 'THANKS', body: 'Hi' });
  await call('POST', `/orders/${order.id}/guest`, 404, otherOwner, { customerId: null });
  assert.equal((await call<GuestListResponse>('GET', '/guests?segment=all', 200, otherOwner)).rows.length, 0);
  await call('GET', `/public/guest/me?workspace=everest&token=${sita.deviceToken}`, 404);
  await call('GET', `/guests/campaigns/${dashain.campaign.id}`, 404, otherOwner);
  await call('POST', `/guests/campaigns/${dashain.campaign.id}/messages`, 404, otherOwner, { customerId: sitaRow.id, body: 'x' });
  await call('POST', `/orders/${second}/guest/offer`, 404, otherOwner, { kind: 'WELCOME' });

  // --- Pro only ----------------------------------------------------------------------------------------
  await prisma.subscription.update({
    where: { restaurantId },
    data: { status: 'ACTIVE', planCode: 'STANDARD', trialEndsAt: null, currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000) },
  });
  await call('GET', `/public/guest?workspace=himalayan&table=${newToken}`, 404);
  await call('POST', '/public/guest/signup', 404, undefined, { ...signup, table: newToken });
  await call('PATCH', '/guests/settings', 403, owner, { expectedVersion: settings.version, signupEnabled: false });
  await call('POST', `/guests/${sitaRow.id}/messages`, 403, owner, { kind: 'THANKS', body: 'Hi' });
  await call('POST', `/orders/${order.id}/guest`, 403, cashier, { customerId: null });
  // History stays readable after a downgrade.
  await call('GET', '/guests?segment=all', 200, owner);

  console.log(`PASS: ${String(checks)} checks - QR sign-up, privacy, check-ins, visits, BS birthdays, WhatsApp consent, Pro wall and isolation.`);
} finally {
  if (handle) await stopNayaroServer(handle);
}
