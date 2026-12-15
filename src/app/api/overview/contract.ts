import { z } from 'zod';
import { dateRangeParams } from '@/lib/schema';
import { defineOperation } from '@/openapi/operation';
import { badRequestResponse, jsonResponse, unauthorizedResponse } from '@/openapi/schemas';

const statsShape = {
  pageviews: z.number(),
  visitors: z.number(),
  visits: z.number(),
  bounces: z.number(),
  totaltime: z.number().describe('Total visit time in seconds.'),
};

const statsSchema = z.object({
  ...statsShape,
  comparison: z.object(statsShape).describe('Totals for the comparison period.'),
});

const pointSchema = z.object({ x: z.string(), y: z.number() });

const metricSchema = z.object({
  x: z.string(),
  y: z.number(),
  websiteId: z.string().optional().describe('Set when the row comes from one website only.'),
});

const overviewSchema = z
  .object({
    totals: statsSchema.describe('All websites added together.'),
    websites: z
      .array(
        statsSchema.extend({
          id: z.string(),
          name: z.string(),
          domain: z.string().nullable(),
        }),
      )
      .describe('Each website, busiest first.'),
    chart: z.object({ pageviews: z.array(pointSchema), sessions: z.array(pointSchema) }),
    pages: z.array(metricSchema).describe('Top pages, as domain and path.'),
    referrers: z.array(metricSchema),
    countries: z.array(metricSchema),
  })
  .meta({ id: 'WebsitesOverview' });

// Fork-only and internal: an aggregate for the signed-in user's own overview page.
const getOverviewOperation = defineOperation({
  method: 'get',
  path: '/api/overview',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'getWebsitesOverview',
    summary: 'Get traffic across all my websites',
    description:
      "Adds up views, visitors, visits, bounces and visit time across every website the signed-in user can see, with each website's own figures and the top pages, referrers and countries overall.",
    tags: ['Websites'],
    requestParams: {
      query: z.object(dateRangeParams),
    },
    responses: {
      '200': jsonResponse(overviewSchema, 'Traffic across all websites for the range.'),
      '400': badRequestResponse,
      '401': unauthorizedResponse,
    },
  },
});

export const operations = [getOverviewOperation] as const;
