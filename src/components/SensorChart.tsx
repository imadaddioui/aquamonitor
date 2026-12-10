import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Title,
  Tooltip,
  type ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import type { Measurement, TimeRange } from '../types';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

interface SensorChartProps {
  title: string;
  unit: string;
  series: Measurement[];
  field: 'temperature' | 'ph' | 'niveau' | 'salinity';
  colorHex: string;
  fillHex: string;
  minThreshold?: number;
  maxThreshold?: number;
  range: TimeRange;
}

function formatChartLabel(iso: string, range: TimeRange): string {
  const d = new Date(iso);
  if (range === '1h' || range === '24h') {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit' });
}

export function SensorChart({
  title,
  unit,
  series,
  field,
  colorHex,
  fillHex,
  minThreshold,
  maxThreshold,
  range,
}: SensorChartProps) {
  const validPoints = series.filter((m) => m[field] !== null && m[field] !== undefined);
  const labels = series.map((m) => formatChartLabel(m.timestamp, range));
  const values = series.map((m) => m[field]);

  const latestVal = [...series].reverse().find((m) => m[field] !== null)?.[field] ?? null;
  const hasAnyData = validPoints.length > 0;

  const data = {
    labels,
    datasets: [
      {
        label: unit ? `${title} (${unit})` : title,
        data: values,
        borderColor: colorHex,
        backgroundColor: fillHex,
        borderWidth: 2,
        pointRadius: series.length > 45 ? 0 : 2.5,
        pointHoverRadius: 4,
        tension: 0.28,
        fill: true,
        spanGaps: false,
      },
      ...(minThreshold !== undefined
        ? [
            {
              label: `Min (${minThreshold})`,
              data: series.map(() => minThreshold),
              borderColor: 'rgba(217, 119, 6, 0.55)',
              borderWidth: 1,
              borderDash: [5, 5],
              pointRadius: 0,
              fill: false,
            },
          ]
        : []),
      ...(maxThreshold !== undefined
        ? [
            {
              label: `Max (${maxThreshold})`,
              data: series.map(() => maxThreshold),
              borderColor: 'rgba(220, 38, 38, 0.55)',
              borderWidth: 1,
              borderDash: [5, 5],
              pointRadius: 0,
              fill: false,
            },
          ]
        : []),
    ],
  };

  const options: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: 'index',
      intersect: false,
    },
    plugins: {
      legend: {
        display: true,
        position: 'top',
        align: 'end',
        labels: {
          boxWidth: 10,
          boxHeight: 2,
          usePointStyle: false,
          color: '#64748b',
          font: { family: 'DM Sans, system-ui, sans-serif', size: 11 },
        },
      },
      tooltip: {
        backgroundColor: '#0f172a',
        titleFont: { family: 'DM Sans, system-ui, sans-serif', size: 12 },
        bodyFont: { family: 'JetBrains Mono, monospace', size: 12 },
        padding: 10,
        cornerRadius: 6,
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          maxTicksLimit: 7,
          color: '#64748b',
          font: { family: 'JetBrains Mono, monospace', size: 10 },
        },
      },
      y: {
        grid: { color: 'rgba(148, 163, 184, 0.16)' },
        ticks: {
          color: '#64748b',
          font: { family: 'JetBrains Mono, monospace', size: 11 },
        },
      },
    },
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {minThreshold !== undefined && maxThreshold !== undefined
              ? `Target ${minThreshold}–${maxThreshold}${unit ? ` ${unit}` : ''}`
              : 'Time series evolution'}
          </p>
        </div>
        <div className="text-right font-mono tabular-nums text-sm font-semibold text-slate-900">
          {latestVal !== null ? `${latestVal}${unit ? ` ${unit}` : ''}` : 'N/A'}
        </div>
      </div>

      <div className="h-56 w-full relative">
        {hasAnyData ? (
          <Line data={data} options={options} />
        ) : (
          <div className="h-full w-full rounded-lg border border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-slate-700">No sensor telemetry available (N/A)</p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              This probe returned null values during the selected window. Measurements are never fabricated.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
