// Fork-only: sign-ups across every website the signed-in user can see that has a sign-ups
// endpoint connected.
import { getCompareDate } from '@/lib/date';
import { mapLimit } from '@/lib/overview';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { withDateRange } from '@/lib/schema';
import { getConnectedWebsiteIds, getSignupsReport, SignupsError } from '@/lib/signups';
import { getAllUserWebsitesIncludingTeamAccess } from '@/queries/prisma/website';
import { getWebsiteStats } from '@/queries/sql';

// Apps are called a few at a time, so one slow app does not hold up the rest for long.
const CONCURRENCY = 6;
const MAX_WEBSITES = 200;

export async function GET(request: Request) {
  const { auth, query, error } = await parseRequest(request, withDateRange());

  if (error) {
    return error();
  }

  if (!auth?.user || auth.shareToken) {
    return unauthorized();
  }

  const { data: allWebsites } = await getAllUserWebsitesIncludingTeamAccess(auth.user.id, {
    pageSize: MAX_WEBSITES,
  });
  const connected = await getConnectedWebsiteIds(allWebsites.map(({ id }) => id));
  const websites = allWebsites.filter(({ id }) => connected.has(id));

  const results = await mapLimit(websites, CONCURRENCY, async website => {
    const filters = await getQueryFilters(query, website.id);
    const { startDate, endDate, unit = 'day', timezone = 'UTC' } = filters;
    const compare = getCompareDate(filters.compare ?? 'prev', startDate, endDate, new Date());
    const row = { id: website.id, name: website.name, domain: website.domain };

    try {
      const [report, visitors, previousVisitors] = await Promise.all([
        getSignupsReport(website.id, {
          startDate,
          endDate,
          compareStartDate: compare.startDate,
          compareEndDate: compare.endDate,
          unit,
          timezone,
        }),
        getWebsiteStats(website.id, filters) as any,
        getWebsiteStats(website.id, { ...filters, ...compare }) as any,
      ]);

      if (!report) {
        return null;
      }

      return {
        ...row,
        ...report,
        visitors: Number(visitors?.visitors) || 0,
        previousVisitors: Number(previousVisitors?.visitors) || 0,
        error: null as string | null,
      };
    } catch (e) {
      // One app being down should not hide the others.
      return {
        ...row,
        newUsers: 0,
        previousNewUsers: 0,
        total: 0,
        previousTotal: 0,
        chart: [] as { x: string; y: number }[],
        visitors: 0,
        previousVisitors: 0,
        error: e instanceof SignupsError ? e.message : 'Could not read sign-ups.',
      };
    }
  });

  const rows = results
    .filter(row => row !== null)
    .sort((a, b) => b.newUsers - a.newUsers || b.total - a.total || a.name.localeCompare(b.name));
  const ok = rows.filter(row => !row.error);
  const sum = (key: 'newUsers' | 'previousNewUsers' | 'total' | 'previousTotal' | 'visitors') =>
    ok.reduce((total, row) => total + row[key], 0);

  return json({
    totals: {
      newUsers: sum('newUsers'),
      previousNewUsers: sum('previousNewUsers'),
      total: sum('total'),
      previousTotal: sum('previousTotal'),
      visitors: sum('visitors'),
      previousVisitors: ok.reduce((total, row) => total + row.previousVisitors, 0),
    },
    websites: rows.map(({ chart: _chart, ...row }) => row),
    // One series per website, so the chart can stack them.
    chart: rows
      .filter(row => !row.error)
      .map(({ id, name, chart }) => ({ websiteId: id, name, data: chart })),
    unconnected: allWebsites.length - websites.length,
  });
}
