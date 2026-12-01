const STACK_LINK = /stacksub|stackport|stackwise|vcp-|vcp$|\bvsf\b|irf|stack[- ]?link/i;

export function isStackInterface(name) {
  return STACK_LINK.test(String(name || ''));
}

export function memberIdFromName(name) {
  const text = String(name || '').trim();
  if (!text) return { memberId: null, stackLink: false };
  if (isStackInterface(text)) {
    const slot = text.match(/(\d+)/);
    return { memberId: slot ? Number(slot[1]) : null, stackLink: true };
  }
  const cisco = text.match(/(?:Ethernet|GigabitEthernet|TenGigabitEthernet|FortyGigabitEthernet|HundredGigE|TwentyFiveGigE|FastEthernet|Te|Gi|Fo|Hu|Fa|Twe|Fi|Eth)(\d+)\//i);
  if (cisco) return { memberId: Number(cisco[1]), stackLink: false };
  const junos = text.match(/^[a-z]+-(\d+)\//i);
  if (junos) return { memberId: Number(junos[1]), stackLink: false };
  const extreme = text.match(/^(\d+):/);
  if (extreme) return { memberId: Number(extreme[1]), stackLink: false };
  const aruba = text.match(/^(\d+)\/\d+\/\d+/);
  if (aruba) return { memberId: Number(aruba[1]), stackLink: false };
  return { memberId: null, stackLink: false };
}

function cell(row, column) {
  if (!row) return undefined;
  return row[column] ?? row[String(column)];
}

function text(value) {
  return String(value ?? '').trim();
}

function roleFrom(value) {
  const raw = String(value || '').toLowerCase();
  if (/standby|backup/.test(raw)) return 'Standby';
  if (/master|active/.test(raw)) return 'Active';
  return 'Member';
}

function slotFrom(row, fallback) {
  const fromText = `${row.name} ${row.descr}`.match(/(?:switch|member|slot|unit)\s*(\d+)/i);
  if (fromText) return Number(fromText[1]);
  if (row.relPos > 0) return row.relPos;
  return fallback;
}

export function buildStack(entityTable) {
  const rows = [];
  for (const [index, row] of Object.entries(entityTable || {})) {
    rows.push({
      index: String(index),
      descr: text(cell(row, 2)),
      containedIn: text(cell(row, 4)) || '0',
      classId: Number(cell(row, 5) || 0),
      relPos: Number(cell(row, 6) || 0),
      name: text(cell(row, 7)),
      serial: text(cell(row, 11)),
      model: text(cell(row, 13)),
    });
  }
  const chassis = rows.filter((row) => row.classId === 3);
  const stackNodes = rows.filter((row) => row.classId === 11);
  if (chassis.length < 2 && stackNodes.length === 0) return null;
  const bodies = chassis.length > 1 ? chassis : stackNodes;
  const members = bodies.map((row, index) => ({
    memberId: slotFrom(row, index + 1),
    role: roleFrom(`${row.name} ${row.descr}`),
    operStatus: 'up',
    model: row.model || row.descr || '',
    serialNumber: row.serial || '',
    priority: null,
    entPhysicalIndex: row.index,
  }));
  const byIndex = new Map(members.map((member) => [member.entPhysicalIndex, member.memberId]));
  const sensors = rows
    .filter((row) => row.classId === 6 || row.classId === 7 || row.classId === 8)
    .map((row) => ({
      kind: row.classId === 6 ? 'power' : row.classId === 7 ? 'fan' : 'temperature',
      name: row.name || row.descr || `Sensor ${row.index}`,
      memberId: byIndex.get(row.containedIn) ?? null,
      entPhysicalIndex: row.index,
    }));
  return {
    members,
    sensors,
    links: [],
    ring: 'unknown',
    count: members.length,
  };
}

export function applyInterfaceMap(stack, interfaces) {
  if (!stack) return null;
  const links = [];
  const ports = [];
  for (const iface of interfaces || []) {
    const parsed = memberIdFromName(iface.name);
    const row = {
      index: String(iface.index ?? iface.if_index ?? ''),
      name: String(iface.name || ''),
      operStatus: Number(iface.operStatus ?? iface.oper_status ?? 0),
      memberId: parsed.memberId,
      stackLink: parsed.stackLink,
    };
    if (parsed.stackLink) links.push(row);
    else ports.push(row);
  }
  const upLinks = links.filter((link) => link.operStatus === 1).length;
  let ring = 'unknown';
  if (links.length) ring = upLinks >= stack.members.length ? 'full' : upLinks > 0 ? 'degraded' : 'down';
  return { ...stack, links, ports, ring };
}

export function alertMemberNote(stack, ifName) {
  if (!stack) return '';
  const parsed = memberIdFromName(ifName);
  const member = (stack.members || []).find((item) => item.memberId === parsed.memberId);
  if (!member) return '';
  const bits = [`switch ${member.memberId}`, member.role, member.model, member.serialNumber].filter(Boolean);
  return ` · ${bits.join(' ')}`;
}

export function applyStackTokens(message, stack, ifName) {
  const parsed = memberIdFromName(ifName);
  const member = (stack?.members || []).find((item) => item.memberId === parsed.memberId) || {};
  return String(message || '')
    .replaceAll('{{member_id}}', member.memberId == null ? '' : String(member.memberId))
    .replaceAll('{{member_role}}', member.role || '')
    .replaceAll('{{member_serial}}', member.serialNumber || '')
    .replaceAll('{{member_model}}', member.model || '');
}

const CISCO_ROLE = { 1: 'Active', 2: 'Member', 3: 'Member', 4: 'Standby' };
const CISCO_STATE = {
  1: 'waiting',
  2: 'progressing',
  3: 'added',
  4: 'ready',
  5: 'mismatch',
  6: 'mismatch',
  7: 'mismatch',
  8: 'init',
  9: 'provisioned',
  10: 'invalid',
  11: 'removed',
};

export function applyCiscoStack(stack, table, ringValue) {
  if (!stack) return null;
  const byPhysical = new Map();
  const byNumber = new Map();
  for (const [index, row] of Object.entries(table || {})) {
    const number = Number(cell(row, 1));
    const info = {
      role: Number(cell(row, 3)),
      priority: Number(cell(row, 4)),
      state: Number(cell(row, 6)),
    };
    byPhysical.set(String(index), info);
    if (Number.isFinite(number) && number > 0) byNumber.set(number, info);
  }
  const members = stack.members.map((member) => {
    const info = byPhysical.get(String(member.entPhysicalIndex)) || byNumber.get(member.memberId);
    if (!info) return member;
    return {
      ...member,
      role: CISCO_ROLE[info.role] || member.role,
      priority: Number.isFinite(info.priority) ? info.priority : member.priority,
      operStatus: CISCO_STATE[info.state] || member.operStatus,
    };
  });
  let ring = stack.ring;
  if (Number(ringValue) === 1) ring = 'full';
  else if (Number(ringValue) === 2 && ring !== 'down') ring = 'degraded';
  return { ...stack, members, ring, source: 'cisco-stackwise' };
}

export function ringLabel(ring) {
  if (ring === 'full') return 'Ring full';
  if (ring === 'degraded') return 'Ring degraded';
  if (ring === 'down') return 'Ring down';
  return 'Ring unknown';
}
