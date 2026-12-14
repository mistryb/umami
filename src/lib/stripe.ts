import {
  startOfDay,
  startOfHour,
  startOfMinute,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from 'date-fns';
import { format, toZonedTime } from 'date-fns-tz';
import { decrypt, encrypt, secret } from '@/lib/crypto';
import { DATE_FORMATS } from '@/lib/date';
import prisma from '@/lib/prisma';

/*
 * Stripe data for a website, read live from the Stripe API with a key the website's owner
 * saves in its settings.
 *
 * Fork-only feature: it lives in its own files and stores the key in the app_setting table,
 * so it needs no schema migration and stays out of the way of the daily upstream merge.
 */

const STRIPE_API = 'https://api.stripe.com/v1';
const SETTING_PREFIX = 'stripe:website:';
const PAGE_SIZE = 100;
// 100 pages of 100 is 10,000 balance transactions for one range; beyond that totals are
// flagged as truncated rather than making the page wait on hundreds of requests.
const MAX_PAGES = 100;
const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 200;

// Amounts in these currencies are already in whole units.
// https://docs.stripe.com/currencies#zero-decimal
const ZERO_DECIMAL = new Set([
  'bif',
  'clp',
  'djf',
  'gnf',
  'jpy',
  'kmf',
  'krw',
  'mga',
  'pyg',
  'rwf',
  'ugx',
  'vnd',
  'vuv',
  'xaf',
  'xof',
  'xpf',
]);

// Balance transaction categories that make up net volume: what customers paid, less refunds,
// disputes and the Stripe fees on them. Payouts, transfers and top-ups are money moving, not
// revenue, and are left out.
const VOLUME_CATEGORIES = new Set([
  'charge',
  'refund',
  'dispute',
  'dispute_reversal',
  'charge_failure',
  'refund_failure',
  'partial_capture_reversal',
  'fee',
]);

export interface StripeConnection {
  accountId: string | null;
  accountName: string | null;
  livemode: boolean;
  /** The key's prefix and last four characters, e.g. rk_live_…a1b2. */
  keyHint: string;
  connectedAt: string;
}

interface StoredConnection extends StripeConnection {
  key: string;
}

export class StripeError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/* Key storage */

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

export async function getStripeConnection(websiteId: string): Promise<StripeConnection | null> {
  const stored = await getStoredConnection(websiteId);

  if (!stored) {
    return null;
  }

  const { key: _key, ...connection } = stored;

  return connection;
}

async function getStripeKey(websiteId: string): Promise<string | null> {
  const stored = await getStoredConnection(websiteId);

  return stored ? decrypt(stored.key, secret()) : null;
}

export function isStripeKey(key: string) {
  return /^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(key);
}

function getKeyHint(key: string) {
  const prefix = key.match(/^(sk|rk)_(live|test)_/)?.[0] ?? '';

  return `${prefix}…${key.slice(-4)}`;
}

/** Checks the key against Stripe, then saves it encrypted. */
export async function saveStripeConnection(
  websiteId: string,
  key: string,
): Promise<StripeConnection> {
  // The one permission the report cannot do without; it also proves the key is real.
  await stripeGet(key, '/balance_transactions', { limit: 1 });

  // Optional: restricted keys often cannot read the account, and the name is only a label.
  const account = await stripeGet(key, '/account').catch(() => null);

  const connection: StripeConnection = {
    accountId: account?.id ?? null,
    accountName:
      account?.settings?.dashboard?.display_name || account?.business_profile?.name || null,
    livemode: key.includes('_live_'),
    keyHint: getKeyHint(key),
    connectedAt: new Date().toISOString(),
  };

  const value = JSON.stringify({ ...connection, key: encrypt(key, secret()) });

  await prisma.client.appSetting.upsert({
    where: { key: settingKey(websiteId) },
    create: { key: settingKey(websiteId), value },
    update: { value },
  });

  clearCache(websiteId);

  return connection;
}

export async function deleteStripeConnection(websiteId: string) {
  await prisma.client.appSetting.deleteMany({ where: { key: settingKey(websiteId) } });

  clearCache(websiteId);
}

/* Stripe API */

type Params = Record<string, string | number | boolean | string[] | undefined>;

function toSearchParams(params: Params) {
  const search = new URLSearchParams();

  Object.entries(params).forEach(([name, value]) => {
    if (value === undefined) {
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        search.append(`${name}[]`, item);
      }
    } else {
      search.append(name, String(value));
    }
  });

  return search;
}

async function stripeGet(key: string, path: string, params: Params = {}) {
  const res = await fetch(`${STRIPE_API}${path}?${toSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: 'no-store',
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const { message, code, type } = data?.error ?? {};

    throw new StripeError(message || `Stripe returned ${res.status}.`, res.status, code || type);
  }

  return data;
}

async function stripeList<T = any>(
  key: string,
  path: string,
  params: Params,
  maxPages = MAX_PAGES,
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  let startingAfter: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const data = await stripeGet(key, path, {
      ...params,
      limit: PAGE_SIZE,
      starting_after: startingAfter,
    });

    items.push(...data.data);

    if (!data.has_more || !data.data.length) {
      return { items, truncated: false };
    }

    startingAfter = data.data[data.data.length - 1].id;
  }

  return { items, truncated: true };
}

function createdRange(startDate: Date, endDate: Date) {
  return {
    'created[gte]': Math.floor(startDate.getTime() / 1000),
    'created[lte]': Math.floor(endDate.getTime() / 1000),
  };
}

/** Stripe amounts are in the currency's smallest unit; this returns whole units. */
export function toMajorUnits(amount: number, currency: string) {
  return ZERO_DECIMAL.has(currency.toLowerCase()) ? amount : amount / 100;
}

/* Aggregation */

export interface BalanceTransaction {
  id: string;
  amount: number;
  fee: number;
  net: number;
  currency: string;
  created: number;
  reporting_category: string;
}

export interface StripeTotals {
  /** What customers paid, before refunds and fees. */
  gross: number;
  /** Gross less refunds, disputes and Stripe fees. */
  net: number;
  /** Refunded, as a positive number. */
  refunds: number;
  /** Lost to disputes, as a positive number. */
  disputes: number;
  /** Stripe fees, as a positive number. */
  fees: number;
  /** Successful payments. */
  payments: number;
}

export interface StripeChartPoint {
  /** Start of the bucket, as a wall-clock time in the requested timezone. */
  t: string;
  gross: number;
  net: number;
}

const EMPTY_TOTALS: StripeTotals = {
  gross: 0,
  net: 0,
  refunds: 0,
  disputes: 0,
  fees: 0,
  payments: 0,
};

const UNIT_START: Record<string, (date: Date) => Date> = {
  minute: startOfMinute,
  hour: startOfHour,
  day: startOfDay,
  week: date => startOfWeek(date, { weekStartsOn: 1 }),
  month: startOfMonth,
  year: startOfYear,
};

/** Totals per currency, in whole units (e.g. dollars, not cents). */
export function sumBalanceTransactions(transactions: BalanceTransaction[]) {
  const totals: Record<string, StripeTotals> = {};

  transactions.forEach(txn => {
    const category = txn.reporting_category;

    if (!VOLUME_CATEGORIES.has(category)) {
      return;
    }

    const currency = txn.currency.toLowerCase();
    totals[currency] ??= { ...EMPTY_TOTALS };
    const total = totals[currency];
    // Summed in the currency's smallest unit, which is exact; converted once at the end.
    const { amount, fee, net } = txn;

    total.net += net;
    total.fees += fee;

    if (category === 'charge') {
      total.gross += amount;
      total.payments += 1;
    } else if (category === 'refund' || category === 'refund_failure') {
      total.refunds -= amount;
    } else if (category === 'dispute' || category === 'dispute_reversal') {
      total.disputes -= amount;
    } else if (category === 'fee') {
      // A standalone Stripe fee (e.g. Billing): its amount is the fee itself.
      total.fees -= amount;
    }
  });

  return Object.fromEntries(
    Object.entries(totals).map(([currency, { payments, ...money }]) => [
      currency,
      {
        ...(Object.fromEntries(
          Object.entries(money).map(([name, value]) => [name, toMajorUnits(value, currency)]),
        ) as Omit<StripeTotals, 'payments'>),
        payments,
      },
    ]),
  );
}

/** Gross and net per time bucket, per currency, in whole units. */
export function chartBalanceTransactions(
  transactions: BalanceTransaction[],
  unit: string,
  timezone: string,
) {
  const start = UNIT_START[unit] ?? startOfDay;
  const fmt = DATE_FORMATS[unit as keyof typeof DATE_FORMATS] ?? DATE_FORMATS.day;
  const charts: Record<string, Map<string, StripeChartPoint>> = {};

  transactions.forEach(txn => {
    if (!VOLUME_CATEGORIES.has(txn.reporting_category)) {
      return;
    }

    const currency = txn.currency.toLowerCase();
    const zoned = toZonedTime(new Date(txn.created * 1000), timezone);
    const bucket = format(zoned, fmt);
    charts[currency] ??= new Map();
    const chart = charts[currency];

    if (!chart.has(bucket)) {
      chart.set(bucket, { t: format(start(zoned), 'yyyy-MM-dd HH:mm:ss'), gross: 0, net: 0 });
    }

    const point = chart.get(bucket) as StripeChartPoint;

    // Summed in the smallest unit, as in sumBalanceTransactions.
    point.net += txn.net;

    if (txn.reporting_category === 'charge') {
      point.gross += txn.amount;
    }
  });

  return Object.fromEntries(
    Object.entries(charts).map(([currency, chart]) => [
      currency,
      [...chart.values()]
        .sort((a, b) => a.t.localeCompare(b.t))
        .map(point => ({
          ...point,
          gross: toMajorUnits(point.gross, currency),
          net: toMajorUnits(point.net, currency),
        })),
    ]),
  );
}

export interface StripeSubscription {
  status: string;
  items: {
    data: {
      quantity?: number | null;
      price?: {
        currency: string;
        unit_amount: number | null;
        recurring?: { interval: string; interval_count: number } | null;
      } | null;
    }[];
  };
}

const MONTHS_PER_INTERVAL: Record<string, number> = {
  day: 12 / 365,
  week: 12 / 52,
  month: 1,
  year: 12,
};

/**
 * Monthly recurring revenue per currency, at list price: discounts, tiered and metered prices
 * are not counted.
 */
export function getMrr(subscriptions: StripeSubscription[]) {
  const mrr: Record<string, { amount: number; subscriptions: number }> = {};

  subscriptions.forEach(subscription => {
    const counted = new Set<string>();

    subscription.items.data.forEach(item => {
      const price = item.price;

      if (!price?.recurring || price.unit_amount == null) {
        return;
      }

      const months = MONTHS_PER_INTERVAL[price.recurring.interval] * price.recurring.interval_count;

      if (!months) {
        return;
      }

      const currency = price.currency.toLowerCase();
      mrr[currency] ??= { amount: 0, subscriptions: 0 };
      const entry = mrr[currency];

      entry.amount += toMajorUnits(price.unit_amount * (item.quantity ?? 1), currency) / months;

      if (!counted.has(currency)) {
        entry.subscriptions += 1;
        counted.add(currency);
      }
    });
  });

  return mrr;
}

/* Report */

export interface StripeCharge {
  id: string;
  amount: number;
  amountRefunded: number;
  currency: string;
  status: string;
  refunded: boolean;
  description: string | null;
  email: string | null;
  created: string;
}

export interface StripeReport {
  currencies: string[];
  totals: Record<string, StripeTotals>;
  comparison: Record<string, StripeTotals>;
  chart: Record<string, StripeChartPoint[]>;
  /** Current MRR, not tied to the date range. Null when the key cannot read subscriptions. */
  mrr: Record<string, { amount: number; subscriptions: number }> | null;
  /** Customers created in the range. Null when the key cannot read customers. */
  newCustomers: number | null;
  /** The latest payments in the range. Null when the key cannot read charges. */
  charges: StripeCharge[] | null;
  /** True when the range held more transactions than were read. */
  truncated: boolean;
  /** Parts of the report the key was not allowed to read. */
  missingPermissions: string[];
}

interface ReportParams {
  startDate: Date;
  endDate: Date;
  compareStartDate: Date;
  compareEndDate: Date;
  unit: string;
  timezone: string;
}

const cache = new Map<string, { expires: number; value: Promise<StripeReport> }>();

function clearCache(websiteId: string) {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(`${websiteId}:`)) {
      cache.delete(key);
    }
  }
}

/** Reads the report from Stripe, or from a five-minute cache. */
export async function getStripeReport(websiteId: string, params: ReportParams) {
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

  const key = await getStripeKey(websiteId);

  if (!key) {
    return null;
  }

  const value = readStripeReport(key, params);

  cache.set(cacheKey, { expires: Date.now() + CACHE_TTL, value });
  // A failed read is not cached, so a fixed key or a passing outage shows up on reload.
  value.catch(() => cache.delete(cacheKey));

  // Map keeps insertion order, so the first key is the oldest entry.
  const oldest = cache.keys().next().value;

  if (cache.size > CACHE_MAX && oldest) {
    cache.delete(oldest);
  }

  return value;
}

async function readStripeReport(key: string, params: ReportParams): Promise<StripeReport> {
  const { startDate, endDate, compareStartDate, compareEndDate, unit, timezone } = params;
  const missingPermissions: string[] = [];

  // Optional sections: a restricted key without the permission leaves the section empty.
  const optional = async <T>(name: string, read: () => Promise<T>): Promise<T | null> => {
    try {
      return await read();
    } catch (e) {
      if (e instanceof StripeError && (e.status === 401 || e.status === 403)) {
        missingPermissions.push(name);
        return null;
      }

      throw e;
    }
  };

  const [current, previous, subscriptions, customers, charges] = await Promise.all([
    stripeList<BalanceTransaction>(key, '/balance_transactions', createdRange(startDate, endDate)),
    stripeList<BalanceTransaction>(
      key,
      '/balance_transactions',
      createdRange(compareStartDate, compareEndDate),
    ),
    optional('subscriptions', async () => {
      const [active, pastDue] = await Promise.all([
        stripeList<StripeSubscription>(key, '/subscriptions', { status: 'active' }),
        stripeList<StripeSubscription>(key, '/subscriptions', { status: 'past_due' }),
      ]);

      return [...active.items, ...pastDue.items];
    }),
    optional('customers', () =>
      stripeList(key, '/customers', createdRange(startDate, endDate), 20),
    ),
    optional('charges', () =>
      stripeGet(key, '/charges', { ...createdRange(startDate, endDate), limit: 10 }),
    ),
  ]);

  const totals = sumBalanceTransactions(current.items);
  const comparison = sumBalanceTransactions(previous.items);

  // Busiest currency first: it is the one the page shows by default.
  const currencies = Object.keys({ ...totals, ...comparison }).sort(
    (a, b) => (totals[b]?.gross ?? 0) - (totals[a]?.gross ?? 0),
  );

  return {
    currencies,
    totals,
    comparison,
    chart: chartBalanceTransactions(current.items, unit, timezone),
    mrr: subscriptions ? getMrr(subscriptions) : null,
    newCustomers: customers ? customers.items.length : null,
    charges: charges
      ? charges.data.map((charge: any) => ({
          id: charge.id,
          amount: toMajorUnits(charge.amount, charge.currency),
          amountRefunded: toMajorUnits(charge.amount_refunded, charge.currency),
          currency: charge.currency,
          status: charge.status,
          refunded: charge.refunded,
          description: charge.description,
          email: charge.billing_details?.email || charge.receipt_email || null,
          created: new Date(charge.created * 1000).toISOString(),
        }))
      : null,
    truncated: current.truncated || previous.truncated || !!customers?.truncated,
    missingPermissions,
  };
}
