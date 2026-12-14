import { z } from 'zod';
import { dateRangeParams } from '@/lib/schema';
import { defineOperation } from '@/openapi/operation';
import {
  badRequestResponse,
  jsonResponse,
  serverErrorResponse,
  unauthorizedResponse,
} from '@/openapi/schemas';

const totalsSchema = z.object({
  gross: z.number(),
  net: z.number(),
  refunds: z.number(),
  disputes: z.number(),
  fees: z.number(),
  payments: z.number(),
});

const statsSchema = z
  .object({
    currencies: z.array(z.string()).describe('Currencies seen, busiest first.'),
    totals: z.record(z.string(), totalsSchema).describe('Totals per currency, in whole units.'),
    comparison: z.record(z.string(), totalsSchema).describe('Totals for the comparison period.'),
    chart: z.record(
      z.string(),
      z.array(z.object({ t: z.string(), gross: z.number(), net: z.number() })),
    ),
    mrr: z
      .record(z.string(), z.object({ amount: z.number(), subscriptions: z.number() }))
      .nullable(),
    newCustomers: z.number().nullable(),
    charges: z.array(z.record(z.string(), z.unknown())).nullable(),
    truncated: z.boolean(),
    missingPermissions: z.array(z.string()),
    visitors: z.number(),
    previousVisitors: z.number(),
  })
  .meta({ id: 'StripeStats' });

// Internal, like the connection routes: see ../contract.ts.
const getStripeStatsOperation = defineOperation({
  method: 'get',
  path: '/api/websites/{websiteId}/stripe/stats',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'getWebsiteStripeStats',
    summary: 'Get Stripe revenue for a website',
    description:
      'Reads payments, refunds, fees and MRR from the connected Stripe account for the date range, with visitors from the same range.',
    tags: ['Websites'],
    requestParams: {
      path: z.object({ websiteId: z.string().describe('ID of the website.') }),
      query: z.object(dateRangeParams),
    },
    responses: {
      '200': jsonResponse(statsSchema, 'Stripe revenue for the range.'),
      '400': badRequestResponse,
      '401': unauthorizedResponse,
      '500': serverErrorResponse,
    },
  },
});

export const operations = [getStripeStatsOperation] as const;
