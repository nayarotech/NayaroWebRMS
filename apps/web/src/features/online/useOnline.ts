import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  ONLINE_ORDER_EVENT,
  type OnlineMenuItemsResponse,
  type OnlineOrderDto,
  type OnlineOrderEventPayload,
  type OnlineOrdersResponse,
  type OnlineSettingsResponse,
  type UpdateOnlineMenuRequest,
  type UpdateOnlineSettingsRequest,
} from '@nayaro/shared';
import { apiClient } from '@/services/apiClient';
import { subscribeToRealtimeEvent } from '@/services/socket';

export const ONLINE_KEY = ['online'] as const;
const SETTINGS_KEY = [...ONLINE_KEY, 'settings'] as const;
const MENU_KEY = [...ONLINE_KEY, 'menu'] as const;
const ordersKey = (scope: 'pending' | 'recent') => [...ONLINE_KEY, 'orders', scope] as const;

export function useOnlineSettings(): UseQueryResult<OnlineSettingsResponse, Error> {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: () => apiClient.get<OnlineSettingsResponse>('/online/settings') });
}

export function useSaveOnlineSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: UpdateOnlineSettingsRequest) =>
      apiClient.patch<OnlineSettingsResponse>('/online/settings', settings),
    onSuccess: (data) => {
      queryClient.setQueryData(SETTINGS_KEY, data);
    },
  });
}

export function useOnlineMenu(): UseQueryResult<OnlineMenuItemsResponse, Error> {
  return useQuery({ queryKey: MENU_KEY, queryFn: () => apiClient.get<OnlineMenuItemsResponse>('/online/menu') });
}

export function useUpdateOnlineMenu() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateOnlineMenuRequest) => apiClient.patch<OnlineMenuItemsResponse>('/online/menu', body),
    onSuccess: (data) => {
      queryClient.setQueryData(MENU_KEY, data);
    },
  });
}

export function useOnlineOrders(scope: 'pending' | 'recent', enabled = true): UseQueryResult<OnlineOrdersResponse, Error> {
  return useQuery({
    queryKey: ordersKey(scope),
    queryFn: () => apiClient.get<OnlineOrdersResponse>(`/online/orders?scope=${scope}`),
    enabled,
    // A fallback for a dropped socket: a guest waiting on an order must not be forgotten.
    refetchInterval: scope === 'pending' ? 20_000 : 60_000,
  });
}

export function useDecideOnlineOrder() {
  const queryClient = useQueryClient();
  const settle = (): void => {
    void queryClient.invalidateQueries({ queryKey: [...ONLINE_KEY, 'orders'] });
  };
  return {
    accept: useMutation({
      mutationFn: (id: string) =>
        apiClient.post<{ order: OnlineOrderDto; sentToKitchen: boolean }>(`/online/orders/${id}/accept`),
      onSettled: settle,
    }),
    decline: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        apiClient.post<{ order: OnlineOrderDto }>(`/online/orders/${id}/decline`, { reason }),
      onSettled: settle,
    }),
  };
}

/** Refreshes the queues the moment a guest orders or another terminal decides. */
export function useOnlineRealtime(onPlaced?: (payload: OnlineOrderEventPayload) => void): void {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      subscribeToRealtimeEvent<OnlineOrderEventPayload>(ONLINE_ORDER_EVENT, (payload) => {
        void queryClient.invalidateQueries({ queryKey: [...ONLINE_KEY, 'orders'] });
        if (payload.kind === 'placed') onPlaced?.(payload);
      }),
    [queryClient, onPlaced],
  );
}
