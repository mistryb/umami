import { getCompareDate } from '@/lib/date';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { badRequest, json, serverError, unauthorized } from '@/lib/response';
import { withDateRange } from '@/lib/schema';
import { getStripeReport, StripeError } from '@/lib/stripe';
import { getWebsiteStats } from '@/queries/sql';
import { canViewStripe } from '../permissions';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { auth, query, error } = await parseRequest(request, withDateRange());

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canViewStripe(auth, websiteId))) {
    return unauthorized();
  }

  const filters = await getQueryFilters(query, websiteId);
  const { startDate, endDate, unit = 'day', timezone = 'UTC' } = filters;
  const compare = getCompareDate(filters.compare ?? 'prev', startDate, endDate, new Date());

  try {
    const [report, visitors, previousVisitors] = await Promise.all([
      getStripeReport(websiteId, {
        startDate,
        endDate,
        compareStartDate: compare.startDate,
        compareEndDate: compare.endDate,
        unit,
        timezone,
      }),
      // Visitors over the same ranges, so revenue can be read per visitor.
      getWebsiteStats(websiteId, filters) as any,
      getWebsiteStats(websiteId, { ...filters, ...compare }) as any,
    ]);

    if (!report) {
      return badRequest({ message: 'Stripe is not connected.', code: 'not_connected' });
    }

    return json({
      ...report,
      visitors: Number(visitors?.visitors) || 0,
      previousVisitors: Number(previousVisitors?.visitors) || 0,
    });
  } catch (e) {
    if (e instanceof StripeError && e.status < 500) {
      return badRequest({ message: `Stripe: ${e.message}`, code: 'stripe_error' });
    }

    return serverError(e);
  }
}
