import { z } from 'zod';
import { parseRequest } from '@/lib/request';
import { badRequest, json, ok, serverError, unauthorized } from '@/lib/response';
import {
  deleteSignupsConnection,
  getSignupsConnection,
  SignupsError,
  saveSignupsConnection,
} from '@/lib/signups';
import { canUpdateWebsite } from '@/permissions';
import { canViewSignups } from './permissions';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const { auth, error } = await parseRequest(request);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canViewSignups(auth, websiteId))) {
    return unauthorized();
  }

  const connection = await getSignupsConnection(websiteId);

  return json({ connected: !!connection, connection });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ websiteId: string }> },
) {
  const schema = z.object({
    url: z.string().trim().min(1).max(2000),
    token: z.string().trim().min(16).max(512),
  });

  const { auth, body, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const { websiteId } = await params;

  if (!(await canUpdateWebsite(auth, websiteId))) {
    return unauthorized();
  }

  try {
    const connection = await saveSignupsConnection(websiteId, body.url, body.token);

    return json({ connected: true, connection });
  } catch (e) {
    if (e instanceof SignupsError) {
      return badRequest({ message: e.message });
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

  await deleteSignupsConnection(websiteId);

  return ok();
}
