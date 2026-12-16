// Fork-only: sign-ups read from each website's own app.
import { keepPreviousData } from '@tanstack/react-query';
import type { SignupsConnection, SignupsReport } from '@/lib/signups';
import { useApi } from '../useApi';
import { useDateParameters } from '../useDateParameters';
import { useDateRange } from '../useDateRange';

export interface SignupsConnectionData {
  connected: boolean;
  connection: SignupsConnection | null;
}

export interface SignupsStatsData extends SignupsReport {
  visitors: number;
  previousVisitors: number;
}

export interface SignupsTotals {
  newUsers: number;
  previousNewUsers: number;
  total: number;
  previousTotal: number;
  visitors: number;
  previousVisitors: number;
}

export interface OverviewSignupsData {
  totals: SignupsTotals;
  websites: (SignupsTotals & {
    id: string;
    name: string;
    domain: string | null;
    error: string | null;
  })[];
  chart: { websiteId: string; name: string; data: { x: string; y: number }[] }[];
  unconnected: number;
}

export interface SignupsQueryError extends Error {
  code?: string;
  status?: number;
}

export function useSignupsConnectionQuery(websiteId: string) {
  const { get, useQuery } = useApi();

  return useQuery<SignupsConnectionData, SignupsQueryError>({
    queryKey: ['signups:connection', { websiteId }],
    queryFn: () => get(`/websites/${websiteId}/signups`),
    enabled: !!websiteId,
    retry: false,
  });
}

export function useSignupsStatsQuery(websiteId: string, options?: { enabled?: boolean }) {
  const { get, useQuery } = useApi();
  const { startAt, endAt, unit, timezone } = useDateParameters();
  const { compare } = useDateRange();

  return useQuery<SignupsStatsData, SignupsQueryError>({
    queryKey: ['signups:stats', { websiteId, startAt, endAt, unit, timezone, compare }],
    queryFn: () =>
      get(`/websites/${websiteId}/signups/stats`, { startAt, endAt, unit, timezone, compare }),
    enabled: !!websiteId && (options?.enabled ?? true),
    placeholderData: keepPreviousData,
    // A wrong token or URL does not fix itself on retry.
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

export function useOverviewSignupsQuery() {
  const { get, useQuery } = useApi();
  const { startAt, endAt, unit, timezone } = useDateParameters();

  return useQuery<OverviewSignupsData, SignupsQueryError>({
    queryKey: ['signups:overview', { startAt, endAt, unit, timezone }],
    queryFn: () => get('/overview/signups', { startAt, endAt, unit, timezone }),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}
