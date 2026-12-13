import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type {
  ChoosePlanRequest,
  FeatureKey,
  PlanCatalogue,
  PlanChangePreview,
  ReportPaymentRequest,
  SubscriptionDetail,
  SubscriptionSummary,
} from '@nayaro/shared';
import { apiClient, setEntitlementChangedHandler } from '@/services/apiClient';
import { useAuthStore } from '@/stores/authStore';

export const SUBSCRIPTION_KEY = ['subscription'] as const;
const SUMMARY_KEY = [...SUBSCRIPTION_KEY, 'summary'] as const;

/**
 * What the restaurant's plan includes, as the server resolves it. The shell
 * uses this to hide what is not included; the server enforces it regardless.
 */
export function useSubscriptionSummary(): UseQueryResult<SubscriptionSummary, Error> {
  const signedIn = useAuthStore((state) => state.status === 'authenticated');
  return useQuery({
    queryKey: SUMMARY_KEY,
    queryFn: () => apiClient.get<SubscriptionSummary>('/subscription/summary'),
    enabled: signedIn,
    staleTime: 5 * 60 * 1000,
    refetchInterval: 30 * 60 * 1000,
  });
}

/**
 * True while the plan is still loading, so a screen never flashes "not in your
 * plan" before the answer arrives. The server is the authority either way.
 */
export function useHasFeature(feature: FeatureKey | undefined, finishOpenWork = false): boolean {
  const { data } = useSubscriptionSummary();
  if (feature === undefined || data === undefined) return true;
  return data.features.includes(feature) || (finishOpenWork && data.blockedFeatures.some((entry) => entry.key === feature && entry.reason === 'READ_ONLY'));
}

/** Refreshes the plan whenever the server refuses a request because of it. */
export function useSubscriptionSync(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    setEntitlementChangedHandler(() => {
      void queryClient.invalidateQueries({ queryKey: SUBSCRIPTION_KEY });
    });
  }, [queryClient]);
}

export function useSubscriptionDetail(): UseQueryResult<SubscriptionDetail, Error> {
  return useQuery({
    queryKey: [...SUBSCRIPTION_KEY, 'detail'],
    queryFn: () => apiClient.get<SubscriptionDetail>('/subscription'),
  });
}

export function usePublicPlans(): UseQueryResult<PlanCatalogue, Error> {
  return useQuery({
    queryKey: ['public-plans'],
    queryFn: () => apiClient.getPublic<PlanCatalogue>('/public/plans'),
    staleTime: 10 * 60 * 1000,
  });
}

export function usePlanPreview(request: ChoosePlanRequest | null): UseQueryResult<PlanChangePreview, Error> {
  return useQuery({
    queryKey: [...SUBSCRIPTION_KEY, 'preview', request?.planCode, request?.interval],
    queryFn: () => apiClient.post<PlanChangePreview>('/subscription/preview', request),
    enabled: request !== null,
  });
}

export function useChoosePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ChoosePlanRequest) => apiClient.post<{ preview: PlanChangePreview; detail: SubscriptionDetail }>('/subscription/choose', request),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SUBSCRIPTION_KEY }),
  });
}

export function useReportPayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ReportPaymentRequest) =>
      apiClient.postWithReceipt<{ detail: SubscriptionDetail }>('/subscription/payments', request),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SUBSCRIPTION_KEY }),
  });
}

export function useDismissTrialNotice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (day: number) => apiClient.post<unknown>(`/subscription/notices/${String(day)}/read`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SUMMARY_KEY }),
  });
}
