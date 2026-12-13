/**
 * Subscriptions and entitlements, end to end:
 *   - plan inheritance, lifecycle derivation and allowed transitions (pure);
 *   - every new restaurant gets a full-access trial, regulated features stay off;
 *   - Starter/Standard/Pro enforced on the API, not just hidden in the UI;
 *   - history stays readable after a downgrade; usage limits;
 *   - expiry is read-only and never interrupts a payment already started;
 *   - plan choice during a trial keeps the trial; payments verified once;
 *   - concurrency, idempotency, isolation, operator-only console, IRD guard;
 *   - housekeeping sweep records each change once; recommendations.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { PlanCatalogue, PlatformTenantSubscription, SubscriptionDetail, SubscriptionSummary } from '@nayaro/shared';
import { startNayaroServer, stopNayaroServer, type NayaroServerHandle } from '../src/server';
import { createLogger } from '../src/utils/logger';
import { createTestDatabase } from './testDatabase';
import { canTransition, cumulativeFeatures, deriveStatus, resolveEntitlements, type PlanDefinition } from '../src/modules/subscription/entitlements';
import { upsertPlatformAdmin } from '../src/modules/platform/platform.auth';
import { createTenant, setTenantStatus } from '../src/modules/tenant/tenant.service';
import { hashPassword } from '../src/modules/auth/password';
import { addInterval, sweepSubscriptions, recommendPlan } from '../src/modules/subscription/subscription.service';

let handle: NayaroServerHandle | undefined;
let checks = 0;
const PASSWORD = 'correct-horse-battery';
const DAY = 24 * 60 * 60 * 1000;

interface Reply<T> {
  readonly status: number;
  readonly body: T;
}

async function call<T = unknown>(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; key?: string } = {},
): Promise<Reply<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.key) headers['Idempotency-Key'] = options.key;
  const response = await fetch(`${handle!.baseUrl}${path}`, {
    method,
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text.length > 0 ? JSON.parse(text) : null) as T };
}

function expect(reply: Reply<unknown>, status: number, label: string): void {
  checks += 1;
  assert.equal(reply.status, status, `${label}: ${JSON.stringify(reply.body)}`);
}
function code(reply: Reply<unknown>): string | undefined {
  return (reply.body as { error?: { code?: string } } | null)?.error?.code;
}
function ok(condition: boolean, label: string): void {
  checks += 1;
  assert.ok(condition, label);
}
const key = (): string => randomBytes(16).toString('hex');

// ---------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------

function verifyPureRules(): void {
  console.log('[rules] inheritance, lifecycle, transitions');
  ok(addInterval(new Date('2027-01-31T12:34:56Z'), 'MONTH').toISOString() === '2027-02-28T12:34:56.000Z', 'month-end renewal clamps to February without losing the UTC time');
  ok(addInterval(new Date('2028-01-31T12:34:56Z'), 'MONTH').toISOString() === '2028-02-29T12:34:56.000Z', 'monthly renewal respects leap years');
  ok(addInterval(new Date('2028-02-29T12:34:56Z'), 'YEAR').toISOString() === '2029-02-28T12:34:56.000Z', 'yearly renewal clamps leap day');
  const plans: PlanDefinition[] = [
    { code: 'STARTER', rank: 1, isActive: true, version: 1, ownFeatures: ['pos.orders', 'payments.cash'], limits: { 'staff.accounts': 5 } },
    { code: 'STANDARD', rank: 2, isActive: true, version: 1, ownFeatures: ['inventory'], limits: { 'staff.accounts': 15 } },
    { code: 'PRO', rank: 3, isActive: true, version: 1, ownFeatures: ['payroll', 'compliance.ird_einvoice'], limits: { 'staff.accounts': null } },
  ];
  const standard = cumulativeFeatures(plans, 'STANDARD');
  ok(standard.has('pos.orders') && standard.has('inventory') && !standard.has('payroll'), 'Standard inherits Starter, not Pro');
  ok(cumulativeFeatures(plans, 'PRO').size === 5, 'Pro inherits everything');

  const now = new Date('2026-12-20T06:00:00Z');
  const base = {
    planCode: null,
    trialStartedAt: new Date(now.getTime() - 15 * DAY),
    currentPeriodEnd: null,
    graceEndsAt: null,
    scheduledPlanCode: null,
    scheduledChangeAt: null,
    cancelAtPeriodEnd: false,
    grandfathered: false,
  } as const;
  ok(deriveStatus({ ...base, status: 'TRIALING', trialEndsAt: new Date(now.getTime() + 60_000) }, now, 7, false).status === 'TRIALING', 'trial running');
  ok(deriveStatus({ ...base, status: 'TRIALING', trialEndsAt: new Date(now.getTime() - 60_000) }, now, 7, false).status === 'EXPIRED', 'trial over, nothing paid: expired');
  ok(deriveStatus({ ...base, status: 'TRIALING', trialEndsAt: new Date(now.getTime() - 60_000) }, now, 7, true).status === 'PAYMENT_PENDING', 'trial over, payment waiting: pending');
  const lapsed = { ...base, status: 'ACTIVE' as const, planCode: 'STARTER' as const, trialEndsAt: null, currentPeriodEnd: new Date(now.getTime() - 2 * DAY) };
  ok(deriveStatus(lapsed, now, 7, false).status === 'PAST_DUE', 'two days after renewal date: past due');
  ok(deriveStatus(lapsed, now, 1, false).status === 'EXPIRED', 'after the grace window: expired');
  ok(deriveStatus({ ...lapsed, cancelAtPeriodEnd: true }, now, 7, false).status === 'CANCELLED', 'cancel at period end');
  ok(deriveStatus({ ...base, status: 'GRACE', trialEndsAt: null, graceEndsAt: new Date(now.getTime() + DAY) }, now, 7, false).status === 'GRACE', 'granted grace');
  ok(canTransition('TRIALING', 'ACTIVE') && !canTransition('CANCELLED', 'PAST_DUE'), 'transition table');

  const resolve = (overrides: Partial<Parameters<typeof resolveEntitlements>[0]>) =>
    resolveEntitlements({
      subscription: { ...base, status: 'TRIALING', trialEndsAt: new Date(now.getTime() + DAY) },
      plans,
      overrides: [],
      accountBlocked: false,
      paymentPending: false,
      graceDays: 7,
      irdApproved: false,
      complianceActive: new Set(),
      now,
      ...overrides,
    });
  const trial = resolve({});
  ok(trial.features.has('payroll') && trial.features.has('inventory'), 'trial gets Pro-equivalent features');
  ok(trial.blocked.get('compliance.ird_einvoice') === 'REGULATORY', 'trial never activates IRD e-invoicing');
  const downgrade = resolve({
    subscription: {
      ...base,
      status: 'ACTIVE',
      planCode: 'PRO',
      trialEndsAt: null,
      currentPeriodEnd: new Date(now.getTime() + 20 * DAY),
      scheduledPlanCode: 'STARTER',
      scheduledChangeAt: new Date(now.getTime() - DAY),
    },
  });
  ok(downgrade.planCode === 'STARTER' && !downgrade.features.has('payroll'), 'due downgrade applies');
  const upgrade = resolve({
    subscription: {
      ...base,
      status: 'ACTIVE',
      planCode: 'STARTER',
      trialEndsAt: null,
      currentPeriodEnd: new Date(now.getTime() + 20 * DAY),
      scheduledPlanCode: 'PRO',
      scheduledChangeAt: new Date(now.getTime() - DAY),
    },
  });
  ok(upgrade.planCode === 'STARTER' && !upgrade.features.has('payroll'), 'an unpaid upgrade never applies by date');
  const override = resolve({
    subscription: { ...base, status: 'ACTIVE', planCode: 'STARTER', trialEndsAt: null, currentPeriodEnd: null },
    overrides: [{ featureKey: 'inventory', granted: true, limitKey: null, limitValue: null, startsAt: new Date(now.getTime() - DAY), endsAt: new Date(now.getTime() + DAY), revokedAt: null }],
  });
  ok(override.features.has('inventory'), 'temporary feature grant');
  const expiredOverride = resolve({
    subscription: { ...base, status: 'ACTIVE', planCode: 'STARTER', trialEndsAt: null, currentPeriodEnd: null },
    overrides: [{ featureKey: 'inventory', granted: true, limitKey: null, limitValue: null, startsAt: new Date(now.getTime() - 3 * DAY), endsAt: new Date(now.getTime() - DAY), revokedAt: null }],
  });
  ok(!expiredOverride.features.has('inventory'), 'a lapsed grant ends');
  ok(resolve({ accountBlocked: true }).access === 'BLOCKED', 'account suspension blocks');
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

async function register(workspace: string): Promise<{ id: string; owner: string }> {
  const reply = await call<{ restaurantId: string }>('POST', '/tenants/register', {
    body: { restaurant: { slug: workspace, name: workspace }, owner: { name: 'Owner', username: 'owner', password: PASSWORD } },
  });
  expect(reply, 201, `register ${workspace}`);
  const login = await call<{ token: string }>('POST', '/auth/login', { body: { workspace, username: 'owner', password: PASSWORD } });
  expect(login, 200, `sign in ${workspace}`);
  return { id: reply.body.restaurantId, owner: login.body.token };
}

async function setupService(owner: string): Promise<{ itemId: string; tableId: string }> {
  const category = await call<{ categories: { id: string; items: { id: string }[] }[] }>('POST', '/management/menu/categories', { token: owner, body: { name: 'Mains' } });
  const menu = await call<{ categories: { id: string; items: { id: string }[] }[] }>('POST', '/management/menu/items', {
    token: owner,
    body: { categoryId: category.body.categories[0]!.id, name: 'Momo', pricePaisa: 25000 },
  });
  const area = await call<{ areas: { id: string }[] }>('POST', '/floor/areas', { token: owner, body: { name: 'Hall' } });
  const floor = await call<{ areas: { tables: { id: string }[] }[] }>('POST', '/floor/tables', { token: owner, body: { areaId: area.body.areas[0]!.id, name: 'T1' } });
  return { itemId: menu.body.categories[0]!.items[0]!.id, tableId: floor.body.areas[0]!.tables[0]!.id };
}

interface OrderLike { id: string; version: number }

async function openBill(owner: string, itemId: string, tableId: string): Promise<{ orderId: string; invoiceId: string; total: number }> {
  let order = (await call<{ order: OrderLike }>('POST', '/orders/items', { token: owner, body: { target: { kind: 'TABLE', tableId }, menuItemId: itemId, quantity: 2 } })).body.order;
  order = (await call<{ order: OrderLike }>('POST', `/orders/${order.id}/send-kot`, { token: owner, body: { expectedVersion: order.version } })).body.order;
  const invoice = await call<{ invoice: { id: string; grandTotalPaisa: number } }>('POST', `/orders/${order.id}/invoice`, { token: owner, body: { expectedVersion: order.version } });
  expect(invoice, 201, 'issue invoice');
  return { orderId: order.id, invoiceId: invoice.body.invoice.id, total: invoice.body.invoice.grandTotalPaisa };
}

async function orderVersion(owner: string, orderId: string): Promise<number> {
  return (await call<{ order: OrderLike }>('GET', `/orders/${orderId}`, { token: owner })).body.order.version;
}

async function verifyHttp(): Promise<void> {
  const prisma = handle!.prisma;
  await upsertPlatformAdmin(prisma, { email: 'ops@nayaro.test', name: 'Ops', password: PASSWORD });
  const adminLogin = await call<{ token: string }>('POST', '/platform/auth/login', { body: { email: 'ops@nayaro.test', password: PASSWORD } });
  expect(adminLogin, 200, 'operator sign-in');
  const admin = adminLogin.body.token;
  const act = (restaurantId: string, body: unknown, idem?: string) =>
    call<PlatformTenantSubscription>('POST', `/platform/tenants/${restaurantId}/subscription/actions`, { token: admin, body, ...(idem ? { key: idem } : {}) });

  console.log('[catalogue] public plans come from the server');
  const catalogue = await call<PlanCatalogue>('GET', '/public/plans');
  expect(catalogue, 200, 'public plans');
  const price = (codeName: string, interval: string) =>
    catalogue.body.plans.find((plan) => plan.code === codeName)!.prices.find((entry) => entry.interval === interval)!.amountPaisa;
  ok(price('STARTER', 'MONTH') === 99900 && price('STARTER', 'YEAR') === 999900 && price('STANDARD', 'MONTH') === 149900 && price('STANDARD', 'YEAR') === 1499900 && price('PRO', 'MONTH') === 199900 && price('PRO', 'YEAR') === 1999900, 'official Nepal prices in NPR');
  ok(catalogue.body.trialDays === 14 && catalogue.body.irdSoftwareApproval === 'NOT_APPROVED', 'trial days and IRD status');
  ok(catalogue.body.plans.find((plan) => plan.code === 'STANDARD')!.features.includes('pos.orders'), 'Standard lists inherited features');
  ok(catalogue.body.plans.every((plan) => plan.prices.every((entry) => entry.currencyCode === 'NPR')), 'all Nepal prices carry NPR');
  ok(!catalogue.body.provisional, 'official catalogue is not provisional');
  ok(price('STARTER', 'MONTH') * 12 - price('STARTER', 'YEAR') === 198900 && price('STANDARD', 'MONTH') * 12 - price('STANDARD', 'YEAR') === 298900 && price('PRO', 'MONTH') * 12 - price('PRO', 'YEAR') === 398900, 'yearly savings derive from current prices');

  console.log('[trial] every new restaurant gets the full product');
  const a = await register('sub-alpha');
  const summary = await call<SubscriptionSummary>('GET', '/subscription/summary', { token: a.owner });
  expect(summary, 200, 'summary');
  ok(summary.body.isTrial && summary.body.status === 'TRIALING' && summary.body.trialDaysLeft === 14, 'fourteen-day trial');
  ok(['payroll', 'online.ordering', 'inventory', 'kitchen.display', 'loyalty'].every((f) => summary.body.features.includes(f as never)), 'Pro-equivalent features');
  ok(summary.body.blockedFeatures.some((entry) => entry.key === 'compliance.ird_einvoice' && entry.reason === 'REGULATORY'), 'IRD e-invoicing stays off');
  ok(summary.body.notice?.dayMark === 1, 'day-one welcome notice');
  expect(await call('POST', '/subscription/notices/1/read', { token: a.owner }), 204, 'dismiss notice');
  ok((await call<SubscriptionSummary>('GET', '/subscription/summary', { token: a.owner })).body.notice === null, 'notice shown once');
  const { itemId, tableId } = await setupService(a.owner);

  console.log('[starter] plan limits are enforced on the API');
  expect(await act(a.id, { action: 'assign_plan', planCode: 'STARTER', interval: 'MONTH', periodEnd: null, reason: 'test starter' }), 200, 'assign Starter');
  const denied = await call('POST', '/inventory/ingredients', { token: a.owner, key: key(), body: { name: 'Flour', unit: 'g', lowStockMilli: 1000 } });
  expect(denied, 403, 'Starter cannot add stock items');
  ok(code(denied) === 'FEATURE_NOT_IN_PLAN', 'feature error code');
  const starterBundle = await call('POST', '/management/menu/items', { token: a.owner, body: { categoryId: 'unused', name: 'Set menu', pricePaisa: 10000, components: [{ menuItemId: itemId, quantity: 1 }] } });
  expect(starterBundle, 403, 'Starter cannot create Standard set menus through the item endpoint');
  expect(await call('GET', '/inventory', { token: a.owner }), 200, 'Starter can still read stock history');
  expect(await call('GET', '/kitchen/tickets', { token: a.owner }), 403, 'Starter has no kitchen display');
  expect(await call('GET', '/reports/overview?days=30', { token: a.owner }), 403, '30-day analytics need Standard');
  expect(await call('GET', '/reports/overview?days=7', { token: a.owner }), 200, 'the last week is basic reporting');
  expect(await call('POST', '/management/staff', { token: a.owner, body: { name: 'W', username: 'waiter0', password: PASSWORD, role: 'WAITER', canManageKitchen: true } }), 403, 'staff duties need Standard');
  for (let index = 1; index <= 4; index += 1) {
    expect(await call('POST', '/management/staff', { token: a.owner, body: { name: `S${String(index)}`, username: `staff${String(index)}`, password: PASSWORD, role: 'WAITER' } }), 201, `staff ${String(index)}`);
  }
  const sixth = await call('POST', '/management/staff', { token: a.owner, body: { name: 'S5', username: 'staff5', password: PASSWORD, role: 'WAITER' } });
  expect(sixth, 403, 'sixth account over the Starter limit');
  ok(code(sixth) === 'PLAN_LIMIT_REACHED', 'limit error code');
  const bill = await openBill(a.owner, itemId, tableId);
  const credit = await call('POST', `/invoices/${bill.invoiceId}/payments`, {
    token: a.owner,
    body: { expectedOrderVersion: await orderVersion(a.owner, bill.orderId), method: 'CREDIT', amountPaisa: bill.total, customerId: 'x' },
  });
  expect(credit, 403, 'credit sales need Pro');
  expect(
    await call('POST', `/invoices/${bill.invoiceId}/payments`, {
      token: a.owner,
      body: { expectedOrderVersion: await orderVersion(a.owner, bill.orderId), method: 'QR', amountPaisa: bill.total, reference: 'FP-1' },
    }),
    201,
    'Starter records a digital payment',
  );

  console.log('[upgrade] choose, pay, verify once');
  const preview = await call<{ lostFeatures: string[]; gainedFeatures: string[] }>('POST', '/subscription/preview', { token: a.owner, body: { planCode: 'STANDARD', interval: 'MONTH' } });
  expect(preview, 200, 'preview upgrade');
  ok(preview.body.gainedFeatures.includes('inventory') && preview.body.lostFeatures.length === 0, 'upgrade gains, loses nothing');
  expect(await call('POST', '/subscription/choose', { token: a.owner, body: { planCode: 'STANDARD', interval: 'MONTH' } }), 200, 'choose Standard');
  expect(await call('GET', '/kitchen/tickets', { token: a.owner }), 403, 'choosing is not paying');
  const wrong = await call('POST', '/subscription/payments', { token: a.owner, key: key(), body: { planCode: 'STANDARD', interval: 'MONTH', amountPaisa: 100, method: 'BANK_TRANSFER', reference: 'NIC-001' } });
  expect(wrong, 422, 'amount must match the plan price');
  const reportKey = key();
  const reported = await call<{ payment: { id: string; status: string } }>('POST', '/subscription/payments', { token: a.owner, key: reportKey, body: { planCode: 'STANDARD', interval: 'MONTH', amountPaisa: 149900, method: 'BANK_TRANSFER', reference: 'NIC-001' } });
  expect(reported, 201, 'report a bank transfer');
  ok(reported.body.payment.status === 'PENDING', 'reported, not verified');
  const again = await call<{ payment: { id: string } }>('POST', '/subscription/payments', { token: a.owner, key: reportKey, body: { planCode: 'STANDARD', interval: 'MONTH', amountPaisa: 149900, method: 'BANK_TRANSFER', reference: 'NIC-001' } });
  ok(again.body.payment.id === reported.body.payment.id, 'retried report is the same payment');
  expect(await call('POST', '/subscription/payments', { token: a.owner, key: key(), body: { planCode: 'STANDARD', interval: 'MONTH', amountPaisa: 149900, method: 'BANK_TRANSFER', reference: 'NIC-001' } }), 409, 'same reference twice');
  const verifies = await Promise.all([1, 2, 3].map(() => call('POST', `/platform/subscriptions/payments/${reported.body.payment.id}/verify`, { token: admin })));
  ok(verifies.every((reply) => reply.status === 200), 'concurrent verify clicks all succeed');
  const verifiedEvents = await prisma.subscriptionEvent.count({ where: { restaurantId: a.id, type: 'PAYMENT_VERIFIED' } });
  ok(verifiedEvents === 1, 'but the payment is applied exactly once');
  const afterUpgrade = await call<SubscriptionSummary>('GET', '/subscription/summary', { token: a.owner });
  ok(afterUpgrade.body.planCode === 'STANDARD' && afterUpgrade.body.features.includes('inventory'), 'Standard is live');
  expect(await call('POST', '/inventory/ingredients', { token: a.owner, key: key(), body: { name: 'Flour', unit: 'g', lowStockMilli: 1000 } }), 201, 'Standard adds stock items');
  expect(await call('GET', '/kitchen/tickets', { token: a.owner }), 200, 'Standard has the kitchen display');

  console.log('[payment integrity] atomic activation, retries, locked prices and paid days');
  const paid = await register('sub-paid-safety');
  const futureEnd = new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10);
  await act(paid.id, { action: 'assign_plan', planCode: 'STARTER', interval: 'MONTH', periodEnd: futureEnd, reason: 'paid safety fixture' });
  const beforePaid = (await call<SubscriptionSummary>('GET', '/subscription/summary', { token: paid.owner })).body;
  const sameKey = key();
  const paymentInput = { planCode: 'PRO', interval: 'MONTH', amountPaisa: 199900, method: 'BANK_TRANSFER', reference: 'CONCURRENT-SAFETY' };
  const concurrentReports = await Promise.all([1, 2, 3].map(() => call<{ payment: { id: string } }>('POST', '/subscription/payments', { token: paid.owner, key: sameKey, body: paymentInput })));
  ok(concurrentReports.every((reply) => reply.status === 201) && new Set(concurrentReports.map((reply) => reply.body.payment.id)).size === 1, 'parallel identical reports create one payment');
  expect(await call('POST', '/subscription/payments', { token: paid.owner, key: sameKey, body: { ...paymentInput, reference: 'DIFFERENT' } }), 409, 'request key cannot change payment payload');
  const paidId = concurrentReports[0]!.body.payment.id;
  await prisma.$executeRawUnsafe(`ALTER TABLE "SubscriptionEvent" ADD CONSTRAINT "acceptance_fail_activation" CHECK ("type" <> 'PAYMENT_VERIFIED') NOT VALID`);
  expect(await call('POST', `/platform/subscriptions/payments/${paidId}/verify`, { token: admin }), 500, 'database activation failure is reported');
  ok((await prisma.subscriptionPayment.findUniqueOrThrow({ where: { id: paidId } })).status === 'PENDING', 'failed activation rolls back payment verification');
  await prisma.$executeRawUnsafe('ALTER TABLE "SubscriptionEvent" DROP CONSTRAINT "acceptance_fail_activation"');
  expect(await call('POST', `/platform/subscriptions/payments/${paidId}/verify`, { token: admin }), 200, 'retry safely completes activation');
  const afterPaid = (await call<SubscriptionSummary>('GET', '/subscription/summary', { token: paid.owner })).body;
  ok(afterPaid.planCode === 'PRO' && Date.parse(afterPaid.currentPeriodEnd!) > Date.parse(beforePaid.currentPeriodEnd!), 'upgrade is immediate and preserves prior paid days');
  await act(paid.id, { action: 'record_payment', planCode: 'STARTER', interval: 'YEAR', amountPaisa: 999900, method: 'BANK_TRANSFER', reference: 'PAID-DOWNGRADE' });
  const afterDown = (await call<SubscriptionSummary>('GET', '/subscription/summary', { token: paid.owner })).body;
  ok(afterDown.planCode === 'PRO' && afterDown.scheduledPlanCode === 'STARTER' && afterDown.scheduledChangeAt === afterPaid.currentPeriodEnd && afterDown.scheduledInterval === 'YEAR', 'paid downgrade waits until existing coverage ends');
  expect(await call('POST', '/subscription/choose', { token: paid.owner, body: { planCode: 'STANDARD', interval: 'MONTH' } }), 409, 'prepaid scheduled time cannot be overwritten by a new choice');
  const overrideKey = key();
  const overrideBody = { action: 'grant_feature', featureKey: 'inventory', granted: true, days: 3, reason: 'retry override test' };
  await Promise.all([act(paid.id, overrideBody, overrideKey), act(paid.id, overrideBody, overrideKey)]);
  ok(await prisma.entitlementOverride.count({ where: { restaurantId: paid.id, featureKey: 'inventory' } }) === 1, 'parallel operator retries create one override');
  expect(await act(paid.id, { ...overrideBody, featureKey: 'payroll' }, overrideKey), 409, 'operator request key binds its original payload');
  await act(paid.id, { action: 'lock_price', amountPaisa: 77700, reason: 'agreed locked price' });
  const locked = await call<{ amountPaisa: number }>('POST', '/subscription/preview', { token: paid.owner, body: { planCode: 'PRO', interval: 'MONTH' } });
  ok(locked.body.amountPaisa === 77700, 'explicit negotiated price lock remains authoritative');

  console.log('[capacity] concurrent staff creation cannot exceed the plan');
  const capacity = await register('sub-capacity');
  await act(capacity.id, { action: 'assign_plan', planCode: 'STARTER', interval: 'MONTH', periodEnd: null, reason: 'capacity fixture' });
  const staffRaces = await Promise.all(Array.from({ length: 7 }, (_, index) => call('POST', '/management/staff', { token: capacity.owner, body: { name: `Race ${String(index)}`, username: `race${String(index)}`, password: PASSWORD, role: 'WAITER' } })));
  ok(staffRaces.filter((reply) => reply.status === 201).length === 4, 'only four staff join the owner under concurrent requests');
  ok(await prisma.staff.count({ where: { restaurantId: capacity.id, isActive: true } }) === 5, 'active staff count never exceeds configured limit');

  console.log('[downgrade] explained before it happens; data stays');
  const down = await call<{ lostFeatures: string[]; overLimits: { key: string }[] }>('POST', '/subscription/preview', { token: a.owner, body: { planCode: 'STARTER', interval: 'MONTH' } });
  ok(down.body.lostFeatures.includes('inventory'), 'preview names lost features');
  expect(await act(a.id, { action: 'assign_plan', planCode: 'STARTER', interval: 'MONTH', periodEnd: null, reason: 'test downgrade' }), 200, 'downgrade');
  const inventory = await call<{ ingredients?: unknown[] }>('GET', '/inventory', { token: a.owner });
  expect(inventory, 200, 'stock history readable after downgrade');
  ok(JSON.stringify(inventory.body).includes('Flour'), 'and still contains what was created');
  expect(await call('POST', '/inventory/ingredients', { token: a.owner, key: key(), body: { name: 'Salt', unit: 'g', lowStockMilli: 1 } }), 403, 'but no new premium writes');

  console.log('[expiry] read-only, and work in progress finishes');
  const b = await register('sub-beta');
  const service = await setupService(b.owner);
  const open = await openBill(b.owner, service.itemId, service.tableId);
  await prisma.subscription.update({ where: { restaurantId: b.id }, data: { trialEndsAt: new Date(Date.now() - 60_000) } });
  const expired = await call<SubscriptionSummary>('GET', '/subscription/summary', { token: b.owner });
  ok(expired.body.status === 'EXPIRED' && expired.body.access === 'READ_ONLY', 'trial ended: read-only');
  expect(await call('POST', '/orders/items', { token: b.owner, body: { target: { kind: 'TAKEAWAY' }, menuItemId: service.itemId, quantity: 1 } }), 403, 'no new orders');
  expect(await call('POST', '/management/menu/categories', { token: b.owner, body: { name: 'New' } }), 403, 'no new menu');
  expect(
    await call('POST', `/invoices/${open.invoiceId}/payments`, {
      token: b.owner,
      body: { expectedOrderVersion: await orderVersion(b.owner, open.orderId), method: 'CASH', amountPaisa: open.total, tenderedPaisa: open.total + 10000 },
    }),
    201,
    'the bill already open is still settled',
  );
  expect(await call('GET', '/reports/daily', { token: b.owner }), 200, 'reports stay readable');
  expect(await call('POST', '/subscription/choose', { token: b.owner, body: { planCode: 'PRO', interval: 'YEAR' } }), 200, 'can still choose a plan');
  ok((await sweepSubscriptions(prisma)) >= 1, 'sweep records the expiry');
  await sweepSubscriptions(prisma);
  ok((await prisma.subscriptionEvent.count({ where: { restaurantId: b.id, type: 'AUTO_EXPIRED' } })) === 1, 'once');
  expect(await act(b.id, { action: 'reinstate_trial', days: 3, reason: 'sales call' }), 200, 'operator reinstates the trial');
  ok((await call<SubscriptionSummary>('GET', '/subscription/summary', { token: b.owner })).body.access === 'FULL', 'full access again');

  console.log('[trial choice] buying early keeps the free days');
  const c = await register('sub-gamma');
  expect(await call('POST', '/subscription/choose', { token: c.owner, body: { planCode: 'STARTER', interval: 'YEAR' } }), 200, 'choose during trial');
  const cSummary = await call<SubscriptionSummary>('GET', '/subscription/summary', { token: c.owner });
  ok(cSummary.body.isTrial && cSummary.body.scheduledPlanCode === 'STARTER', 'trial continues, plan scheduled');
  const trialEnd = Date.parse(cSummary.body.trialEndsAt!);
  expect(await act(c.id, { action: 'record_payment', planCode: 'STARTER', interval: 'YEAR', amountPaisa: 999900, method: 'BANK_TRANSFER', reference: 'GIBL-77' }), 200, 'operator records payment');
  const cAfter = await call<SubscriptionSummary>('GET', '/subscription/summary', { token: c.owner });
  ok(cAfter.body.isTrial && Math.abs(Date.parse(cAfter.body.currentPeriodEnd!) - (trialEnd + 365 * DAY)) < 2 * DAY, 'paid year starts when the trial ends');

  console.log('[operator] idempotent, concurrent, audited, IRD-guarded');
  const extendKey = key();
  const extends_ = await Promise.all([act(c.id, { action: 'extend_trial', days: 2, reason: 'double click' }, extendKey), act(c.id, { action: 'extend_trial', days: 2, reason: 'double click' }, extendKey)]);
  ok(extends_.some((reply) => reply.status === 200), 'extension applied');
  ok((await prisma.subscriptionEvent.count({ where: { restaurantId: c.id, type: 'TRIAL_EXTENDED' } })) === 1, 'a repeated request extends once');
  const ird = await act(c.id, { action: 'set_compliance', kind: 'IRD_EINVOICE', status: 'ACTIVE', reason: 'try' });
  expect(ird, 409, 'IRD e-invoicing cannot be activated without approval');
  ok(code(ird) === 'REGULATORY_APPROVAL_MISSING', 'regulatory error code');
  expect(await act(c.id, { action: 'suspend', reason: 'unpaid' }), 200, 'suspend');
  expect(await call('GET', '/subscription/summary', { token: c.owner }), 403, 'suspended account is blocked');
  expect(await act(c.id, { action: 'unsuspend', reason: 'paid' }), 200, 'unsuspend');
  ok((await call<SubscriptionSummary>('GET', '/subscription/summary', { token: c.owner })).body.status === 'TRIALING', 'returns to where it was');
  ok((await prisma.auditLog.count({ where: { restaurantId: c.id, action: 'PLATFORM_ACCOUNT_CHANGED' } })) >= 3, 'operator actions are in the restaurant audit log');

  console.log('[isolation] owners only, operators only, own restaurant only');
  const cashierCreate = await call('POST', '/management/staff', { token: c.owner, body: { name: 'Cash', username: 'cash', password: PASSWORD, role: 'CASHIER' } });
  expect(cashierCreate, 201, 'create cashier');
  const cashier = (await call<{ token: string }>('POST', '/auth/login', { body: { workspace: 'sub-gamma', username: 'cash', password: PASSWORD } })).body.token;
  expect(await call('GET', '/subscription', { token: cashier }), 403, 'cashier cannot open billing');
  expect(await call('GET', '/subscription/summary', { token: cashier }), 200, 'but sees which features exist');
  expect(await call('GET', '/platform/subscriptions', { token: c.owner }), 401, 'restaurant token cannot open the console');
  const own = await call<SubscriptionDetail>('GET', '/subscription', { token: a.owner });
  ok(own.body.payments.every((payment) => payment.reference !== 'GIBL-77'), 'payments of another restaurant never show');
  const body = { restaurantId: c.id, planCode: 'PRO', interval: 'MONTH' };
  await call('POST', '/subscription/choose', { token: a.owner, body });
  ok((await prisma.subscription.findUnique({ where: { restaurantId: c.id } }))!.scheduledPlanCode !== 'PRO', 'another restaurant cannot be changed');

  console.log('[abuse] a second trial with the same PAN starts expired');
  const passwordHash = await hashPassword(PASSWORD);
  const first = await createTenant(prisma, { restaurant: { slug: 'pan-one', name: 'Pan One', panNumber: '601234567' }, owner: { name: 'O', username: 'owner', password: '' } } as never, passwordHash, null, { trialAbuseCheck: true });
  const second = await createTenant(prisma, { restaurant: { slug: 'pan-two', name: 'Pan Two', panNumber: '601-234-567' }, owner: { name: 'O', username: 'owner', password: '' } } as never, passwordHash, null, { trialAbuseCheck: true });
  ok((await prisma.subscription.findUnique({ where: { restaurantId: first.restaurantId } }))!.status === 'TRIALING', 'first trial runs');
  ok((await prisma.subscription.findUnique({ where: { restaurantId: second.restaurantId } }))!.status === 'EXPIRED', 'second is refused');

  console.log('[grandfathered] existing paying accounts keep everything');
  await setTenantStatus(prisma, 'pan-two', { status: 'ACTIVE', subscriptionEndsAt: null });
  const login = (await call<{ token: string }>('POST', '/auth/login', { body: { workspace: 'pan-two', username: 'owner', password: PASSWORD } })).body.token;
  const grand = await call<SubscriptionSummary>('GET', '/subscription/summary', { token: login });
  ok(grand.body.grandfathered && grand.body.features.includes('payroll') && grand.body.access === 'FULL', 'grandfathered full access');

  console.log('[recommendation] the cheapest plan that covers real use');
  const fresh = await register('sub-delta');
  ok((await recommendPlan(prisma, fresh.id))?.planCode === 'STARTER', 'no premium use: Starter');
  await prisma.featureUsage.createMany({ data: [{ restaurantId: fresh.id, featureKey: 'inventory', day: '2026-12-01', count: 3 }, { restaurantId: fresh.id, featureKey: 'inventory', day: '2026-12-02', count: 3 }] });
  const recommendation = await recommendPlan(prisma, fresh.id, new Date('2026-12-10T00:00:00Z'));
  ok(recommendation?.planCode === 'STANDARD' && recommendation.reasons.join(' ').includes('inventory'), 'regular stock use: Standard, with a reason');

  console.log('[pricing] a new price does not rewrite history');
  const tomorrow = new Date(Date.now() + DAY).toISOString().slice(0, 10);
  expect(await call('POST', '/platform/catalogue/actions', { token: admin, body: { action: 'set_price', planCode: 'STARTER', interval: 'MONTH', amountPaisa: 129900, effectiveFrom: tomorrow, effectiveTo: null, isPromotional: false, label: null } }), 200, 'schedule a new price');
  const after = await call<PlanCatalogue>('GET', '/public/plans');
  ok(after.body.plans.find((plan) => plan.code === 'STARTER')!.prices.find((entry) => entry.interval === 'MONTH')!.amountPaisa === 99900, 'today still shows today’s price');
  ok((await prisma.planPrice.count({ where: { planCode: 'STARTER', interval: 'MONTH' } })) === 3, 'all dated prices kept');
  const today = new Date().toISOString().slice(0, 10);
  expect(await call('POST', '/platform/catalogue/actions', { token: admin, body: { action: 'set_price', planCode: 'STANDARD', interval: 'MONTH', amountPaisa: 159900, effectiveFrom: today, effectiveTo: null, isPromotional: false, label: 'same-day review' } }), 200, 'same-day catalogue edits work after migration');
  const edited = (await call<PlanCatalogue>('GET', '/public/plans')).body;
  ok(edited.plans.find((plan) => plan.code === 'STANDARD')!.prices.find((entry) => entry.interval === 'MONTH')!.amountPaisa === 159900, 'public price changes immediately from the same catalogue');
  const historical = await prisma.subscriptionPayment.findUniqueOrThrow({ where: { id: reported.body.payment.id } });
  ok(historical.amountPaisa === 149900 && historical.status === 'VERIFIED', 'catalogue edits preserve verified historical payment amounts');
  const metrics = await call<{ trials: { active: number }; counts: Record<string, number> }>('GET', '/platform/subscriptions/metrics', { token: admin });
  expect(metrics, 200, 'console metrics');
  ok(metrics.body.trials.active >= 2, 'active trials counted');
}

try {
  verifyPureRules();
  handle = await startNayaroServer({
    allowDirectRegistration: true,
    port: 0,
    host: '127.0.0.1',
    databaseUrl: await createTestDatabase(),
    webOrigins: ['https://app.example.test'],
    registrationsPerHour: 100,
    logger: createLogger({ scope: 'verify-subscriptions', silent: true }),
  });
  await verifyHttp();
  console.log(`PASS: ${String(checks)} checks - plans, trial, enforcement, lifecycle, payments, operators, isolation, IRD guard.`);
} finally {
  if (handle) await stopNayaroServer(handle);
}
