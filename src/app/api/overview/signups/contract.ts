import { z } from 'zod';
import { dateRangeParams } from '@/lib/schema';
import { defineOperation } from '@/openapi/operation';
import { badRequestResponse, jsonResponse, unauthorizedResponse } from '@/openapi/schemas';

const totalsShape = {
  newUsers: z.number().describe('Sign-ups in the range.'),
  previousNewUsers: z.number().describe('Sign-ups in the comparison range.'),
  total: z.number().describe('Users at the end of the range.'),
  previousTotal: z.number().describe('Users at the end of the comparison range.'),
  visitors: z.number(),
};

const overviewSignupsSchema = z
  .object({
    totals: z
      .object({ ...totalsShape, previousVisitors: z.number() })
      .describe('Websites that answered, added together.'),
    websites: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          domain: z.string().nullable(),
          ...totalsShape,
          previousVisitors: z.number(),
          error: z.string().nullable().describe("Why the website's app could not be read."),
        }),
      )
      .describe('Each connected website, most sign-ups first.'),
    chart: z.array(
      z.object({
        websiteId: z.string(),
        name: z.string(),
        data: z.array(z.object({ x: z.string(), y: z.number() })),
      }),
    ),
    unconnected: z.number().describe('Websites with no sign-ups endpoint connected.'),
  })
  .meta({ id: 'WebsitesOverviewSignups' });

// Fork-only and internal: an aggregate for the signed-in user's own overview page.
const getOverviewSignupsOperation = defineOperation({
  method: 'get',
  path: '/api/overview/signups',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'getWebsitesOverviewSignups',
    summary: 'Get sign-ups across all my websites',
    description:
      'Reads new and total users from the app behind every website the signed-in user can see that has a sign-ups endpoint connected, and adds them up.',
    tags: ['Websites'],
    requestParams: {
      query: z.object(dateRangeParams),
    },
    responses: {
      '200': jsonResponse(overviewSignupsSchema, 'Sign-ups across websites for the range.'),
      '400': badRequestResponse,
      '401': unauthorizedResponse,
    },
  },
});

export const operations = [getOverviewSignupsOperation] as const;
