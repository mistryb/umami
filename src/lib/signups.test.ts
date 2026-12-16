import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ default: { client: {} } }));

const { chartSignups, getBucket, normalizeEndpoint, sumSignups } = await import('./signups');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('normalizeEndpoint', () => {
  it('accepts https and drops the fragment', () => {
    expect(normalizeEndpoint(' https://example.com/api/umami/signups#x ')).toBe(
      'https://example.com/api/umami/signups',
    );
  });

  it('rejects http, credentials and junk', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => normalizeEndpoint('http://example.com/x')).toThrow(/https/);
    expect(() => normalizeEndpoint('http://localhost:8000/x')).toThrow(/https/);
    expect(() => normalizeEndpoint('https://a:b@example.com/x')).toThrow(/token/);
    expect(() => normalizeEndpoint('example.com')).toThrow(/full endpoint/);
  });

  it('allows http to localhost while developing', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(normalizeEndpoint('http://localhost:8000/x')).toBe('http://localhost:8000/x');
  });
});

describe('getBucket', () => {
  it('asks for hours up to about three months, days beyond', () => {
    const start = new Date(Date.UTC(2026, 0, 1));
    expect(getBucket(start, new Date(Date.UTC(2026, 2, 31)))).toBe('hour');
    expect(getBucket(start, new Date(Date.UTC(2026, 11, 31)))).toBe('day');
  });
});

describe('chartSignups', () => {
  it('regroups UTC hours into days in the viewer timezone', () => {
    const chart = chartSignups(
      [
        { t: '2026-01-15T12:00:00Z', n: 2 },
        // Still the 15th in New York.
        { t: '2026-01-16T03:00:00Z', n: 3 },
        { t: '2026-01-16T12:00:00Z', n: 1 },
        { t: 'not a date', n: 9 },
        { t: '2026-01-17T12:00:00Z', n: 0 },
      ],
      'day',
      'America/New_York',
    );

    expect(chart).toEqual([
      { x: '2026-01-15 00:00:00', y: 5 },
      { x: '2026-01-16 00:00:00', y: 1 },
    ]);
  });

  it('groups by month', () => {
    const chart = chartSignups(
      [
        { t: '2026-01-15T12:00:00Z', n: 2 },
        { t: '2026-02-01T12:00:00Z', n: 4 },
      ],
      'month',
      'UTC',
    );

    expect(chart.map(({ x, y }) => [x, y])).toEqual([
      ['2026-01-01 00:00:00', 2],
      ['2026-02-01 00:00:00', 4],
    ]);
  });
});

describe('sumSignups', () => {
  it('adds the buckets', () => {
    expect(
      sumSignups([
        { t: 'a', n: 2 },
        { t: 'b', n: 5 },
      ]),
    ).toBe(7);
  });
});

describe('saveSignupsConnection and getSignupsReport', () => {
  it('checks the endpoint, stores the token encrypted and reads a report', async () => {
    vi.stubEnv('APP_SECRET', 'test-secret');

    const settings = new Map<string, string>();
    const prisma = (await import('@/lib/prisma')).default as any;
    prisma.client.appSetting = {
      findUnique: ({ where }) =>
        settings.has(where.key) ? { key: where.key, value: settings.get(where.key) } : null,
      findMany: ({ where }) => where.key.in.filter(key => settings.has(key)).map(key => ({ key })),
      upsert: ({ where, create }) => settings.set(where.key, create.value),
      deleteMany: ({ where }) => settings.delete(where.key),
    };

    const token = 'tok_0123456789abcdef';
    const calls: URL[] = [];
    const fetchMock = vi.fn(async (url: URL, init: any) => {
      calls.push(url);

      if (init.headers.Authorization !== `Bearer ${token}`) {
        return new Response('{}', { status: 401 });
      }

      const start = url.searchParams.get('start_at') as string;
      const isComparison = start.startsWith('2025-12');
      const body = isComparison
        ? { version: 1, total: 90, signups: [{ t: '2025-12-10T00:00:00Z', n: 4 }] }
        : {
            version: 1,
            total: 100,
            signups: [
              { t: '2026-01-10T10:00:00Z', n: 3 },
              { t: '2026-01-11T10:00:00Z', n: 7 },
            ],
          };

      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const {
      getConnectedWebsiteIds,
      getSignupsConnection,
      getSignupsReport,
      saveSignupsConnection,
    } = await import('./signups');

    await expect(
      saveSignupsConnection(
        'site-1',
        'https://app.example.com/api/umami/signups',
        'wrong-token-123456',
      ),
    ).rejects.toThrow(/refused the token/);
    expect(settings.size).toBe(0);

    const connection = await saveSignupsConnection(
      'site-1',
      'https://app.example.com/api/umami/signups',
      token,
    );

    expect(connection).toMatchObject({
      url: 'https://app.example.com/api/umami/signups',
      tokenHint: 'cdef',
    });
    expect(settings.get('signups:website:site-1')).not.toContain(token);
    expect(await getSignupsConnection('site-1')).not.toHaveProperty('token');
    expect([...(await getConnectedWebsiteIds(['site-1', 'site-2']))]).toEqual(['site-1']);

    const report = await getSignupsReport('site-1', {
      startDate: new Date(Date.UTC(2026, 0, 1)),
      endDate: new Date(Date.UTC(2026, 0, 31, 23, 59, 59)),
      compareStartDate: new Date(Date.UTC(2025, 11, 1)),
      compareEndDate: new Date(Date.UTC(2025, 11, 31, 23, 59, 59)),
      unit: 'day',
      timezone: 'UTC',
    });

    expect(report).toEqual({
      newUsers: 10,
      previousNewUsers: 4,
      total: 100,
      previousTotal: 90,
      chart: [
        { x: '2026-01-10 00:00:00', y: 3 },
        { x: '2026-01-11 00:00:00', y: 7 },
      ],
    });

    const current = calls.at(-2) as URL;
    expect(current.searchParams.get('bucket')).toBe('hour');
    expect(current.searchParams.get('start_at')).toBe('2026-01-01T00:00:00.000Z');
    expect((calls.at(-1) as URL).searchParams.get('bucket')).toBe('day');
  });

  it('explains a response in the wrong shape', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>login</html>', { status: 200 }));
    const { fetchSignups } = await import('./signups');

    await expect(
      fetchSignups('https://example.com/x', 'token', {
        startAt: new Date(),
        endAt: new Date(),
        bucket: 'hour',
      }),
    ).rejects.toThrow(/did not answer with/);
  });
});
