import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { fetchDeviceStack, type DeviceStack, type StackMember } from '@/lib/api';
import { cn } from '@/lib/cn';

function ringLabel(ring?: string) {
  if (ring === 'full') return 'Full';
  if (ring === 'degraded') return 'Open';
  if (ring === 'down') return 'Down';
  return 'Unknown';
}

function ringTone(ring?: string) {
  if (ring === 'down') return 'bg-down';
  if (ring === 'degraded') return 'bg-warn';
  if (ring === 'full') return 'bg-accent';
  return 'bg-faint';
}

function roleTone(role: string) {
  if (role === 'Active') return 'text-accent';
  if (role === 'Standby') return 'text-warn';
  return 'text-muted';
}

function membersOf(count: number, members?: StackMember[]) {
  if (members && members.length > 1) return [...members].sort((a, b) => a.memberId - b.memberId);
  if (count < 2) return [];
  return Array.from({ length: count }, (_, index) => ({
    memberId: index + 1,
    role: '',
    operStatus: '',
    model: '',
    serialNumber: '',
    priority: null,
    entPhysicalIndex: String(index + 1),
  }));
}

export function StackLabel({ count, ring }: { count: number; ring?: string }) {
  if (count < 2) return null;
  const tone = ringTone(ring);
  return (
    <span className="ml-2 inline-flex items-center gap-2 align-middle text-xs text-fg">
      <span className="flex flex-col gap-0.5" aria-hidden>
        <span className={cn('block h-0.5 w-3 rounded-full', tone)} />
        <span className={cn('block h-0.5 w-3 rounded-full', tone)} />
        <span className={cn('block h-0.5 w-3 rounded-full', tone)} />
      </span>
      Stack of {count}
    </span>
  );
}

export function StackPicture({
  count,
  ring,
  members,
  action,
}: {
  count: number;
  ring?: string;
  members?: StackMember[];
  action?: ReactNode;
}) {
  const shown = membersOf(count, members);
  if (shown.length < 2) return null;
  const tone = ringTone(ring);
  return (
    <section className="rounded-xl border border-line bg-surface px-4 py-4" aria-label={`Stack of ${shown.length}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Stack of {shown.length}</h2>
        <div className="flex items-center gap-3">
          <p className="font-mono text-xs text-muted">Ring {ringLabel(ring)}</p>
          {action}
        </div>
      </div>
      <ol className="mt-4 flex w-full max-w-xs flex-col">
        {shown.map((member, index) => (
          <li key={member.entPhysicalIndex || member.memberId}>
            <div className="rounded-lg border border-line bg-raised px-3 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono text-lg font-semibold tabular-nums">{member.memberId}</span>
                {member.role ? <span className={cn('text-xs', roleTone(member.role))}>{member.role}</span> : null}
              </div>
              {member.model ? <p className="mt-1 truncate text-sm text-muted">{member.model}</p> : null}
              {member.serialNumber ? <p className="mt-0.5 truncate font-mono text-xs text-faint">{member.serialNumber}</p> : null}
            </div>
            {index < shown.length - 1 ? (
              <div className="flex justify-center" aria-hidden>
                <span className={cn('block h-4 w-0.5', tone)} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function StackSection({ ip }: { ip: string }) {
  const [stack, setStack] = useState<DeviceStack | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  function load(refresh = false) {
    setLoading(true);
    fetchDeviceStack(ip, refresh)
      .then((body) => {
        setStack(body.stack);
        setError(body.error || '');
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not read the stack'))
      .finally(() => setLoading(false));
  }
  useEffect(() => {
    load(false);
  }, [ip]);
  if (loading && !stack) return <p className="px-4 py-6 text-sm text-muted">Reading the stack…</p>;
  if (!stack || stack.members.length < 2) {
    return <p className="px-4 py-6 text-sm text-muted">{error || 'This device does not look like a stack yet. Refresh after inventory has been read.'}</p>;
  }
  const members = [...stack.members].sort((a, b) => a.memberId - b.memberId);
  const sensors = stack.sensors || [];
  return (
    <div className="flex flex-col gap-4">
      <StackPicture
        count={stack.count}
        ring={stack.ring}
        members={stack.members}
        action={<Button tone="line" onClick={() => load(true)}>Refresh</Button>}
      />
      {error ? <p className="text-sm text-down">{error}</p> : null}
      <section className="rounded-xl border border-line bg-surface px-4 py-4">
        <h3 className="text-sm font-semibold">Links</h3>
        {stack.links?.length ? (
          <ul className="mt-3">
            {stack.links.map((link) => (
              <li key={link.index} className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-sm last:border-b-0">
                <span className="font-mono">{link.name}</span>
                <span className="text-muted">Switch {link.memberId ?? '—'} · {link.operStatus === 1 ? 'Up' : 'Down'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">No stack links found.</p>
        )}
      </section>
      <section className="rounded-xl border border-line bg-surface px-4 py-4">
        <h3 className="text-sm font-semibold">Ports</h3>
        {members.map((member) => {
          const ports = (stack.ports || []).filter((port) => port.memberId === member.memberId);
          return (
            <details key={member.memberId} className="mt-3 rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2 text-sm">Switch {member.memberId} · {ports.length}</summary>
              <div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:grid-cols-4 lg:grid-cols-6">
                {ports.map((port) => (
                  <div key={port.index} className={cn('rounded-md border px-2 py-2 font-mono text-xs', port.operStatus === 1 ? 'border-accent/50 text-fg' : 'border-line text-muted')}>
                    {port.name}
                  </div>
                ))}
                {ports.length === 0 ? <p className="text-sm text-muted">No ports for this switch.</p> : null}
              </div>
            </details>
          );
        })}
      </section>
      <section className="rounded-xl border border-line bg-surface px-4 py-4">
        <h3 className="text-sm font-semibold">Sensors</h3>
        {sensors.length === 0 ? <p className="mt-2 text-sm text-muted">No sensors reported.</p> : (
          members.map((member) => {
            const rows = sensors.filter((sensor) => sensor.memberId === member.memberId);
            if (!rows.length) return null;
            return (
              <div key={member.memberId} className="mt-3">
                <h4 className="text-sm text-muted">Switch {member.memberId}</h4>
                <ul>
                  {rows.map((sensor) => (
                    <li key={sensor.entPhysicalIndex || sensor.name} className="border-b border-line py-1 text-sm">
                      <span className="font-mono text-xs uppercase text-faint">{sensor.kind}</span> {sensor.name}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
