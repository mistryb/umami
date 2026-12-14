import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ default: { client: {} } }));

const { chartBalanceTransactions, getMrr, isStripeKey, sumBalanceTransactions, toMajorUnits } =
  await import('./stripe');

const txn = (
  reporting_category: string,
  amount: number,
  fee: number,
  created = Date.UTC(2026, 0, 15, 12) / 1000,
  currency = 'usd',
) => ({
  id: `txn_${Math.random()}`,
  reporting_category,
  amount,
  fee,
  net: amount - fee,
  currency,
  created,
});

describe('isStripeKey', () => {
  it('accepts secret and restricted keys', () => {
    expect(isStripeKey('sk_live_abc123')).toBe(true);
    expect(isStripeKey('rk_test_abc123')).toBe(true);
  });

  it('rejects publishable keys and junk', () => {
    expect(isStripeKey('pk_live_abc123')).toBe(false);
    expect(isStripeKey('sk_live_')).toBe(false);
    expect(isStripeKey('hello')).toBe(false);
  });
});

describe('toMajorUnits', () => {
  it('divides cents by 100 but leaves zero-decimal currencies alone', () => {
    expect(toMajorUnits(1999, 'usd')).toBe(19.99);
    expect(toMajorUnits(500, 'JPY')).toBe(500);
  });
});

describe('sumBalanceTransactions', () => {
  it('splits charges, refunds, disputes and fees and ignores payouts', () => {
    const totals = sumBalanceTransactions([
      txn('charge', 10000, 320),
      txn('charge', 5000, 175),
      txn('refund', -2000, 0),
      txn('dispute', -5000, 1500),
      txn('fee', -100, 0),
      txn('payout', -7000, 0),
    ]);

    expect(totals.usd).toEqual({
      gross: 150,
      refunds: 20,
      disputes: 50,
      fees: 20.95,
      payments: 2,
      // 96.80 + 48.25 - 20 - 65 - 1
      net: 59.05,
    });
  });

  it('keeps currencies apart', () => {
    const totals = sumBalanceTransactions([
      txn('charge', 1000, 0),
      txn('charge', 3000, 0, undefined, 'jpy'),
    ]);

    expect(totals.usd.gross).toBe(10);
    expect(totals.jpy.gross).toBe(3000);
  });
});

describe('chartBalanceTransactions', () => {
  it('buckets by day in the requested timezone', () => {
    // 2026-01-16 03:00 UTC is still the 15th in New York.
    const late = Date.UTC(2026, 0, 16, 3) / 1000;
    const chart = chartBalanceTransactions(
      [txn('charge', 1000, 30), txn('charge', 2000, 60, late), txn('payout', -500, 0, late)],
      'day',
      'America/New_York',
    );

    expect(chart.usd).toEqual([{ t: '2026-01-15 00:00:00', gross: 30, net: 29.1 }]);
  });

  it('buckets by month', () => {
    const feb = Date.UTC(2026, 1, 3, 12) / 1000;
    const chart = chartBalanceTransactions(
      [txn('charge', 1000, 0), txn('charge', 2000, 0, feb)],
      'month',
      'UTC',
    );

    expect(chart.usd.map(point => [point.t, point.gross])).toEqual([
      ['2026-01-01 00:00:00', 10],
      ['2026-02-01 00:00:00', 20],
    ]);
  });
});

describe('getMrr', () => {
  const sub = (
    ...items: [unitAmount: number | null, interval: string, count?: number, quantity?: number][]
  ) => ({
    status: 'active',
    items: {
      data: items.map(([unit_amount, interval, interval_count = 1, quantity = 1]) => ({
        quantity,
        price: { currency: 'usd', unit_amount, recurring: { interval, interval_count } },
      })),
    },
  });

  it('normalizes every interval to a month', () => {
    const mrr = getMrr([
      sub([2000, 'month']),
      sub([24000, 'year']),
      sub([3000, 'month', 3]),
      sub([500, 'month', 1, 4]),
    ]);

    expect(mrr.usd.amount).toBeCloseTo(20 + 20 + 10 + 20);
    expect(mrr.usd.subscriptions).toBe(4);
  });

  it('counts a subscription once and skips prices without a unit amount', () => {
    const mrr = getMrr([sub([1000, 'month'], [500, 'month'], [null, 'month'])]);

    expect(mrr.usd).toEqual({ amount: 15, subscriptions: 1 });
  });
});

describe('saveStripeConnection and getStripeReport', () => {
  it('stores the key encrypted and reads a report from Stripe', async () => {
    vi.stubEnv('APP_SECRET', 'test-secret');

    const settings = new Map<string, string>();
    const prisma = (await import('@/lib/prisma')).default as any;
    prisma.client.appSetting = {
      findUnique: ({ where }) =>
        settings.has(where.key) ? { key: where.key, value: settings.get(where.key) } : null,
      upsert: ({ where, create }) => settings.set(where.key, create.value),
      deleteMany: ({ where }) => settings.delete(where.key),
    };

    const jan = Date.UTC(2026, 0, 10) / 1000;
    const responses: Record<string, any> = {
      '/v1/account': { id: 'acct_1', settings: { dashboard: { display_name: 'Acme' } } },
      '/v1/balance_transactions': {
        has_more: false,
        data: [txn('charge', 5000, 175, jan), txn('refund', -1000, 0, jan)],
      },
      '/v1/subscriptions': {
        has_more: false,
        data: [
          {
            status: 'active',
            items: {
              data: [
                {
                  quantity: 1,
                  price: {
                    currency: 'usd',
                    unit_amount: 1500,
                    recurring: { interval: 'month', interval_count: 1 },
                  },
                },
              ],
            },
          },
        ],
      },
      '/v1/customers': { has_more: false, data: [{ id: 'cus_1' }, { id: 'cus_2' }] },
      '/v1/charges': {
        has_more: false,
        data: [
          {
            id: 'ch_1',
            amount: 5000,
            amount_refunded: 1000,
            currency: 'usd',
            status: 'succeeded',
            refunded: false,
            description: 'Pro plan',
            billing_details: { email: 'a@example.com' },
            created: jan,
          },
        ],
      },
    };
    const fetchMock = vi.fn(async (url: string, init: any) => {
      expect(init.headers.Authorization).toBe('Bearer rk_test_abc123');
      const { pathname, searchParams } = new URL(url);
      const body =
        searchParams.get('status') === 'past_due'
          ? { has_more: false, data: [] }
          : responses[pathname];

      return new Response(JSON.stringify(body), { status: body ? 200 : 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { saveStripeConnection, getStripeConnection, getStripeReport } = await import('./stripe');

    const connection = await saveStripeConnection('site-1', 'rk_test_abc123');

    expect(connection).toMatchObject({ accountName: 'Acme', livemode: false });
    expect(connection.keyHint).toBe('rk_test_…c123');
    expect(settings.get('stripe:website:site-1')).not.toContain('rk_test_abc123');
    expect(await getStripeConnection('site-1')).not.toHaveProperty('key');

    const report = await getStripeReport('site-1', {
      startDate: new Date(Date.UTC(2026, 0, 1)),
      endDate: new Date(Date.UTC(2026, 0, 31)),
      compareStartDate: new Date(Date.UTC(2025, 11, 1)),
      compareEndDate: new Date(Date.UTC(2025, 11, 31)),
      unit: 'day',
      timezone: 'UTC',
    });

    expect(report).toMatchObject({
      currencies: ['usd'],
      totals: { usd: { gross: 50, refunds: 10, fees: 1.75, net: 38.25, payments: 1 } },
      mrr: { usd: { amount: 15, subscriptions: 1 } },
      newCustomers: 2,
      truncated: false,
      missingPermissions: [],
    });
    expect(report?.charges?.[0]).toMatchObject({
      amount: 50,
      amountRefunded: 10,
      email: 'a@example.com',
    });
    expect(report?.chart.usd).toEqual([{ t: '2026-01-10 00:00:00', gross: 50, net: 38.25 }]);

    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
