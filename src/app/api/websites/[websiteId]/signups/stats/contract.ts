import { z } from 'zod';
import { dateRangeParams } from '@/lib/schema';
import { defineOperation } from '@/openapi/operation';
import {
  badRequestResponse,
  jsonResponse,
  serverErrorResponse,
  unauthorizedResponse,
} from '@/openapi/schemas';

const statsSchema = z
  .object({
    newUsers: z.number().describe('Sign-ups in the range.'),
    previousNewUsers: z.number().describe('Sign-ups in the comparison range.'),
    total: z.number().describe('Users at the end of the range.'),
    previousTotal: z.number().describe('Users at the end of the comparison range.'),
    chart: z.array(z.object({ x: z.string(), y: z.number() })),
    visitors: z.number(),
    previousVisitors: z.number(),
  })
  .meta({ id: 'SignupsStats' });

// Internal, like the connection routes: see ../contract.ts.
const getSignupsStatsOperation = defineOperation({
  method: 'get',
  path: '/api/websites/{websiteId}/signups/stats',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'getWebsiteSignupsStats',
    summary: 'Get sign-ups for a website',
    description:
      "Reads new and total users for the date range from the website's own app, with visitors from the same range.",
    tags: ['Websites'],
    requestParams: {
      path: z.object({ websiteId: z.string().describe('ID of the website.') }),
      query: z.object(dateRangeParams),
    },
    responses: {
      '200': jsonResponse(statsSchema, 'Sign-ups for the range.'),
      '400': badRequestResponse,
      '401': unauthorizedResponse,
      '500': serverErrorResponse,
    },
  },
});

export const operations = [getSignupsStatsOperation] as const;
