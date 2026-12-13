import { create } from 'zustand';
import type {
  PlatformCatalogue,
  PlatformPaymentRow,
  PlatformSubscriptionMetrics,
  PlatformSubscriptionRow,
  PlatformTenantSubscription,
  PlatformActivityResponse,
  PlatformAdminDto,
  PlatformImpersonationResponse,
  PlatformLoginResponse,
  PlatformOverview,
  PlatformPendingSignup,
  PlatformTenantAction,
  PlatformTenantDetail,
  PlatformTenantsResponse,
  SiteAnalyticsRange,
  SiteAnalyticsReport,
} from '@nayaro/shared';
import { API_BASE_URL } from '@/config/env';
import { ApiRequestError } from '@/services/apiClient';
import { readStorage, removeStorage, writeStorage } from '@/lib/storage';

/**
 * The Nayaro console's own session, separate from any restaurant session in
 * the same browser: its own token, its own storage key, its own client. A
 * console 401 signs out of the console only.
 */
const TOKEN_KEY = 'nayaro.platform.session';

interface PlatformState {
  token: string | null;
  admin: PlatformAdminDto | null;
  setSession: (token: string, admin: PlatformAdminDto) => void;
  setAdmin: (admin: PlatformAdminDto) => void;
  clear: () => void;
}

export const usePlatformStore = create<PlatformState>((set) => ({
  token: readStorage(TOKEN_KEY),
  admin: null,
  setSession: (token, admin) => {
    writeStorage(TOKEN_KEY, token);
    set({ token, admin });
  },
  setAdmin: (admin) => {
    set({ admin });
  },
  clear: () => {
    removeStorage(TOKEN_KEY);
    set({ token: null, admin: null });
  },
}));

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, requestKey?: string): Promise<T> {
  const token = usePlatformStore.getState().token;
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        ...(requestKey === undefined ? {} : { 'Idempotency-Key': requestKey }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (cause: unknown) {
    throw new ApiRequestError('network', 'Could not reach Nayaro RMS. Check your connection.', { cause });
  }
  const text = await response.text();
  const parsed: unknown = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
    if (response.status === 401 && token !== null) usePlatformStore.getState().clear();
    throw new ApiRequestError('http', error?.message ?? 'Request failed.', {
      status: response.status,
      ...(error?.code === undefined ? {} : { code: error.code }),
    });
  }
  return parsed as T;
}

export const platformApi = {
  login: (email: string, password: string) =>
    request<PlatformLoginResponse>('POST', '/platform/auth/login', { email, password }),
  me: () => request<{ admin: PlatformAdminDto }>('GET', '/platform/auth/me'),
  logout: () => request<void>('POST', '/platform/auth/logout'),
  overview: () => request<PlatformOverview>('GET', '/platform/overview'),
  tenants: () => request<PlatformTenantsResponse>('GET', '/platform/tenants'),
  tenant: (id: string) => request<PlatformTenantDetail>('GET', `/platform/tenants/${encodeURIComponent(id)}`),
  act: (id: string, action: PlatformTenantAction) =>
    request<PlatformTenantDetail>('POST', `/platform/tenants/${encodeURIComponent(id)}/actions`, action),
  supportView: (id: string) =>
    request<PlatformImpersonationResponse>('POST', `/platform/tenants/${encodeURIComponent(id)}/support-view`),
  website: (range: SiteAnalyticsRange) =>
    request<SiteAnalyticsReport>(
      'GET',
      `/platform/site-analytics?range=${range}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`,
    ),
  subscriptions: (status?: string, q?: string) => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    const query = params.toString();
    return request<{ rows: PlatformSubscriptionRow[] }>('GET', `/platform/subscriptions${query ? `?${query}` : ''}`);
  },
  subscriptionMetrics: () => request<PlatformSubscriptionMetrics>('GET', '/platform/subscriptions/metrics'),
  subscriptionPayments: (status?: string) =>
    request<{ payments: PlatformPaymentRow[] }>(
      'GET',
      `/platform/subscriptions/payments${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  verifyPayment: (id: string) =>
    request<{ payments: PlatformPaymentRow[] }>('POST', `/platform/subscriptions/payments/${encodeURIComponent(id)}/verify`, {}),
  rejectPayment: (id: string, reason: string) =>
    request<{ payments: PlatformPaymentRow[] }>('POST', `/platform/subscriptions/payments/${encodeURIComponent(id)}/reject`, { reason }),
  tenantSubscription: (id: string) =>
    request<PlatformTenantSubscription>('GET', `/platform/tenants/${encodeURIComponent(id)}/subscription`),
  /** `requestKey` makes a retried or double-clicked change apply once. */
  tenantSubscriptionAction: (id: string, action: Record<string, unknown>, requestKey: string) =>
    request<PlatformTenantSubscription>(
      'POST',
      `/platform/tenants/${encodeURIComponent(id)}/subscription/actions`,
      action,
      requestKey,
    ),
  catalogue: () => request<PlatformCatalogue>('GET', '/platform/catalogue'),
  catalogueAction: (action: Record<string, unknown>) => request<PlatformCatalogue>('POST', '/platform/catalogue/actions', action),
  signups: () => request<{ signups: PlatformPendingSignup[] }>('GET', '/platform/signups'),
  activity: (before?: string) =>
    request<PlatformActivityResponse>(
      'GET',
      `/platform/activity${before === undefined ? '' : `?before=${encodeURIComponent(before)}`}`,
    ),
};
