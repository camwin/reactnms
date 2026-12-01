import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { Panel } from '@/components/nms/bits';
import { RateChart } from '@/components/rate-chart';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { fetchDevice, fetchTraffic, trafficWindow, type TrafficPoint, type TrafficRange } from '@/lib/api';

const RANGES: { value: TrafficRange; label: string }[] = [
  { value: '1h', label: 'Last hour' },
  { value: '6h', label: 'Last 6 hours' },
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
];

function localInput(ms: number) {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function InterfaceGraph() {
  const { ip = '', index = '' } = useParams();
  const [params] = useSearchParams();
  const initial = trafficWindow('24h');
  const [range, setRange] = useState<TrafficRange>('24h');
  const [fromText, setFromText] = useState(params.get('from') || localInput(initial.from));
  const [toText, setToText] = useState(params.get('to') || localInput(initial.to));
  const [points, setPoints] = useState<TrafficPoint[]>([]);
  const [name, setName] = useState(`Interface ${index}`);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!ip) return;
    let cancel = false;
    fetchDevice(ip)
      .then((device) => {
        if (cancel) return;
        const iface = (device.interfaces || []).find((item) => String(item.index) === String(index));
        if (!iface) return;
        const alias = (iface.alias || '').trim();
        setName(alias ? `${iface.name} — ${alias}` : iface.name || `Interface ${index}`);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [ip, index]);

  useEffect(() => {
    if (!ip || !index) return;
    let cancel = false;
    const from = new Date(fromText).getTime();
    const to = new Date(toText).getTime();
    const span = Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to } : undefined;
    fetchTraffic(ip, [index], range, span)
      .then((series) => {
        if (!cancel) {
          setPoints(series[index] || []);
          setError('');
        }
      })
      .catch((err: unknown) => {
        if (!cancel) setError(err instanceof Error ? err.message : 'Could not load history');
      });
    return () => {
      cancel = true;
    };
  }, [ip, index, range, fromText, toText]);

  function applyPreset(next: TrafficRange) {
    const span = trafficWindow(next);
    setRange(next);
    setFromText(localInput(span.from));
    setToText(localInput(span.to));
  }

  return (
    <div className="flex flex-col gap-4">
      <Link to={`/devices/${encodeURIComponent(ip)}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted">
        <ChevronLeft className="size-4" aria-hidden />
        {ip}
      </Link>
      <div>
        <h1 className="font-mono text-2xl font-semibold tracking-tight">{name}</h1>
        <p className="mt-1 text-sm text-muted">Minute samples are kept for 30 days. Ranges longer than two hours use those samples.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Select ariaLabel="History range" value={range} onValueChange={(value) => applyPreset(value as TrafficRange)} options={RANGES} />
        <label className="flex flex-col gap-1 text-sm">
          From
          <Input aria-label="From" type="datetime-local" value={fromText} onChange={(event) => setFromText(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          To
          <Input aria-label="To" type="datetime-local" value={toText} onChange={(event) => setToText(event.target.value)} />
        </label>
        <Button tone="line" onClick={() => applyPreset(range)}>Use preset</Button>
      </div>
      {error ? <p className="text-sm text-down">{error}</p> : null}
      <Panel title={name}>
        <div className="px-4 py-3">
          <div className="mb-2 font-mono text-xs text-faint">{points.length} points</div>
          {points.length < 2 ? <p className="text-sm text-muted">Collecting data… ({points.length}/2)</p> : <RateChart points={points} />}
        </div>
      </Panel>
    </div>
  );
}
