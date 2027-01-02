import type { FeatureKey } from '@nayaro/shared';

/**
 * Which feature each API route needs, in one table. The entitlement wall
 * (middleware/entitlements.ts) reads only this, so a plan rule is never
 * scattered through route handlers as `if (plan === 'PRO')`.
 *
 * `history: true` means a GET stays open even without the feature, so a
 * restaurant that downgrades or lets a trial lapse can still read the
 * payroll, stock, customer and expense records it already created. Writes
 * always need the feature.
 *
 * Routes not listed need no feature (sign-in, own account, subscription).
 */
export interface RouteRule {
  readonly methods: readonly string[] | '*';
  readonly pattern: RegExp;
  readonly feature: FeatureKey;
  readonly history?: boolean;
}

const ANY = '*' as const;
const id = '[^/]+';
const r = (methods: readonly string[] | '*', path: string, feature: FeatureKey, history = false): RouteRule => ({
  methods,
  pattern: new RegExp(`^${path}/?$`),
  feature,
  history,
});

/** First match wins, so specific paths come before the general ones. */
export const ROUTE_RULES: readonly RouteRule[] = [
  // Money that belongs to a feature of its own.
  r(ANY, `/orders/${id}/discount`, 'discounts.basic'),
  r(ANY, `/orders/${id}/guest(/offer)?`, 'guests.marketing', true),
  r(ANY, `/orders/${id}/loyalty`, 'loyalty', true),
  r(ANY, `/invoices/${id}/loyalty-return`, 'loyalty'),
  r(ANY, `/customers/${id}/loyalty`, 'loyalty', true),
  r(ANY, '/loyalty/settings', 'loyalty', true),
  r(ANY, `/orders/${id}/(invoice|billing)`, 'billing.invoices', true),
  r(ANY, `/invoices(/.*)?`, 'billing.invoices', true),
  r(ANY, `/credit-notes(/.*)?`, 'billing.invoices', true),
  r(ANY, '/reports/sales-register(/export)?', 'billing.invoices', true),
  r(ANY, `/payments/${id}/(void|refunds)`, 'billing.invoices'),

  // Service.
  r(ANY, `/orders/${id}/send-kot`, 'kitchen.tickets'),
  r(ANY, `/kitchen/tickets/${id}/void`, 'kitchen.tickets'),
  r(ANY, `/kitchen/tickets(/${id}/status)?`, 'kitchen.display'),
  r(ANY, '/menu', 'pos.orders'),
  r(ANY, `/orders(/.*)?`, 'pos.orders', true),
  r(ANY, `/tables/${id}/order`, 'pos.orders', true),
  r(ANY, `/floor(/.*)?`, 'floor.tables', true),
  r(ANY, `/menu/availability(/.*)?`, 'menu.availability', true),
  r(ANY, `/management/menu(/.*)?`, 'menu.manage', true),
  r(ANY, `/management/offers(/.*)?`, 'menu.offers', true),
  r(ANY, `/management/staff(/.*)?`, 'staff.basic', true),
  r(ANY, `/management/settings(/.*)?`, 'settings.restaurant', true),

  // Back office.
  r(ANY, `/shifts(/.*)?`, 'cash.drawer', true),
  r(ANY, '/reports/daily', 'reports.daily', true),
  r(ANY, '/reports/overview', 'reports.daily', true),
  r(ANY, `/inventory(/.*)?`, 'inventory', true),
  r(ANY, `/expenses(/.*)?`, 'expenses', true),
  r(ANY, `/payroll(/.*)?`, 'payroll', true),
  r(ANY, `/(customers|credit|credit-repayments)(/.*)?`, 'customers.crm', true),
  r(ANY, `/online(/.*)?`, 'online.ordering', true),
  r(ANY, `/guests(/.*)?`, 'guests.marketing', true),
];

export function ruleFor(method: string, path: string): RouteRule | null {
  const upper = method.toUpperCase();
  for (const rule of ROUTE_RULES) {
    if (rule.methods !== ANY && !rule.methods.includes(upper)) continue;
    if (rule.pattern.test(path)) return rule;
  }
  return null;
}

/**
 * Extra features a request needs because of what it asks for, not where it
 * goes: a CREDIT payment needs customer accounts, a 30-day overview needs
 * analytics, giving a waiter kitchen duties needs staff duties.
 */
export function bodyFeatures(method: string, path: string, body: unknown, query: Record<string, unknown>): FeatureKey[] {
  const needs: FeatureKey[] = [];
  const upper = method.toUpperCase();
  const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  if (upper === 'POST' && /^\/invoices\/[^/]+\/(payments|settle)\/?$/.test(path)) {
    const methods = new Set<string>();
    if (typeof record['method'] === 'string') methods.add(record['method']);
    if (Array.isArray(record['payments'])) {
      for (const entry of record['payments'] as unknown[]) {
        if (typeof entry === 'object' && entry !== null && typeof (entry as Record<string, unknown>)['method'] === 'string') {
          methods.add((entry as Record<string, string>)['method']!);
        }
      }
    }
    if (methods.has('CREDIT')) needs.push('customers.crm');
    if (methods.has('CASH')) needs.push('payments.cash');
    if (methods.has('QR')) needs.push('payments.digital');
    if (methods.has('CARD')) needs.push('payments.card');
    if ((Array.isArray(record['items']) && record['items'].length > 0) || (Array.isArray(record['payments']) && record['payments'].length > 1)) needs.push('payments.split');
  }

  if (upper === 'GET' && /^\/reports\/overview\/?$/.test(path)) {
    const days = Number(query['days'] ?? 1);
    if (Number.isFinite(days) && days > 7) needs.push('reports.analytics');
  }

  if ((upper === 'POST' || upper === 'PATCH') && /^\/management\/staff(\/[^/]+)?\/?$/.test(path)) {
    if (record['canTakeOrders'] === true || record['canManageKitchen'] === true) needs.push('staff.duties');
  }
  if ((upper === 'POST' || upper === 'PATCH') && /^\/management\/menu\/items(\/[^/]+)?\/?$/.test(path) && Array.isArray(record['components']) && record['components'].length > 0) {
    needs.push('menu.offers');
  }

  return needs;
}

/**
 * Writes a restaurant may still make after its subscription ends, so a
 * cashier mid-payment or a cook mid-ticket is never cut off: finishing an
 * order already taken, settling and printing its bill, correcting money,
 * closing the drawer, collecting what customers owe, and everything about
 * the restaurant's own account and subscription. Starting new business
 * (new orders, new menu items, new staff) is not on the list.
 */
export const READ_ONLY_WRITE_ALLOWLIST: readonly RegExp[] = [
  /^\/auth\/(logout|password)\/?$/,
  /^\/auth\/sessions\/[^/]+\/?$/,
  /^\/subscription(\/.*)?$/,
  /^\/orders\/[^/]+\/send-kot\/?$/,
  /^\/orders\/[^/]+\/items\/[^/]+\/cancellations\/?$/,
  /^\/orders\/[^/]+\/invoice\/?$/,
  /^\/kitchen\/tickets\/[^/]+\/(status|void)\/?$/,
  /^\/invoices\/[^/]+\/(payments|settle|prints|void|credit-notes)\/?$/,
  /^\/compliance\/cbms(\/sync)?\/?$/,
  /^\/payments\/[^/]+\/(void|refunds)\/?$/,
  /^\/shifts\/[^/]+\/close\/?$/,
  /^\/customers\/[^/]+\/repayments\/?$/,
  /^\/online\/orders\/[^/]+\/decline\/?$/,
];

export function allowedWhileReadOnly(path: string): boolean {
  return READ_ONLY_WRITE_ALLOWLIST.some((pattern) => pattern.test(path));
}
