'use client';
import {
  Column,
  DataColumn,
  DataTable,
  Grid,
  Heading,
  ListItem,
  Loading,
  Select,
  Text,
} from '@umami/react-zen';
import { useState } from 'react';
import { WebsiteControls } from '@/app/(main)/websites/[websiteId]/WebsiteControls';
import { EmptyPlaceholder } from '@/components/common/EmptyPlaceholder';
import { LoadingPanel } from '@/components/common/LoadingPanel';
import { Panel } from '@/components/common/Panel';
import { useDateRange, useLocale, useTimezone } from '@/components/hooks';
import {
  type StripeStatsData,
  useStripeConnectionQuery,
  useStripeStatsQuery,
} from '@/components/hooks/queries/useStripeQuery';
import { CreditCard } from '@/components/icons';
import { MetricCard } from '@/components/metrics/MetricCard';
import { MetricsBar } from '@/components/metrics/MetricsBar';
import { formatCurrency, formatLongCurrency, formatLongNumber } from '@/lib/format';
import type { StripeCharge, StripeTotals } from '@/lib/stripe';
import { StripeChart } from './StripeChart';
import { StripeConnectForm } from './StripeConnectForm';

const PERMISSION_LABELS: Record<string, string> = {
  subscriptions: 'Subscriptions (for MRR)',
  customers: 'Customers (for new customers)',
  charges: 'Charges (for recent payments)',
};

export function StripePage({ websiteId }: { websiteId: string }) {
  const connection = useStripeConnectionQuery(websiteId);

  if (connection.isLoading) {
    return <Loading placement="absolute" />;
  }

  if (connection.error) {
    return (
      <Panel>
        <EmptyPlaceholder
          icon={<CreditCard />}
          title="Stripe is not available"
          description="Only signed-in users who can view this website can see its Stripe data."
        />
      </Panel>
    );
  }

  if (!connection.data?.connected) {
    return (
      <Column gap>
        <Panel>
          <EmptyPlaceholder
            icon={<CreditCard />}
            title="Connect Stripe"
            description="See this website's payments, refunds and recurring revenue next to its traffic."
          />
          <StripeConnectForm websiteId={websiteId} />
        </Panel>
      </Column>
    );
  }

  return <StripeReportView websiteId={websiteId} />;
}

function StripeReportView({ websiteId }: { websiteId: string }) {
  const { timezone } = useTimezone();
  const {
    dateRange: { startDate, endDate, unit },
  } = useDateRange({ timezone });
  const { data, isLoading, isFetching, error } = useStripeStatsQuery(websiteId);
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
  const currencies = data?.currencies ?? [];
  const currency =
    chosenCurrency && currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0];

  return (
    <Column gap>
      <WebsiteControls websiteId={websiteId} allowFilter={false} />
      {error ? (
        <Panel>
          <EmptyPlaceholder
            icon={<CreditCard />}
            title="Could not read from Stripe"
            description={error.message}
          />
          <StripeConnectForm websiteId={websiteId} />
        </Panel>
      ) : (
        <LoadingPanel
          data={data}
          isLoading={isLoading}
          isFetching={isFetching && !data}
          minHeight="400px"
        >
          {data && (
            <Column gap>
              {currencies.length > 1 && (
                <Grid columns="200px">
                  <Select
                    value={currency}
                    onChange={value => setChosenCurrency(value as string)}
                    label="Currency"
                  >
                    {currencies.map(code => (
                      <ListItem key={code} id={code}>
                        {code.toUpperCase()}
                      </ListItem>
                    ))}
                  </Select>
                </Grid>
              )}
              {data.truncated && (
                <Text color="muted">
                  This range has more Stripe activity than the page reads at once; totals cover the
                  first 10,000 transactions. Choose a shorter range for exact figures.
                </Text>
              )}
              {data.missingPermissions.length > 0 && (
                <Text color="muted">
                  The Stripe key cannot read:{' '}
                  {data.missingPermissions.map(name => PERMISSION_LABELS[name] ?? name).join(', ')}.
                  Give the restricted key read access to show them.
                </Text>
              )}
              {currency ? (
                <>
                  <StripeMetrics data={data} currency={currency} />
                  <Panel>
                    <StripeChart
                      data={data.chart[currency] ?? []}
                      currency={currency.toUpperCase()}
                      unit={unit}
                      minDate={startDate}
                      maxDate={endDate}
                    />
                  </Panel>
                </>
              ) : (
                <Panel>
                  <EmptyPlaceholder
                    icon={<CreditCard />}
                    title="No Stripe payments in this range"
                    description="Choose another date range, or check that the key belongs to the right Stripe account."
                  />
                </Panel>
              )}
              {data.charges && (
                <Panel>
                  <Heading size="2xl">Recent payments</Heading>
                  <StripeChargesTable charges={data.charges} />
                </Panel>
              )}
            </Column>
          )}
        </LoadingPanel>
      )}
    </Column>
  );
}

const EMPTY: StripeTotals = { gross: 0, net: 0, refunds: 0, disputes: 0, fees: 0, payments: 0 };

function StripeMetrics({ data, currency }: { data: StripeStatsData; currency: string }) {
  const { timezone } = useTimezone();
  const { isAllTime, hasComparison } = useDateRange({ timezone });
  const showChange = !isAllTime && hasComparison;
  const code = currency.toUpperCase();
  const totals = data.totals[currency] ?? EMPTY;
  const previous = data.comparison[currency] ?? EMPTY;
  const mrr = data.mrr?.[currency];
  const money = (n: number) => formatLongCurrency(n, code);
  const perVisitor = (net: number, visitors: number) => (visitors ? net / visitors : 0);
  const conversion = (payments: number, visitors: number) =>
    visitors ? (payments / visitors) * 100 : 0;

  const metrics = [
    {
      label: 'Gross volume',
      tooltip: 'What customers paid, before refunds and Stripe fees.',
      value: totals.gross,
      change: totals.gross - previous.gross,
      formatValue: money,
    },
    {
      label: 'Net volume',
      tooltip: 'Gross volume less refunds, disputes and Stripe fees.',
      value: totals.net,
      change: totals.net - previous.net,
      formatValue: money,
    },
    {
      label: 'Payments',
      value: totals.payments,
      change: totals.payments - previous.payments,
      formatValue: formatLongNumber,
    },
    {
      label: 'Refunds',
      value: totals.refunds,
      change: totals.refunds - previous.refunds,
      formatValue: money,
      reverseColors: true,
    },
    {
      label: 'Net per visitor',
      tooltip: 'Net volume divided by the visitors Umami counted in the same range.',
      value: perVisitor(totals.net, data.visitors),
      change:
        perVisitor(totals.net, data.visitors) - perVisitor(previous.net, data.previousVisitors),
      formatValue: (n: number) => formatCurrency(n, code),
    },
    {
      label: 'Payments per 100 visitors',
      tooltip: 'Successful payments for every 100 visitors Umami counted in the same range.',
      value: conversion(totals.payments, data.visitors),
      change:
        conversion(totals.payments, data.visitors) -
        conversion(previous.payments, data.previousVisitors),
      formatValue: (n: number) => n.toFixed(2),
    },
  ];

  return (
    <Column gap>
      <MetricsBar>
        {metrics.map(({ label, ...metric }) => (
          <MetricCard key={label} label={label} showChange={showChange} {...metric} />
        ))}
      </MetricsBar>
      {data.mrr && (
        <MetricsBar>
          <MetricCard
            label="MRR"
            tooltip="Monthly recurring revenue right now, from active and past-due subscriptions at list price (before discounts). Not tied to the date range."
            value={mrr?.amount ?? 0}
            formatValue={money}
          />
          <MetricCard
            label="Paying subscriptions"
            value={mrr?.subscriptions ?? 0}
            formatValue={formatLongNumber}
          />
          {data.newCustomers !== null && (
            <MetricCard
              label="New customers"
              tooltip="Stripe customers created in the date range, in any currency."
              value={data.newCustomers}
              formatValue={formatLongNumber}
            />
          )}
          <MetricCard
            label="Fees"
            value={totals.fees}
            change={totals.fees - previous.fees}
            formatValue={money}
            reverseColors
            showChange={showChange}
          />
        </MetricsBar>
      )}
    </Column>
  );
}

function StripeChargesTable({ charges }: { charges: StripeCharge[] }) {
  const { locale } = useLocale();

  if (!charges.length) {
    return <Text color="muted">No payments in this range.</Text>;
  }

  return (
    <DataTable data={charges}>
      <DataColumn id="created" label="Date" width="180px">
        {(row: StripeCharge) => new Date(row.created).toLocaleString(locale)}
      </DataColumn>
      <DataColumn id="email" label="Customer" width="minmax(160px, 1fr)">
        {(row: StripeCharge) => row.email || '—'}
      </DataColumn>
      <DataColumn id="description" label="Description" width="minmax(160px, 1fr)">
        {(row: StripeCharge) => row.description || '—'}
      </DataColumn>
      <DataColumn id="status" label="Status" width="110px">
        {(row: StripeCharge) =>
          row.refunded ? 'refunded' : row.amountRefunded > 0 ? 'partly refunded' : row.status
        }
      </DataColumn>
      <DataColumn id="amount" label="Amount" align="end" width="120px">
        {(row: StripeCharge) => formatCurrency(row.amount, row.currency.toUpperCase(), locale)}
      </DataColumn>
    </DataTable>
  );
}
