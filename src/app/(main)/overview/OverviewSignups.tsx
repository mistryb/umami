'use client';
// Fork-only: sign-ups across every website with a sign-ups endpoint connected.
import { Column, DataColumn, DataTable, Heading, Row, Text } from '@umami/react-zen';
import { useMemo } from 'react';
import { SignupsChart } from '@/app/(main)/websites/[websiteId]/signups/SignupsChart';
import { SignupsMetrics, signupRate } from '@/app/(main)/websites/[websiteId]/signups/SignupsPage';
import { EmptyPlaceholder } from '@/components/common/EmptyPlaceholder';
import Link from '@/components/common/Link';
import { LoadingPanel } from '@/components/common/LoadingPanel';
import { Panel } from '@/components/common/Panel';
import { useDateRange, useNavigation, useTimezone } from '@/components/hooks';
import {
  type OverviewSignupsData,
  useOverviewSignupsQuery,
} from '@/components/hooks/queries/useSignupsQuery';
import { UsersRound } from '@/components/icons';
import { ChangeLabel } from '@/components/metrics/ChangeLabel';
import { decodePunycodeDomain, formatLongNumber } from '@/lib/format';

type WebsiteRow = OverviewSignupsData['websites'][number];

export function OverviewSignups() {
  const { timezone } = useTimezone();
  const {
    dateRange: { startDate, endDate, unit, value },
    isAllTime,
    hasComparison,
  } = useDateRange({ timezone });
  const { data, isLoading, isFetching, error } = useOverviewSignupsQuery();
  const showChange = !isAllTime && hasComparison;

  const series = useMemo(
    () => (data?.chart ?? []).map(({ name, data }) => ({ label: name, data })),
    [data],
  );

  return (
    <Column gap="3">
      <Heading size="2xl">Sign-ups</Heading>
      <LoadingPanel
        data={data}
        isLoading={isLoading}
        isFetching={isFetching}
        error={error?.message}
        minHeight="200px"
      >
        {data &&
          (data.websites.length === 0 ? (
            <Panel>
              <EmptyPlaceholder
                icon={<UsersRound />}
                title="No sign-ups connected"
                description="Connect a website's sign-ups endpoint in its settings to see new users here."
              />
            </Panel>
          ) : (
            <Column gap="3">
              <SignupsMetrics totals={data.totals} showChange={showChange} />
              <Panel>
                <SignupsChart
                  key={value}
                  series={series}
                  unit={unit}
                  minDate={startDate}
                  maxDate={endDate}
                />
              </Panel>
              <Panel>
                <SignupsTable websites={data.websites} showChange={showChange} />
                {data.unconnected > 0 && (
                  <Text color="muted" size="sm">
                    {data.unconnected} other website{data.unconnected === 1 ? ' has' : 's have'} no
                    sign-ups endpoint connected.
                  </Text>
                )}
              </Panel>
            </Column>
          ))}
      </LoadingPanel>
    </Column>
  );
}

const formatPercent = (n: number) => `${Math.round(n)}%`;

function SignupsTable({ websites, showChange }: { websites: WebsiteRow[]; showChange: boolean }) {
  const { renderUrl } = useNavigation();

  const change = ({ newUsers, previousNewUsers }: WebsiteRow) =>
    previousNewUsers ? ((newUsers - previousNewUsers) / previousNewUsers) * 100 : 0;

  return (
    <DataTable data={websites}>
      <DataColumn id="name" label="Website" width="minmax(180px, 2fr)">
        {(row: WebsiteRow) => (
          <Column gap="1" style={{ minWidth: 0 }}>
            <Link href={renderUrl(`/websites/${row.id}/signups`, false)}>
              <Text weight="bold" truncate>
                {row.name}
              </Text>
            </Link>
            {row.error ? (
              <Text color="red" size="sm" truncate title={row.error}>
                {row.error}
              </Text>
            ) : (
              row.domain && (
                <Text color="muted" size="sm" truncate>
                  {decodePunycodeDomain(row.domain)}
                </Text>
              )
            )}
          </Column>
        )}
      </DataColumn>
      <DataColumn id="newUsers" label="New users" align="end">
        {(row: WebsiteRow) =>
          row.error ? (
            '—'
          ) : (
            <Row gap="2" alignItems="center" justifyContent="flex-end">
              <Text>{formatLongNumber(row.newUsers)}</Text>
              {showChange && row.previousNewUsers > 0 && (
                <ChangeLabel value={change(row)} size="xs">
                  {formatPercent(Math.abs(change(row)))}
                </ChangeLabel>
              )}
            </Row>
          )
        }
      </DataColumn>
      <DataColumn id="total" label="Total users" align="end">
        {(row: WebsiteRow) => (row.error ? '—' : formatLongNumber(row.total))}
      </DataColumn>
      <DataColumn id="visitors" label="Visitors" align="end">
        {(row: WebsiteRow) => (row.error ? '—' : formatLongNumber(row.visitors))}
      </DataColumn>
      <DataColumn id="rate" label="Per 100 visitors" align="end">
        {(row: WebsiteRow) =>
          row.error || !row.visitors ? '—' : signupRate(row.newUsers, row.visitors).toFixed(2)
        }
      </DataColumn>
    </DataTable>
  );
}
