// Fork-only: totals and top lists across every website the signed-in user can see.
import { getCompareDate } from '@/lib/date';
import {
  mapLimit,
  mergeMetrics,
  mergeSeries,
  type OverviewStats,
  sumStats,
  toStats,
} from '@/lib/overview';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { withDateRange } from '@/lib/schema';
import { getAllUserWebsitesIncludingTeamAccess } from '@/queries/prisma/website';
import {
  getPageviewMetrics,
  getPageviewStats,
  getSessionMetrics,
  getSessionStats,
  getWebsiteStats,
} from '@/queries/sql';

// Websites queried at once, so a long list does not take every database connection.
const CONCURRENCY = 4;
const MAX_WEBSITES = 200;
const LIST_LIMIT = 10;

export async function GET(request: Request) {
  const { auth, query, error } = await parseRequest(request, withDateRange());

  if (error) {
    return error();
  }

  if (!auth?.user || auth.shareToken) {
    return unauthorized();
  }

  const { data: websites } = await getAllUserWebsitesIncludingTeamAccess(auth.user.id, {
    pageSize: MAX_WEBSITES,
  });

  const results = await mapLimit(websites, CONCURRENCY, async website => {
    const filters = await getQueryFilters(query, website.id);
    const compare = getCompareDate(
      filters.compare ?? 'prev',
      filters.startDate,
      filters.endDate,
      new Date(),
    );

    const [stats, previous, pageviews, sessions, pages, referrers, countries] = await Promise.all([
      getWebsiteStats(website.id, filters),
      getWebsiteStats(website.id, { ...filters, ...compare }),
      getPageviewStats(website.id, filters),
      getSessionStats(website.id, filters),
      // A website's page paths are its own, so its top rows hold every row of the overall top.
      getPageviewMetrics(website.id, { type: 'path', limit: LIST_LIMIT }, filters),
      getPageviewMetrics(website.id, { type: 'referrer', limit: 50 }, filters),
      getSessionMetrics(website.id, { type: 'country', limit: 50 }, filters),
    ]);

    return {
      website,
      stats: toStats(stats as any),
      previous: toStats(previous as any),
      pageviews: pageviews as { x: unknown; y: unknown }[],
      sessions: sessions as { x: unknown; y: unknown }[],
      pages: pages as { x: unknown; y: unknown }[],
      referrers: referrers as { x: unknown; y: unknown }[],
      countries: countries as { x: unknown; y: unknown }[],
    };
  });

  const domains = Object.fromEntries(websites.map(({ id, domain, name }) => [id, domain || name]));
  const withComparison = (stats: OverviewStats, comparison: OverviewStats) => ({
    ...stats,
    comparison,
  });

  return json({
    totals: withComparison(
      sumStats(results.map(r => r.stats)),
      sumStats(results.map(r => r.previous)),
    ),
    websites: results
      .map(({ website, stats, previous }) => ({
        id: website.id,
        name: website.name,
        domain: website.domain,
        ...withComparison(stats, previous),
      }))
      .sort((a, b) => b.pageviews - a.pageviews || a.name.localeCompare(b.name)),
    chart: {
      pageviews: mergeSeries(results.map(r => r.pageviews)),
      sessions: mergeSeries(results.map(r => r.sessions)),
    },
    pages: mergeMetrics(
      results.map(r => ({ websiteId: r.website.id, rows: r.pages })),
      LIST_LIMIT,
      (path, websiteId) => `${domains[websiteId]}${path}`,
    ),
    referrers: mergeMetrics(
      results.map(r => ({ websiteId: r.website.id, rows: r.referrers })),
      LIST_LIMIT,
    ),
    countries: mergeMetrics(
      results.map(r => ({ websiteId: r.website.id, rows: r.countries })),
      LIST_LIMIT,
    ),
  });
}
