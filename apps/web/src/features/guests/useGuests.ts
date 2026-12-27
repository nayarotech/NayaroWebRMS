import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateGuestCampaignRequest,
  CreateGuestRequest,
  GuestCampaignDetail,
  GuestCampaignListResponse,
  GuestCampaignSendRequest,
  GuestOfferKind,
  GuestDetailResponse,
  GuestListResponse,
  GuestLookupResponse,
  GuestMessageDto,
  GuestMessageRequest,
  GuestSegment,
  GuestSettingsDto,
  GuestTablesResponse,
  OrderGuestResponse,
  UpdateGuestSettingsRequest,
} from '@nayaro/shared';
import { apiClient, ApiRequestError } from '@/services/apiClient';
import { billingQueryKey } from '@/features/billing/hooks/useBilling';

export interface CreatedGuest {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly created: boolean;
}

/** A message a person can act on: the server's own for HTTP errors, else a generic one. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError && error.kind === 'http' ? error.message : fallback;
}

export function useGuestList(segment: GuestSegment, search: string) {
  const q = search.trim();
  return useQuery({
    queryKey: ['guests', 'list', segment, q],
    queryFn: () =>
      apiClient.get<GuestListResponse>(
        `/guests?segment=${segment}${q.length > 0 ? `&q=${encodeURIComponent(q)}` : ''}`,
      ),
    placeholderData: (previous) => previous,
    refetchInterval: 60_000,
  });
}

export function useGuestDetail(customerId: string | null) {
  return useQuery({
    queryKey: ['guests', 'detail', customerId],
    queryFn: () => apiClient.get<GuestDetailResponse>(`/guests/${customerId ?? ''}`),
    enabled: customerId !== null,
  });
}

export function useGuestSettings() {
  return useQuery({
    queryKey: ['guests', 'settings'],
    queryFn: () => apiClient.get<GuestSettingsDto>('/guests/settings'),
  });
}

export function useUpdateGuestSettings() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateGuestSettingsRequest) => apiClient.patch<GuestSettingsDto>('/guests/settings', body),
    onSuccess: (settings) => {
      cache.setQueryData(['guests', 'settings'], settings);
    },
    onError: () => {
      // A stale version means someone else saved: show their version.
      void cache.invalidateQueries({ queryKey: ['guests', 'settings'] });
    },
  });
}

export function useGuestTables() {
  return useQuery({
    queryKey: ['guests', 'tables'],
    queryFn: () => apiClient.get<GuestTablesResponse>('/guests/tables'),
  });
}

export function useReissueTableQr() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (tableId: string) => apiClient.post<GuestTablesResponse>(`/guests/tables/${tableId}/reissue`),
    onSuccess: (tables) => {
      cache.setQueryData(['guests', 'tables'], tables);
    },
  });
}

export function useRecordGuestMessage() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ customerId, ...body }: GuestMessageRequest & { customerId: string }) =>
      apiClient.post<GuestMessageDto>(`/guests/${customerId}/messages`, body),
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: ['guests', 'list'] });
      void cache.invalidateQueries({ queryKey: ['guests', 'detail'] });
    },
  });
}

export function useGuestLookup(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['guests', 'lookup', term],
    queryFn: () => apiClient.get<GuestLookupResponse>(`/guests/lookup?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
    placeholderData: (previous) => previous,
  });
}

export function useOrderGuest(orderId: string) {
  return useQuery({
    queryKey: ['guests', 'order', orderId],
    queryFn: () => apiClient.get<OrderGuestResponse>(`/orders/${orderId}/guest`),
    enabled: orderId.length > 0,
    refetchInterval: 20_000,
  });
}

export function useSetOrderGuest(orderId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (customerId: string | null) =>
      apiClient.post<OrderGuestResponse>(`/orders/${orderId}/guest`, { customerId }),
    onSuccess: (result) => {
      cache.setQueryData(['guests', 'order', orderId], result);
    },
  });
}

export function useCreateGuest() {
  return useMutation({
    mutationFn: (body: CreateGuestRequest) => apiClient.post<CreatedGuest>('/guests', body),
  });
}

/** Apply or remove a guest offer; the bill's total changes, so it is refetched. */
export function useGuestOffer(orderId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (kind: GuestOfferKind | null) =>
      kind === null
        ? apiClient.delete<OrderGuestResponse>(`/orders/${orderId}/guest/offer`)
        : apiClient.post<OrderGuestResponse>(`/orders/${orderId}/guest/offer`, { kind }),
    onSuccess: (result) => {
      cache.setQueryData(['guests', 'order', orderId], result);
    },
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: billingQueryKey(orderId) });
      void cache.invalidateQueries({ queryKey: ['guests', 'order', orderId] });
    },
  });
}

export function useGuestCampaigns() {
  return useQuery({
    queryKey: ['guests', 'campaigns'],
    queryFn: () => apiClient.get<GuestCampaignListResponse>('/guests/campaigns'),
  });
}

export function useGuestCampaign(campaignId: string | null) {
  return useQuery({
    queryKey: ['guests', 'campaigns', campaignId],
    queryFn: () => apiClient.get<GuestCampaignDetail>(`/guests/campaigns/${campaignId ?? ''}`),
    enabled: campaignId !== null,
  });
}

export function useCreateGuestCampaign() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateGuestCampaignRequest) => apiClient.post<GuestCampaignDetail>('/guests/campaigns', body),
    onSuccess: (detail) => {
      cache.setQueryData(['guests', 'campaigns', detail.campaign.id], detail);
      void cache.invalidateQueries({ queryKey: ['guests', 'campaigns'], exact: true });
    },
  });
}

export function useRecordCampaignMessage(campaignId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (body: GuestCampaignSendRequest) =>
      apiClient.post<GuestMessageDto>(`/guests/campaigns/${campaignId}/messages`, body),
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: ['guests', 'campaigns'] });
      void cache.invalidateQueries({ queryKey: ['guests', 'list'] });
    },
  });
}
