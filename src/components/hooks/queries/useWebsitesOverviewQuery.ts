// Fork-only: data for the all-websites overview page.
import { keepPreviousData } from '@tanstack/react-query';
import type { OverviewMetric, OverviewPoint, OverviewStats } from '@/lib/overview';
import { useApi } from '../useApi';
import { useDateParameters } from '../useDateParameters';

export type OverviewStatsWithComparison = OverviewStats & { comparison: OverviewStats };

export interface WebsitesOverviewData {
  totals: OverviewStatsWithComparison;
  websites: (OverviewStatsWithComparison & { id: string; name: string; domain: string | null })[];
  chart: { pageviews: OverviewPoint[]; sessions: OverviewPoint[] };
  pages: OverviewMetric[];
  referrers: OverviewMetric[];
  countries: OverviewMetric[];
}

export function useWebsitesOverviewQuery() {
  const { get, useQuery } = useApi();
  const { startAt, endAt, unit, timezone } = useDateParameters();

  return useQuery<WebsitesOverviewData>({
    queryKey: ['websites:overview', { startAt, endAt, unit, timezone }],
    queryFn: () => get('/overview', { startAt, endAt, unit, timezone }),
    placeholderData: keepPreviousData,
  });
}
