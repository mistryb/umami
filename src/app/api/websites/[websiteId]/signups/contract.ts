import { z } from 'zod';
import { defineOperation } from '@/openapi/operation';
import {
  badRequestResponse,
  jsonResponse,
  okSchema,
  serverErrorResponse,
  unauthorizedResponse,
} from '@/openapi/schemas';

// Internal: the dashboard's Sign-ups page and settings use these. They are kept out of the
// public API client and MCP tools, since they handle a token for the website's own app.

const websiteIdParams = z.object({
  websiteId: z.string().describe('ID of the website.'),
});

const connectionSchema = z
  .object({
    connected: z.boolean(),
    connection: z
      .object({
        url: z.string().describe("The sign-ups endpoint on the website's app."),
        tokenHint: z.string().describe("The token's last four characters."),
        connectedAt: z.string(),
      })
      .nullable(),
  })
  .meta({ id: 'SignupsConnection' });

const getSignupsConnectionOperation = defineOperation({
  method: 'get',
  path: '/api/websites/{websiteId}/signups',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'getWebsiteSignupsConnection',
    summary: 'Get the sign-ups endpoint of a website',
    description: 'Returns whether a sign-ups endpoint is connected, without its token.',
    tags: ['Websites'],
    requestParams: { path: websiteIdParams },
    responses: {
      '200': jsonResponse(connectionSchema, 'The sign-ups connection.'),
      '401': unauthorizedResponse,
    },
  },
});

const saveSignupsConnectionOperation = defineOperation({
  method: 'post',
  path: '/api/websites/{websiteId}/signups',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'saveWebsiteSignupsConnection',
    summary: 'Connect a sign-ups endpoint to a website',
    description:
      "Calls the website's sign-ups endpoint with the token, then stores both, the token encrypted.",
    tags: ['Websites'],
    requestParams: { path: websiteIdParams },
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: z.object({
            url: z
              .string()
              .describe('The endpoint URL, e.g. https://example.com/api/umami/signups.'),
            token: z.string().describe('The bearer token the endpoint expects.'),
          }),
        },
      },
    },
    responses: {
      '200': jsonResponse(connectionSchema, 'Sign-ups endpoint connected.'),
      '400': badRequestResponse,
      '401': unauthorizedResponse,
      '500': serverErrorResponse,
    },
  },
});

const deleteSignupsConnectionOperation = defineOperation({
  method: 'delete',
  path: '/api/websites/{websiteId}/signups',
  audience: 'internal',
  auth: 'bearer',
  operation: {
    operationId: 'deleteWebsiteSignupsConnection',
    summary: 'Disconnect the sign-ups endpoint of a website',
    description: 'Deletes the stored endpoint and token.',
    tags: ['Websites'],
    requestParams: { path: websiteIdParams },
    responses: {
      '200': jsonResponse(okSchema, 'Sign-ups endpoint disconnected.'),
      '401': unauthorizedResponse,
    },
  },
});

export const operations = [
  getSignupsConnectionOperation,
  saveSignupsConnectionOperation,
  deleteSignupsConnectionOperation,
] as const;
