import { getCompareDate } from '@/lib/date';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { badRequest, json, serverError, unauthorized } from '@/lib/response';
import { withDateRange } from '@/lib/schema';
import { getSignupsReport, SignupsError } from '@/lib/signups';
import { getWebsiteStats } from '@/queries/sql';
import { canViewSignups } from '../permissions';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { auth, query, error } = await parseRequest(request, withDateRange());

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canViewSignups(auth, websiteId))) {
    return unauthorized();
  }

  const filters = await getQueryFilters(query, websiteId);
  const { startDate, endDate, unit = 'day', timezone = 'UTC' } = filters;
  const compare = getCompareDate(filters.compare ?? 'prev', startDate, endDate, new Date());

  try {
    const [report, visitors, previousVisitors] = await Promise.all([
      getSignupsReport(websiteId, {
        startDate,
        endDate,
        compareStartDate: compare.startDate,
        compareEndDate: compare.endDate,
        unit,
        timezone,
      }),
      // Visitors over the same ranges, so sign-ups can be read per visitor.
      getWebsiteStats(websiteId, filters) as any,
      getWebsiteStats(websiteId, { ...filters, ...compare }) as any,
    ]);

    if (!report) {
      return badRequest({ message: 'No sign-ups endpoint is connected.', code: 'not_connected' });
    }

    return json({
      ...report,
      visitors: Number(visitors?.visitors) || 0,
      previousVisitors: Number(previousVisitors?.visitors) || 0,
    });
  } catch (e) {
    if (e instanceof SignupsError) {
      return badRequest({ message: e.message, code: 'endpoint_error' });
    }

    return serverError(e);
  }
}
