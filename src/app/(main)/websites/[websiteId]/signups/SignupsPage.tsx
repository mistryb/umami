'use client';
// Fork-only: a website's sign-ups, read from its own app.
import { Column, Loading } from '@umami/react-zen';
import { WebsiteControls } from '@/app/(main)/websites/[websiteId]/WebsiteControls';
import { EmptyPlaceholder } from '@/components/common/EmptyPlaceholder';
import { LoadingPanel } from '@/components/common/LoadingPanel';
import { Panel } from '@/components/common/Panel';
import { useDateRange, useTimezone } from '@/components/hooks';
import {
  type SignupsTotals,
  useSignupsConnectionQuery,
  useSignupsStatsQuery,
} from '@/components/hooks/queries/useSignupsQuery';
import { UsersRound } from '@/components/icons';
import { MetricCard } from '@/components/metrics/MetricCard';
import { MetricsBar } from '@/components/metrics/MetricsBar';
import { formatLongNumber } from '@/lib/format';
import { SignupsChart } from './SignupsChart';
import { SignupsConnectForm } from './SignupsConnectForm';

export function SignupsPage({ websiteId }: { websiteId: string }) {
  const connection = useSignupsConnectionQuery(websiteId);

  if (connection.isLoading) {
    return <Loading placement="absolute" />;
  }

  if (connection.error) {
    return (
      <Panel>
        <EmptyPlaceholder
          icon={<UsersRound />}
          title="Sign-ups are not available"
          description="Only signed-in users who can view this website can see its sign-ups."
        />
      </Panel>
    );
  }

  if (!connection.data?.connected) {
    return (
      <Column gap>
        <Panel>
          <EmptyPlaceholder
            icon={<UsersRound />}
            title="Connect sign-ups"
            description="See how many people sign up to this website's app, next to its traffic."
          />
          <SignupsConnectForm websiteId={websiteId} />
        </Panel>
      </Column>
    );
  }

  return <SignupsReportView websiteId={websiteId} />;
}

function SignupsReportView({ websiteId }: { websiteId: string }) {
  const { timezone } = useTimezone();
  const {
    dateRange: { startDate, endDate, unit, value },
    isAllTime,
    hasComparison,
  } = useDateRange({ timezone });
  const { data, isLoading, isFetching, error } = useSignupsStatsQuery(websiteId);

  return (
    <Column gap>
      <WebsiteControls websiteId={websiteId} allowFilter={false} />
      {error ? (
        <Panel>
          <EmptyPlaceholder
            icon={<UsersRound />}
            title="Could not read sign-ups"
            description={error.message}
          />
          <SignupsConnectForm websiteId={websiteId} />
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
              <SignupsMetrics totals={data} showChange={!isAllTime && hasComparison} />
              <Panel>
                <SignupsChart
                  key={value}
                  series={[{ label: 'Sign-ups', data: data.chart }]}
                  unit={unit}
                  minDate={startDate}
                  maxDate={endDate}
                />
              </Panel>
            </Column>
          )}
        </LoadingPanel>
      )}
    </Column>
  );
}

export const signupRate = (newUsers: number, visitors: number) =>
  visitors ? (newUsers / visitors) * 100 : 0;

/** New users, total users and sign-ups per 100 visitors, for one website or several. */
export function SignupsMetrics({
  totals,
  showChange,
}: {
  totals: SignupsTotals;
  showChange: boolean;
}) {
  const rate = signupRate(totals.newUsers, totals.visitors);
  const previousRate = signupRate(totals.previousNewUsers, totals.previousVisitors);

  const metrics = [
    {
      label: 'New users',
      tooltip: 'People who signed up in the date range.',
      value: totals.newUsers,
      change: totals.newUsers - totals.previousNewUsers,
      formatValue: formatLongNumber,
    },
    {
      label: 'Total users',
      tooltip: 'Everyone signed up by the end of the date range.',
      value: totals.total,
      change: totals.total - totals.previousTotal,
      formatValue: formatLongNumber,
    },
    {
      label: 'Sign-ups per 100 visitors',
      tooltip: 'New users for every 100 visitors Umami counted in the same range.',
      value: rate,
      previousValue: previousRate,
      change: rate - previousRate,
      formatValue: (n: number) => n.toFixed(2),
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
