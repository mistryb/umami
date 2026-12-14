import { z } from 'zod';
import { parseRequest } from '@/lib/request';
import { badRequest, json, ok, serverError, unauthorized } from '@/lib/response';
import {
  deleteStripeConnection,
  getStripeConnection,
  isStripeKey,
  StripeError,
  saveStripeConnection,
} from '@/lib/stripe';
import { canUpdateWebsite } from '@/permissions';
import { canViewStripe } from './permissions';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { auth, error } = await parseRequest(request);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canViewStripe(auth, websiteId))) {
    return unauthorized();
  }

  const connection = await getStripeConnection(websiteId);

  return json({ connected: !!connection, connection });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const schema = z.object({
    apiKey: z.string().trim().min(1).max(255),
  });

  const { auth, body, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canUpdateWebsite(auth, websiteId))) {
    return unauthorized();
  }

  const { apiKey } = body;

  if (!isStripeKey(apiKey)) {
    return badRequest({
      message:
        'Enter a Stripe secret key (sk_…) or restricted key (rk_…). Publishable keys cannot read data.',
    });
  }

  try {
    const connection = await saveStripeConnection(websiteId, apiKey);

    return json({ connected: true, connection });
  } catch (e) {
    if (e instanceof StripeError && e.status < 500) {
      return badRequest({ message: `Stripe rejected the key: ${e.message}` });
    }

    return serverError(e);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { auth, error } = await parseRequest(request);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canUpdateWebsite(auth, websiteId))) {
    return unauthorized();
  }

  await deleteStripeConnection(websiteId);

  return ok();
}
