import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CbmsSettingsDto,
  CreditNoteDto,
  SalesRegisterResponse,
  SaveCbmsSettingsRequest,
} from '@nayaro/shared';
import { apiClient } from '@/services/apiClient';

/** IRD compliance: credit notes, the sales register, CBMS and backups. */

export const complianceKeys = {
  creditNote: (id: string) => ['compliance', 'credit-note', id] as const,
  register: (from: string, to: string) => ['compliance', 'sales-register', from, to] as const,
  cbms: ['compliance', 'cbms'] as const,
};

export function issueCreditNote(invoiceId: string, reason: string): Promise<{ creditNote: CreditNoteDto }> {
  return apiClient.post<{ creditNote: CreditNoteDto }>(`/invoices/${invoiceId}/credit-notes`, { reason });
}

export function useCreditNote(id: string | null) {
  return useQuery({
    queryKey: complianceKeys.creditNote(id ?? ''),
    queryFn: () => apiClient.get<{ creditNote: CreditNoteDto }>(`/credit-notes/${id ?? ''}`),
    enabled: id !== null,
    select: (data) => data.creditNote,
  });
}

export function useSalesRegister(from: string, to: string) {
  return useQuery({
    queryKey: complianceKeys.register(from, to),
    queryFn: () =>
      apiClient.get<SalesRegisterResponse>(
        `/reports/sales-register?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    placeholderData: (previous) => previous,
  });
}

export function useCbmsSettings() {
  return useQuery({
    queryKey: complianceKeys.cbms,
    queryFn: () => apiClient.get<{ cbms: CbmsSettingsDto }>('/compliance/cbms'),
    select: (data) => data.cbms,
  });
}

export function useSaveCbms() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (request: SaveCbmsSettingsRequest) =>
      apiClient.put<{ cbms: CbmsSettingsDto }>('/compliance/cbms', request),
    onSuccess: (data) => {
      client.setQueryData(complianceKeys.cbms, data);
    },
  });
}

export function useSyncCbms() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiClient.post<{ result: { synced: number; failed: number }; cbms: CbmsSettingsDto }>('/compliance/cbms/sync'),
    onSuccess: (data) => {
      client.setQueryData(complianceKeys.cbms, { cbms: data.cbms });
      void client.invalidateQueries({ queryKey: ['compliance', 'sales-register'] });
    },
  });
}

export const downloads = {
  salesRegister: (from: string, to: string) =>
    apiClient.download(
      `/reports/sales-register/export?from=${from}&to=${to}`,
      `sales-register_${from}_${to}.xlsx`,
    ),
  auditTrail: (from: string, to: string) =>
    apiClient.download(`/audit-log/export?from=${from}&to=${to}`, `audit-trail_${from}_${to}.xlsx`),
  backup: () =>
    apiClient.download('/compliance/backup', `nayaro-backup_${new Date().toISOString().slice(0, 10)}.json`),
};
