import { z } from 'zod';
import { defineOperation } from '@/openapi/operation';
import {
  badRequestResponse,
  jsonResponse,
  okSchema,
  serverErrorResponse,
  unauthorizedResponse,
} from '@/openapi/schemas';

// Internal: the dashboard's Stripe page and settings use these. They are kept out of the
// public API client and MCP tools, since they handle a Stripe key and the business's revenue.

const websiteIdParams = z.object({
  websiteId: z.string().describe('ID of the website.'),
});

const connectionSchema = z
  .object({
    connected: z.boolean(),
    connection: z
      .object({
        accountId: z.string().nullable(),
        accountName: z.string().nullable(),
        livemode: z.boolean(),
        keyHint: z.string().describe('The key prefix and last four characters.'),
        connectedAt: z.string(),
      })
      .nullable(),
  })
  .meta({ id: 'StripeConnection' });

const getStripeConnectionOperation = defineOperation({
  method: 'get',
  path: '/api/websites/{websiteId}/stripe',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'getWebsiteStripeConnection',
    summary: 'Get the Stripe connection of a website',
    description: 'Returns whether a Stripe account is connected, without the key itself.',
    tags: ['Websites'],
    requestParams: { path: websiteIdParams },
    responses: {
      '200': jsonResponse(connectionSchema, 'The Stripe connection.'),
      '401': unauthorizedResponse,
    },
  },
});

const saveStripeConnectionOperation = defineOperation({
  method: 'post',
  path: '/api/websites/{websiteId}/stripe',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'saveWebsiteStripeConnection',
    summary: 'Connect Stripe to a website',
    description:
      'Checks a Stripe secret or restricted key against Stripe, then stores it encrypted.',
    tags: ['Websites'],
    requestParams: { path: websiteIdParams },
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: z.object({
            apiKey: z.string().describe('A Stripe secret (sk_) or restricted (rk_) key.'),
          }),
        },
      },
    },
    responses: {
      '200': jsonResponse(connectionSchema, 'Stripe connected.'),
      '400': badRequestResponse,
      '401': unauthorizedResponse,
      '500': serverErrorResponse,
    },
  },
});

const deleteStripeConnectionOperation = defineOperation({
  method: 'delete',
  path: '/api/websites/{websiteId}/stripe',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'deleteWebsiteStripeConnection',
    summary: 'Disconnect Stripe from a website',
    description: 'Deletes the stored Stripe key.',
    tags: ['Websites'],
    requestParams: { path: websiteIdParams },
    responses: {
      '200': jsonResponse(okSchema, 'Stripe disconnected.'),
      '401': unauthorizedResponse,
    },
  },
});

export const operations = [
  getStripeConnectionOperation,
  saveStripeConnectionOperation,
  deleteStripeConnectionOperation,
] as const;
