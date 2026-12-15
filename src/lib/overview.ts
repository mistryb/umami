// Fork-only: helpers for the all-websites overview (src/app/api/overview).

export interface OverviewStats {
  pageviews: number;
  visitors: number;
  visits: number;
  bounces: number;
  totaltime: number;
}

export interface OverviewPoint {
  x: string;
  y: number;
}

export interface OverviewMetric {
  x: string;
  y: number;
  websiteId?: string;
}

export const EMPTY_STATS: OverviewStats = {
  pageviews: 0,
  visitors: 0,
  visits: 0,
  bounces: 0,
  totaltime: 0,
};

/** Reads a stats row (bigints and strings from the database) as plain numbers. */
export function toStats(row?: Partial<Record<keyof OverviewStats, unknown>> | null): OverviewStats {
  return {
    pageviews: Number(row?.pageviews) || 0,
    visitors: Number(row?.visitors) || 0,
    visits: Number(row?.visits) || 0,
    bounces: Number(row?.bounces) || 0,
    totaltime: Number(row?.totaltime) || 0,
  };
}

/**
 * Adds stats across websites. Sessions belong to one website, so visitors and visits add up
 * without double counting; someone who visits two of your sites counts once on each.
 */
export function sumStats(items: OverviewStats[]): OverviewStats {
  return items.reduce(
    (total, item) => ({
      pageviews: total.pageviews + item.pageviews,
      visitors: total.visitors + item.visitors,
      visits: total.visits + item.visits,
      bounces: total.bounces + item.bounces,
      totaltime: total.totaltime + item.totaltime,
    }),
    { ...EMPTY_STATS },
  );
}

/** Adds time series from several websites bucket by bucket, in bucket order. */
export function mergeSeries(series: { x: unknown; y: unknown }[][]): OverviewPoint[] {
  const buckets = new Map<string, number>();

  for (const points of series) {
    for (const { x, y } of points ?? []) {
      const key = x instanceof Date ? x.toISOString() : String(x);
      buckets.set(key, (buckets.get(key) ?? 0) + (Number(y) || 0));
    }
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([x, y]) => ({ x, y }));
}

/**
 * Adds metric rows that share a label across websites (a referrer, a country), keeps the
 * largest `limit`, and keeps the website a row came from when only one website had it.
 */
export function mergeMetrics(
  lists: { websiteId: string; rows: { x: unknown; y: unknown }[] }[],
  limit: number,
  getLabel: (x: string, websiteId: string) => string = x => x,
): OverviewMetric[] {
  const merged = new Map<string, OverviewMetric>();

  for (const { websiteId, rows } of lists) {
    for (const { x, y } of rows ?? []) {
      const label = getLabel(x == null ? '' : String(x), websiteId);
      const current = merged.get(label);

      if (current) {
        current.y += Number(y) || 0;

        if (current.websiteId !== websiteId) {
          current.websiteId = undefined;
        }
      } else {
        merged.set(label, { x: label, y: Number(y) || 0, websiteId });
      }
    }
  }

  return [...merged.values()].sort((a, b) => b.y - a.y).slice(0, limit);
}

/** Runs `fn` over `items`, at most `limit` at a time, keeping the order of `items`. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;

  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return results;
}
