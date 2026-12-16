import {
  startOfDay,
  startOfHour,
  startOfMinute,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from 'date-fns';
import { format, toZonedTime } from 'date-fns-tz';
import { z } from 'zod';
import { decrypt, encrypt, secret } from '@/lib/crypto';
import prisma from '@/lib/prisma';

/*
 * Sign-ups for a website, read live from an endpoint on the website's own app.
 *
 * Each app exposes GET <endpoint>?start_at=<ISO>&end_at=<ISO>&bucket=hour|day behind a bearer
 * token and answers with how many users it has and when they signed up:
 *
 *   { "version": 1, "total": 1520, "signups": [{ "t": "2026-12-01T14:00:00Z", "n": 3 }] }
 *
 * `total` counts users created at or before end_at. `signups` holds UTC buckets (hours or
 * days, as asked), and buckets with no sign-ups may be left out. The `umami-signups-endpoint`
 * skill adds this endpoint to a Laravel or Next.js app.
 *
 * Fork-only feature: it lives in its own files and stores the endpoint in the app_setting
 * table, so it needs no schema migration and stays out of the way of the daily upstream merge.
 */

const SETTING_PREFIX = 'signups:website:';
const TIMEOUT = 15 * 1000;
const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 200;
// Hourly buckets let the chart follow the viewer's timezone. Past this many days the app is
// asked for days instead, which keeps the response small; days are UTC days then.
const MAX_HOURLY_DAYS = 93;

export interface SignupsConnection {
  url: string;
  /** The token's last four characters. */
  tokenHint: string;
  connectedAt: string;
}

interface StoredConnection extends SignupsConnection {
  token: string;
}

export interface SignupsPoint {
  t: string;
  n: number;
}

export interface SignupsResponse {
  total: number;
  signups: SignupsPoint[];
}

export interface SignupsReport {
  /** Sign-ups in the range. */
  newUsers: number;
  /** Sign-ups in the comparison range. */
  previousNewUsers: number;
  /** Users at the end of the range. */
  total: number;
  /** Users at the end of the comparison range. */
  previousTotal: number;
  /** Sign-ups per bucket, labelled like Umami's own charts. */
  chart: { x: string; y: number }[];
}

export interface SignupsReportParams {
  startDate: Date;
  endDate: Date;
  compareStartDate: Date;
  compareEndDate: Date;
  unit: string;
  timezone: string;
}

export class SignupsError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const responseSchema = z.object({
  version: z.number().optional(),
  total: z.coerce.number().int().nonnegative(),
  signups: z
    .array(z.object({ t: z.string(), n: z.coerce.number().int().nonnegative() }))
    .max(50_000),
});

/* Endpoint storage */

function settingKey(websiteId: string) {
  return `${SETTING_PREFIX}${websiteId}`;
}

async function getStoredConnection(websiteId: string): Promise<StoredConnection | null> {
  const row = await prisma.client.appSetting.findUnique({ where: { key: settingKey(websiteId) } });

  if (!row) {
    return null;
  }

  try {
    return JSON.parse(row.value);
  } catch {
    return null;
  }
}

export async function getSignupsConnection(websiteId: string): Promise<SignupsConnection | null> {
  const stored = await getStoredConnection(websiteId);

  if (!stored) {
    return null;
  }

  const { token: _token, ...connection } = stored;

  return connection;
}

/** Which of these websites have a sign-ups endpoint, in one query. */
export async function getConnectedWebsiteIds(websiteIds: string[]): Promise<Set<string>> {
  if (!websiteIds.length) {
    return new Set();
  }

  const rows = await prisma.client.appSetting.findMany({
    where: { key: { in: websiteIds.map(settingKey) } },
    select: { key: true },
  });

  return new Set(rows.map(({ key }) => key.slice(SETTING_PREFIX.length)));
}

/**
 * Checks the endpoint is a URL Umami should call: https, or http to this machine while
 * developing. No credentials or fragment in it.
 */
export function normalizeEndpoint(value: string): string {
  let url: URL;

  try {
    url = new URL(value.trim());
  } catch {
    throw new SignupsError('Enter the full endpoint URL, starting with https://.', 400);
  }

  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const allowHttp = isLocal && process.env.NODE_ENV !== 'production';

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowHttp)) {
    throw new SignupsError('The endpoint must use https://.', 400);
  }

  if (url.username || url.password) {
    throw new SignupsError('Put the token in the token field, not in the URL.', 400);
  }

  url.hash = '';

  return url.toString();
}

/** Checks the endpoint answers with the token, then saves both, the token encrypted. */
export async function saveSignupsConnection(
  websiteId: string,
  endpoint: string,
  token: string,
): Promise<SignupsConnection> {
  const url = normalizeEndpoint(endpoint);
  const now = new Date();

  await fetchSignups(url, token, {
    startAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
    endAt: now,
    bucket: 'hour',
  });

  const connection: SignupsConnection = {
    url,
    tokenHint: token.slice(-4),
    connectedAt: now.toISOString(),
  };

  const value = JSON.stringify({ ...connection, token: encrypt(token, secret()) });

  await prisma.client.appSetting.upsert({
    where: { key: settingKey(websiteId) },
    create: { key: settingKey(websiteId), value },
    update: { value },
  });

  clearCache(websiteId);

  return connection;
}

export async function deleteSignupsConnection(websiteId: string) {
  await prisma.client.appSetting.deleteMany({ where: { key: settingKey(websiteId) } });
  clearCache(websiteId);
}

/* Reading the endpoint */

export async function fetchSignups(
  url: string,
  token: string,
  { startAt, endAt, bucket }: { startAt: Date; endAt: Date; bucket: 'hour' | 'day' },
): Promise<SignupsResponse> {
  const request = new URL(url);
  request.searchParams.set('start_at', startAt.toISOString());
  request.searchParams.set('end_at', endAt.toISOString());
  request.searchParams.set('bucket', bucket);

  let res: Response;

  try {
    res = await fetch(request, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      cache: 'no-store',
      // A redirect usually means a login page or a missing trailing slash; either way the
      // URL is wrong, and following it would send the token somewhere else.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (e: any) {
    const reason =
      e?.name === 'TimeoutError'
        ? 'it did not answer within 15 seconds'
        : 'it could not be reached, or it redirected (check the exact URL)';

    throw new SignupsError(`The sign-ups endpoint failed: ${reason}.`, 502);
  }

  if (res.status === 401 || res.status === 403) {
    throw new SignupsError('The sign-ups endpoint refused the token.', 400);
  }

  if (res.status === 404) {
    throw new SignupsError('The sign-ups endpoint was not found (404). Check the URL.', 400);
  }

  if (!res.ok) {
    throw new SignupsError(`The sign-ups endpoint returned ${res.status}.`, 502);
  }

  const parsed = responseSchema.safeParse(await res.json().catch(() => null));

  if (!parsed.success) {
    throw new SignupsError(
      'The sign-ups endpoint did not answer with { total, signups: [{ t, n }] }.',
      502,
    );
  }

  return { total: parsed.data.total, signups: parsed.data.signups };
}

/* Report */

const UNIT_START: Record<string, (date: Date) => Date> = {
  minute: startOfMinute,
  hour: startOfHour,
  day: startOfDay,
  week: date => startOfWeek(date, { weekStartsOn: 1 }),
  month: startOfMonth,
  year: startOfYear,
};

export function getBucket(startDate: Date, endDate: Date): 'hour' | 'day' {
  const days = (endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000);

  return days <= MAX_HOURLY_DAYS ? 'hour' : 'day';
}

/** Regroups the app's UTC buckets into the chart's unit in the viewer's timezone. */
export function chartSignups(points: SignupsPoint[], unit: string, timezone: string) {
  const start = UNIT_START[unit] ?? startOfDay;
  const buckets = new Map<string, number>();

  for (const { t, n } of points) {
    const date = new Date(t);

    if (Number.isNaN(date.getTime()) || !n) {
      continue;
    }

    const label = format(start(toZonedTime(date, timezone)), 'yyyy-MM-dd HH:mm:ss');
    buckets.set(label, (buckets.get(label) ?? 0) + n);
  }

  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([x, y]) => ({ x, y }));
}

export function sumSignups(points: SignupsPoint[]) {
  return points.reduce((total, { n }) => total + n, 0);
}

const cache = new Map<string, { expires: number; value: Promise<SignupsReport> }>();

function clearCache(websiteId: string) {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`${websiteId}:`)) {
      cache.delete(key);
    }
  }
}

/** Reads sign-ups for the range and its comparison from the app, or a five-minute cache. */
export async function getSignupsReport(
  websiteId: string,
  params: SignupsReportParams,
): Promise<SignupsReport | null> {
  const cacheKey = [
    websiteId,
    params.startDate.getTime(),
    params.endDate.getTime(),
    params.compareStartDate.getTime(),
    params.compareEndDate.getTime(),
    params.unit,
    params.timezone,
  ].join(':');
  const cached = cache.get(cacheKey);

  if (cached && cached.expires > Date.now()) {
    return cached.value;
  }

  const stored = await getStoredConnection(websiteId);

  if (!stored) {
    return null;
  }

  const value = readSignupsReport(stored.url, decrypt(stored.token, secret()), params);

  cache.set(cacheKey, { expires: Date.now() + CACHE_TTL, value });
  // A failed read is not cached, so a fixed endpoint or a passing outage shows up on reload.
  value.catch(() => cache.delete(cacheKey));

  // Map keeps insertion order, so the first key is the oldest entry.
  const oldest = cache.keys().next().value;

  if (cache.size > CACHE_MAX && oldest) {
    cache.delete(oldest);
  }

  return value;
}

async function readSignupsReport(
  url: string,
  token: string,
  { startDate, endDate, compareStartDate, compareEndDate, unit, timezone }: SignupsReportParams,
): Promise<SignupsReport> {
  // Never ask about the future: the end of "today" has no sign-ups yet.
  const now = new Date();
  const clamp = (date: Date) => (date > now ? now : date);

  const [current, previous] = await Promise.all([
    fetchSignups(url, token, {
      startAt: startDate,
      endAt: clamp(endDate),
      bucket: getBucket(startDate, endDate),
    }),
    fetchSignups(url, token, {
      startAt: compareStartDate,
      endAt: clamp(compareEndDate),
      // Only the sum is used, so the coarser bucket is enough.
      bucket: 'day',
    }),
  ]);

  return {
    newUsers: sumSignups(current.signups),
    previousNewUsers: sumSignups(previous.signups),
    total: current.total,
    previousTotal: previous.total,
    chart: chartSignups(current.signups, unit, timezone),
  };
}
