import { colord } from 'colord';
import { useCallback, useMemo } from 'react';
import { BarChart } from '@/components/charts/BarChart';
import { useLocale } from '@/components/hooks';
import { renderDateLabels } from '@/lib/charts';
import { CHART_COLORS } from '@/lib/constants';
import { generateTimeSeries } from '@/lib/date';
import type { StripeChartPoint } from '@/lib/stripe';

export interface StripeChartProps {
  data: StripeChartPoint[];
  currency: string;
  unit: string;
  minDate: Date;
  maxDate: Date;
}

const SERIES = [
  { key: 'gross', label: 'Gross volume' },
  { key: 'net', label: 'Net volume' },
] as const;

export function StripeChart({ data, currency, unit, minDate, maxDate }: StripeChartProps) {
  const { locale, dateLocale } = useLocale();

  const chartData: any = useMemo(
    () => ({
      datasets: SERIES.map(({ key, label }, index) => {
        const color = colord(CHART_COLORS[index % CHART_COLORS.length]);

        return {
          label,
          data: generateTimeSeries(
            data.map(point => ({ x: point.t, y: point[key] })),
            minDate,
            maxDate,
            unit,
            dateLocale,
          ),
          backgroundColor: color.alpha(0.6).toRgbString(),
          borderColor: color.alpha(0.7).toRgbString(),
          borderWidth: 1,
        };
      }),
    }),
    [data, minDate, maxDate, unit, dateLocale],
  );

  const renderXLabel = useCallback(renderDateLabels(unit, locale), [unit, locale]);

  return (
    <BarChart
      chartData={chartData}
      unit={unit}
      minDate={minDate}
      maxDate={maxDate}
      currency={currency}
      stacked={false}
      renderXLabel={renderXLabel}
      height="400px"
    />
  );
}
