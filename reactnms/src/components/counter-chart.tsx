import { useEffect, useRef, useState } from 'react';
import 'uplot/dist/uPlot.min.css';
import type { CounterPoint } from '@/lib/api';

const MUTED = '#93a0b3';
const GRID = '#2c3848';
const TICK = '#7d8b9e';

const SERIES = [
  { key: 'inDiscards', label: 'In discards', stroke: '#e6b15a' },
  { key: 'outDiscards', label: 'Out discards', stroke: '#e07a3d' },
  { key: 'inErrors', label: 'In errors', stroke: '#e05a6a' },
  { key: 'outErrors', label: 'Out errors', stroke: '#c43d5a' },
  { key: 'inUnknown', label: 'Unknown protocols', stroke: '#7aa2f7' },
  { key: 'crc', label: 'CRC', stroke: '#c084fc' },
] as const;

function perSecond(points: CounterPoint[]) {
  const xs: number[] = [];
  const columns = SERIES.map(() => [] as number[]);
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const dt = (cur.t - prev.t) / 1000;
    if (dt <= 0) continue;
    xs.push(cur.t / 1000);
    SERIES.forEach((series, index) => {
      const delta = Number(cur[series.key] || 0) - Number(prev[series.key] || 0);
      columns[index].push(Math.max(0, delta / dt));
    });
  }
  return { xs, columns };
}

function formatCount(value: number) {
  if (value >= 100) return value.toFixed(0);
  if (value >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

export function CounterChart({ points }: { points: CounterPoint[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const rates = perSecond(points);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const series = perSecond(points);
    if (series.xs.length < 2) return;
    let plot: { destroy: () => void; setSize: (size: { width: number; height: number }) => void } | null = null;
    let observer: ResizeObserver | null = null;
    let cancel = false;
    (async () => {
      try {
        const { default: UPlot } = await import('uplot');
        if (cancel || !ref.current) return;
        const host = ref.current;
        plot = new UPlot(
          {
            width: host.clientWidth || 640,
            height: 180,
            series: [
              {},
              ...SERIES.map((item) => ({
                label: item.label,
                stroke: item.stroke,
                width: 2,
                value: (_plot: unknown, value: number | null) => (value == null ? '' : `${formatCount(value)}/s`),
              })),
            ],
            scales: { x: { time: true }, y: { range: [0, null] as [number, null] } },
            axes: [
              { stroke: MUTED, grid: { stroke: GRID }, ticks: { stroke: TICK } },
              {
                stroke: MUTED,
                grid: { stroke: GRID },
                ticks: { stroke: TICK },
                label: '/s',
                values: (_axis: unknown, vals: number[]) => vals.map((value) => formatCount(value ?? 0)),
              },
            ],
          },
          [series.xs, ...series.columns],
          host,
        );
        if (cancel) {
          plot.destroy();
          plot = null;
          return;
        }
        observer = new ResizeObserver(() => {
          const width = host.clientWidth;
          if (width > 0) plot?.setSize({ width, height: 180 });
        });
        observer.observe(host);
      } catch {
        if (!cancel) setFailed(true);
      }
    })();
    return () => {
      cancel = true;
      observer?.disconnect();
      plot?.destroy();
    };
  }, [points]);

  const last = rates.columns.map((column) => (column.length ? column[column.length - 1] : 0));
  return (
    <div>
      <div className="mb-1 font-mono text-xs text-muted">
        {SERIES.map((item, index) => `${item.label} ${formatCount(last[index] || 0)}/s`).join(' · ')}
      </div>
      {failed ? <p className="text-sm text-muted">Error chart could not start in this browser.</p> : <div ref={ref} className="w-full" />}
    </div>
  );
}
