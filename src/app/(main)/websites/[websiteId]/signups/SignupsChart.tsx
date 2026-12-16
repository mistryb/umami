// Fork-only: sign-ups over time, one bar series per website.
import { colord } from 'colord';
import { useCallback, useMemo } from 'react';
import { BarChart } from '@/components/charts/BarChart';
import { useLocale } from '@/components/hooks';
import { renderDateLabels } from '@/lib/charts';
import { CHART_COLORS } from '@/lib/constants';
import { generateTimeSeries } from '@/lib/date';

export interface SignupsChartProps {
  series: { label: string; data: { x: string; y: number }[] }[];
  unit: string;
  minDate: Date;
  maxDate: Date;
}

export function SignupsChart({ series, unit, minDate, maxDate }: SignupsChartProps) {
  const { locale, dateLocale } = useLocale();

  const chartData: any = useMemo(
    () => ({
      datasets: series.map(({ label, data }, index) => {
        const color = colord(CHART_COLORS[index % CHART_COLORS.length]);

        return {
          label,
          data: generateTimeSeries(data, minDate, maxDate, unit, dateLocale),
          backgroundColor: color.alpha(0.6).toRgbString(),
          borderColor: color.alpha(0.7).toRgbString(),
          borderWidth: 1,
        };
      }),
    }),
    [series, minDate, maxDate, unit, dateLocale],
  );

  const renderXLabel = useCallback(renderDateLabels(unit, locale), [unit, locale]);

  return (
    <BarChart
      chartData={chartData}
      unit={unit}
      minDate={minDate}
      maxDate={maxDate}
      stacked
      renderXLabel={renderXLabel}
      height="400px"
    />
  );
}
