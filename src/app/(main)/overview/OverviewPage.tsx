'use client';
// Fork-only: traffic across every website the signed-in user can see.
import { Column, DataColumn, DataTable, Heading, Row, Text } from '@umami/react-zen';
import { useMemo } from 'react';
import { EmptyPlaceholder } from '@/components/common/EmptyPlaceholder';
import { GridRow } from '@/components/common/GridRow';
import Link from '@/components/common/Link';
import { LoadingPanel } from '@/components/common/LoadingPanel';
import { PageBody } from '@/components/common/PageBody';
import { PageHeader } from '@/components/common/PageHeader';
import { Panel } from '@/components/common/Panel';
import {
  useDateRange,
  useFormat,
  useMessages,
  useNavigation,
  useTimezone,
} from '@/components/hooks';
import {
  type OverviewStatsWithComparison,
  useWebsitesOverviewQuery,
} from '@/components/hooks/queries/useWebsitesOverviewQuery';
import { Globe } from '@/components/icons';
import { WebsiteDateFilter } from '@/components/input/WebsiteDateFilter';
import { ChangeLabel } from '@/components/metrics/ChangeLabel';
import { ListTable } from '@/components/metrics/ListTable';
import { MetricCard } from '@/components/metrics/MetricCard';
import { MetricsBar } from '@/components/metrics/MetricsBar';
import { PageviewsChart } from '@/components/metrics/PageviewsChart';
import { percentFilter } from '@/lib/filters';
import { decodePunycodeDomain, formatLongNumber, formatShortTime } from '@/lib/format';
import type { OverviewMetric } from '@/lib/overview';
import { OverviewSignups } from './OverviewSignups';

const bounceRate = ({ visits, bounces }: { visits: number; bounces: number }) =>
  visits ? (Math.min(visits, bounces) / visits) * 100 : 0;

const visitDuration = ({ visits, totaltime }: { visits: number; totaltime: number }) =>
  visits ? totaltime / visits : 0;

const formatDuration = (n: number) =>
  `${n < 0 ? '-' : ''}${formatShortTime(Math.abs(~~n), ['m', 's'], ' ')}`;

const formatPercent = (n: number) => `${Math.round(n)}%`;

export function OverviewPage() {
  const { t, labels, getErrorMessage } = useMessages();
  const { timezone } = useTimezone();
  const {
    dateRange: { startDate, endDate, unit, value },
    isAllTime,
    hasComparison,
  } = useDateRange({ timezone });
  const { data, isLoading, isFetching, error } = useWebsitesOverviewQuery();
  const showChange = !isAllTime && hasComparison;

  return (
    <PageBody>
      <Column gap="6">
        <PageHeader title="All websites" icon={<Globe />} />
        <Row justifyContent="flex-end">
          <WebsiteDateFilter showAllTime={false} />
        </Row>
        <LoadingPanel
          data={data}
          isLoading={isLoading}
          isFetching={isFetching}
          error={getErrorMessage(error)}
          minHeight="400px"
        >
          {data &&
            (data.websites.length === 0 ? (
              <Panel>
                <EmptyPlaceholder
                  icon={<Globe />}
                  title="No websites yet"
                  description="Add a website to see its traffic here."
                />
              </Panel>
            ) : (
              <Column gap="3">
                <OverviewMetrics totals={data.totals} showChange={showChange} />
                <Panel>
                  <PageviewsChart
                    key={value}
                    data={data.chart}
                    minDate={startDate}
                    maxDate={endDate}
                    unit={unit}
                  />
                </Panel>
                <Panel>
                  <Heading size="2xl">{t(labels.websites)}</Heading>
                  <WebsitesTable websites={data.websites} showChange={showChange} />
                </Panel>
                <OverviewSignups />
                <GridRow layout="three">
                  <Panel>
                    <OverviewList
                      title={t(labels.pages)}
                      label={t(labels.path)}
                      metric={t(labels.views)}
                      rows={data.pages}
                    />
                  </Panel>
                  <Panel>
                    <OverviewList
                      title={t(labels.referrers)}
                      label={t(labels.referrer)}
                      metric={t(labels.views)}
                      rows={data.referrers}
                    />
                  </Panel>
                  <Panel>
                    <OverviewList
                      title={t(labels.countries)}
                      label={t(labels.country)}
                      metric={t(labels.visitors)}
                      rows={data.countries}
                      type="country"
                    />
                  </Panel>
                </GridRow>
              </Column>
            ))}
        </LoadingPanel>
      </Column>
    </PageBody>
  );
}

function OverviewMetrics({
  totals,
  showChange,
}: {
  totals: OverviewStatsWithComparison;
  showChange: boolean;
}) {
  const { t, labels } = useMessages();
  const { comparison } = totals;

  const metrics = [
    {
      label: t(labels.visitors),
      value: totals.visitors,
      change: totals.visitors - comparison.visitors,
      formatValue: formatLongNumber,
    },
    {
      label: t(labels.visits),
      value: totals.visits,
      change: totals.visits - comparison.visits,
      formatValue: formatLongNumber,
    },
    {
      label: t(labels.views),
      value: totals.pageviews,
      change: totals.pageviews - comparison.pageviews,
      formatValue: formatLongNumber,
    },
    {
      label: t(labels.bounceRate),
      value: bounceRate(totals),
      previousValue: bounceRate(comparison),
      change: bounceRate(totals) - bounceRate(comparison),
      formatValue: formatPercent,
      reverseColors: true,
    },
    {
      label: t(labels.visitDuration),
      value: visitDuration(totals),
      previousValue: visitDuration(comparison),
      change: visitDuration(totals) - visitDuration(comparison),
      formatValue: formatDuration,
    },
  ];

  return (
    <MetricsBar>
      {metrics.map(({ label, ...metric }) => (
        <MetricCard key={label} label={label} showChange={showChange} {...metric} />
      ))}
    </MetricsBar>
  );
}

type WebsiteRow = OverviewStatsWithComparison & { id: string; name: string; domain: string | null };

function WebsitesTable({ websites, showChange }: { websites: WebsiteRow[]; showChange: boolean }) {
  const { t, labels } = useMessages();
  const { renderUrl } = useNavigation();

  const viewsChange = ({ pageviews, comparison }: WebsiteRow) =>
    comparison.pageviews ? ((pageviews - comparison.pageviews) / comparison.pageviews) * 100 : 0;

  return (
    <DataTable data={websites}>
      <DataColumn id="name" label={t(labels.name)} width="minmax(180px, 2fr)">
        {(row: WebsiteRow) => (
          <Column gap="1" style={{ minWidth: 0 }}>
            <Link href={renderUrl(`/websites/${row.id}`, false)}>
              <Text weight="bold" truncate>
                {row.name}
              </Text>
            </Link>
            {row.domain && (
              <Text color="muted" size="sm" truncate>
                {decodePunycodeDomain(row.domain)}
              </Text>
            )}
          </Column>
        )}
      </DataColumn>
      <DataColumn id="visitors" label={t(labels.visitors)} align="end">
        {(row: WebsiteRow) => formatLongNumber(row.visitors)}
      </DataColumn>
      <DataColumn id="visits" label={t(labels.visits)} align="end">
        {(row: WebsiteRow) => formatLongNumber(row.visits)}
      </DataColumn>
      <DataColumn id="pageviews" label={t(labels.views)} align="end">
        {(row: WebsiteRow) => (
          <Row gap="2" alignItems="center" justifyContent="flex-end">
            <Text>{formatLongNumber(row.pageviews)}</Text>
            {showChange && row.comparison.pageviews > 0 && (
              <ChangeLabel value={viewsChange(row)} size="xs">
                {formatPercent(Math.abs(viewsChange(row)))}
              </ChangeLabel>
            )}
          </Row>
        )}
      </DataColumn>
      <DataColumn id="bounceRate" label={t(labels.bounceRate)} align="end">
        {(row: WebsiteRow) => (row.visits ? formatPercent(bounceRate(row)) : '—')}
      </DataColumn>
      <DataColumn id="visitDuration" label={t(labels.visitDuration)} align="end">
        {(row: WebsiteRow) => (row.visits ? formatDuration(visitDuration(row)) : '—')}
      </DataColumn>
    </DataTable>
  );
}

function OverviewList({
  title,
  label,
  metric,
  rows,
  type,
}: {
  title: string;
  label: string;
  metric: string;
  rows: OverviewMetric[];
  type?: 'country';
}) {
  const { formatValue } = useFormat();
  const data = useMemo(
    () =>
      percentFilter(rows).map(({ x, y, z }) => ({
        label: type ? formatValue(x, type) : x,
        count: y,
        percent: z,
      })),
    [rows, type, formatValue],
  );

  return (
    <Column gap>
      <Heading size="2xl">{title}</Heading>
      <ListTable title={label} metric={metric} data={data} />
    </Column>
  );
}
