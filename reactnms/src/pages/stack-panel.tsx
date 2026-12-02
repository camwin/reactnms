import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { DeviceStack, StackCable, StackMember } from '@/lib/api';
import { cn } from '@/lib/cn';

function ringText(ring?: string) {
  if (ring === 'full') return 'Ring closed';
  if (ring === 'degraded') return 'Ring open';
  if (ring === 'down') return 'Ring down';
  return '';
}

function roleTone(role: string) {
  if (role === 'Master' || role === 'Active') return 'text-accent';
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

function pair(cable: StackCable) {
  return cable.fromMember < cable.toMember
    ? `${cable.fromMember}:${cable.toMember}`
    : `${cable.toMember}:${cable.fromMember}`;
}

function cableText(cable: StackCable) {
  const ports = [cable.fromPort, cable.toPort].filter(Boolean).join(' to ');
  const state = cable.operStatus === 1 ? 'up' : 'down';
  return `Switch ${cable.fromMember} to switch ${cable.toMember}${ports ? `, ${ports}` : ''}, ${state}`;
}

export function StackLabel({ count, ring }: { count: number; ring?: string }) {
  if (count < 2) return null;
  const tone = ring === 'down' ? 'bg-down' : ring === 'degraded' ? 'bg-warn' : ring === 'full' ? 'bg-accent' : 'bg-faint';
  return (
    <span className="ml-2 inline-flex items-center gap-2 align-middle text-xs text-fg">
      <span className="flex flex-col gap-0.5" aria-hidden>
        <span className={cn('block h-0.5 w-3 rounded-full', tone)} />
        <span className={cn('block h-0.5 w-3 rounded-full', tone)} />
        <span className={cn('block h-0.5 w-3 rounded-full', tone)} />
      </span>
      {count} switches
    </span>
  );
}

function MemberCard({ member }: { member: StackMember }) {
  const master = member.role === 'Master' || member.role === 'Active';
  return (
    <article className={cn('rounded-lg border bg-raised px-3 py-3', master ? 'border-accent' : 'border-line')}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-mono text-lg font-semibold tabular-nums">{member.memberId}</span>
        {member.role ? <span className={cn('text-xs font-medium', roleTone(member.role))}>{member.role}</span> : null}
      </div>
      <p className="mt-1 truncate text-sm text-muted">{member.model || '—'}</p>
      <p className="mt-0.5 truncate font-mono text-xs text-faint">{member.serialNumber || '—'}</p>
    </article>
  );
}

function CableJoin({ cables }: { cables: StackCable[] }) {
  if (!cables.length) return <div className="h-2" />;
  return (
    <div className="flex justify-center gap-8 py-1">
      {cables.map((cable, index) => (
        <div key={`${cable.fromMember}-${cable.toMember}-${cable.fromPort}-${index}`} className="flex max-w-28 flex-col items-center">
          <span className="sr-only">{cableText(cable)}</span>
          <span className={cn('block h-5 w-0.5', cable.operStatus === 1 ? 'bg-accent' : 'bg-down')} />
          <span className="truncate font-mono text-[10px] text-faint" title={cableText(cable)}>
            {[cable.fromPort, cable.toPort].filter(Boolean).join(' – ') || (cable.operStatus === 1 ? 'Up' : 'Down')}
          </span>
        </div>
      ))}
    </div>
  );
}

export function StackPicture({
  stack,
  count = 0,
  refreshing = false,
  onRefresh,
}: {
  stack: DeviceStack | null;
  count?: number;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const shown = membersOf(stack?.count || count, stack?.members);
  if (shown.length < 2) return null;
  const cables = stack?.cables || [];
  const adjacent = new Map<string, StackCable[]>();
  const closingKey = shown.length > 2 ? `${shown[0].memberId}:${shown[shown.length - 1].memberId}` : '';
  const closing: StackCable[] = [];
  const other: StackCable[] = [];
  for (let index = 0; index < shown.length - 1; index += 1) {
    adjacent.set(`${shown[index].memberId}:${shown[index + 1].memberId}`, []);
  }
  for (const cable of cables) {
    const key = pair(cable);
    if (adjacent.has(key)) adjacent.get(key)?.push(cable);
    else if (closingKey && key === closingKey) closing.push(cable);
    else other.push(cable);
  }
  const ring = ringText(stack?.ring);
  const closingUp = closing.length > 0 && closing.every((cable) => cable.operStatus === 1);
  const action: ReactNode = onRefresh ? (
    <Button tone="line" onClick={onRefresh} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</Button>
  ) : null;
  return (
    <section className="max-w-sm" aria-label={`Switch stack, ${shown.length} members`}>
      <div className="flex items-center justify-between gap-3">
        {ring ? <p className="font-mono text-xs text-muted">{ring}</p> : <span />}
        {action}
      </div>
      <div className={cn('relative mt-3', closing.length ? 'pl-7' : '')}>
        {closing.length ? (
          <span
            className={cn(
              'absolute bottom-8 left-1 top-8 w-4 rounded-l-lg border-y-2 border-l-2',
              closingUp ? 'border-accent' : 'border-down',
            )}
            title={closing.map(cableText).join('. ')}
          >
            <span className="sr-only">{closing.map(cableText).join('. ')}</span>
          </span>
        ) : null}
        <ol>
          {shown.map((member, index) => {
            const next = shown[index + 1];
            const join = next ? adjacent.get(`${member.memberId}:${next.memberId}`) || [] : [];
            return (
              <li key={member.entPhysicalIndex || member.memberId}>
                <MemberCard member={member} />
                {next ? <CableJoin cables={join} /> : null}
              </li>
            );
          })}
        </ol>
      </div>
      {other.length ? (
        <ul className="mt-3 text-sm text-muted">
          {other.map((cable, index) => (
            <li key={`${cable.fromMember}-${cable.toMember}-${index}`}>{cableText(cable)}</li>
          ))}
        </ul>
      ) : null}
      {stack && ((stack.ports || []).length > 0 || (stack.sensors || []).length > 0) ? (
        <div className="mt-4 flex flex-col gap-3">
          {(stack.ports || []).length > 0 ? (
            <details className="rounded-lg border border-line bg-surface">
              <summary className="cursor-pointer px-3 py-2 text-sm">Ports</summary>
              <div className="flex flex-col gap-3 px-3 pb-3">
                {shown.map((member) => {
                  const ports = (stack.ports || []).filter((port) => port.memberId === member.memberId && !port.stackLink);
                  if (!ports.length) return null;
                  return (
                    <div key={member.memberId}>
                      <h3 className="text-xs text-muted">Switch {member.memberId}</h3>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        {ports.map((port) => (
                          <div key={port.index} className={cn('truncate rounded-md border px-2 py-1 font-mono text-xs', port.operStatus === 1 ? 'border-accent/50 text-fg' : 'border-line text-muted')}>
                            {port.name}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          ) : null}
          {(stack.sensors || []).length > 0 ? (
            <details className="rounded-lg border border-line bg-surface">
              <summary className="cursor-pointer px-3 py-2 text-sm">Sensors</summary>
              <ul className="px-3 pb-3">
                {(stack.sensors || []).map((sensor) => (
                  <li key={sensor.entPhysicalIndex || sensor.name} className="border-b border-line py-1 text-sm last:border-b-0">
                    <span className="font-mono text-xs uppercase text-faint">{sensor.kind}</span> {sensor.name}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
