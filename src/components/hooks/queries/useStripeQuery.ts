import { keepPreviousData } from '@tanstack/react-query';
import type { StripeConnection, StripeReport } from '@/lib/stripe';
import { useApi } from '../useApi';
import { useDateParameters } from '../useDateParameters';
import { useDateRange } from '../useDateRange';

export interface StripeConnectionData {
  connected: boolean;
  connection: StripeConnection | null;
}

export interface StripeStatsData extends StripeReport {
  visitors: number;
  previousVisitors: number;
}

export interface StripeQueryError extends Error {
  code?: string;
  status?: number;
}

export function useStripeConnectionQuery(websiteId: string) {
  const { get, useQuery } = useApi();

  return useQuery<StripeConnectionData, StripeQueryError>({
    queryKey: ['stripe:connection', { websiteId }],
    queryFn: () => get(`/websites/${websiteId}/stripe`),
    enabled: !!websiteId,
    retry: false,
  });
}

export function useStripeStatsQuery(websiteId: string, options?: { enabled?: boolean }) {
  const { get, useQuery } = useApi();
  const { startAt, endAt, unit, timezone } = useDateParameters();
  const { compare } = useDateRange();

  return useQuery<StripeStatsData, StripeQueryError>({
    queryKey: ['stripe:stats', { websiteId, startAt, endAt, unit, timezone, compare }],
    queryFn: () =>
      get(`/websites/${websiteId}/stripe/stats`, { startAt, endAt, unit, timezone, compare }),
    enabled: !!websiteId && (options?.enabled ?? true),
    placeholderData: keepPreviousData,
    // Stripe errors (a revoked key, a missing permission) do not fix themselves on retry.
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}
