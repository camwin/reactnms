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
  if (/master|active/.test(raw)) return 'Master';
  return 'Member';
}

function slotFrom(row, fallback) {
  const fromText = `${row.name} ${row.descr}`.match(/(?:switch|member|slot|unit)\s*(\d+)/i);
  if (fromText) return Number(fromText[1]);
  if (row.relPos > 0) return row.relPos;
  return fallback;
}

function blankMember(memberId) {
  return {
    memberId,
    role: 'Member',
    operStatus: 'up',
    model: '',
    serialNumber: '',
    priority: null,
    entPhysicalIndex: '',
  };
}

export function macKey(value) {
  if (Buffer.isBuffer(value)) {
    if (value.length === 6) return [...value].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return macKey(value.toString('utf8'));
  }
  if (Array.isArray(value) && value.length === 6 && value.every((byte) => Number.isFinite(Number(byte)))) {
    return value.map((byte) => Number(byte).toString(16).padStart(2, '0')).join('');
  }
  const hex = String(value ?? '').toLowerCase().replace(/[^0-9a-f]/g, '');
  return hex.length === 12 ? hex : '';
}

function pickModel(identity) {
  const model = text(identity?.model);
  if (model && !/^switch\s+\d+$/i.test(model)) return model;
  const descr = text(identity?.descr);
  if (descr && !/^switch\s+\d+/i.test(descr) && !/stack/i.test(descr)) return descr;
  const name = text(identity?.name);
  if (name && !/^switch\s+\d+$/i.test(name)) return name;
  return '';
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
  const switchModules = rows.filter((row) => row.classId === 9 && /^switch\s+\d+$/i.test(row.name));
  if (chassis.length < 2 && stackNodes.length === 0 && switchModules.length < 2) return null;
  const bodies = chassis.length > 1 ? chassis : switchModules.length > 1 ? switchModules : stackNodes;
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
    ports: [],
    cables: [],
    ring: 'unknown',
    count: members.length,
  };
}

const CHASSIS_PLATFORM = /C9[456]00|WS-C45|WS-C65|Catalyst\s*(45|65|94|95|96)00/i;
const CISCO_MEMBER_PORT = /(?:Ethernet|GigabitEthernet|TenGigabitEthernet|FortyGigabitEthernet|HundredGigE|TwentyFiveGigE|TwoGigabitEthernet|FastEthernet|Te|Gi|Fo|Hu|Fa|Twe|Fi|Tw|Eth)\d+\/\d+\/\d+/i;
const EXTREME_HINT = /extreme|\bexos\b|\bvsp\b|\bvoss\b/i;

function namedStack(members) {
  const list = [...members.values()].sort((a, b) => a.memberId - b.memberId);
  if (list.length < 2) return null;
  return {
    members: list,
    sensors: [],
    links: [],
    ports: [],
    cables: [],
    ring: 'unknown',
    count: list.length,
    source: 'interface-names',
  };
}

// Fixed stacks such as a 9200L name ports Switch/0/port for every member, even when the
// entity table only returned the first switch. Chassis platforms use the same shape for slots.
export function stackFromInterfaces(interfaces, hint = '') {
  const hintText = String(hint || '');
  if (EXTREME_HINT.test(hintText)) {
    const members = new Map();
    for (const iface of interfaces || []) {
      const name = String(iface?.name || '').trim();
      const match = name.match(/^(\d+):/);
      if (!match) continue;
      const memberId = Number(match[1]);
      if (!Number.isFinite(memberId) || members.has(memberId)) continue;
      members.set(memberId, blankMember(memberId));
    }
    return namedStack(members);
  }
  if (CHASSIS_PLATFORM.test(hintText)) return null;
  const members = new Map();
  for (const iface of interfaces || []) {
    const name = String(iface?.name || '');
    if (!CISCO_MEMBER_PORT.test(name)) continue;
    const parsed = memberIdFromName(name);
    if (parsed.stackLink || parsed.memberId == null || members.has(parsed.memberId)) continue;
    members.set(parsed.memberId, blankMember(parsed.memberId));
  }
  return namedStack(members);
}

function knownRing(stacks) {
  return stacks.map((stack) => stack.ring).find((ring) => ring && ring !== 'unknown') || 'unknown';
}

export function mergeStacks(left, right) {
  const stacks = [left, right].filter((stack) => stack && Array.isArray(stack.members) && stack.members.length > 0);
  if (!stacks.length) return null;
  const byId = new Map();
  for (const stack of stacks) {
    for (const member of stack.members) {
      const prior = byId.get(member.memberId) || {};
      const role = prior.role && prior.role !== 'Member' ? prior.role : (member.role || prior.role || 'Member');
      const operStatus = prior.operStatus && prior.operStatus !== 'up' ? prior.operStatus : (member.operStatus || prior.operStatus || 'up');
      byId.set(member.memberId, {
        memberId: member.memberId,
        role,
        operStatus,
        model: prior.model || member.model || '',
        serialNumber: prior.serialNumber || member.serialNumber || '',
        priority: prior.priority == null ? (member.priority ?? null) : prior.priority,
        entPhysicalIndex: prior.entPhysicalIndex || member.entPhysicalIndex || '',
      });
    }
  }
  const members = [...byId.values()].sort((a, b) => a.memberId - b.memberId);
  if (members.length < 2) return null;
  const probedAt = stacks.reduce((max, stack) => Math.max(max, Number(stack.probedAt) || 0), 0);
  return {
    members,
    sensors: stacks.find((stack) => stack.sensors?.length)?.sensors || [],
    links: [],
    ports: [],
    cables: stacks.find((stack) => stack.cables?.length)?.cables || [],
    ring: knownRing(stacks),
    count: members.length,
    source: stacks.map((stack) => stack.source).filter(Boolean).join('+'),
    ...(probedAt ? { probedAt } : {}),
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
  const vendorRing = stack.ring && stack.ring !== 'unknown' && (stack.cables?.length || /cisco-stackwise|extreme-stack/.test(String(stack.source || '')));
  let ring = stack.ring && stack.ring !== 'unknown' ? stack.ring : 'unknown';
  if (!vendorRing && links.length) {
    const upLinks = links.filter((link) => link.operStatus === 1).length;
    ring = upLinks >= stack.members.length ? 'full' : upLinks > 0 ? 'degraded' : 'down';
  }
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

const CISCO_ROLE = { 1: 'Master', 2: 'Member', 3: 'Member', 4: 'Standby' };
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
const EXTREME_ROLE = { 1: 'Master', 2: 'Member' };
const EXTREME_OPER = { 1: 'up', 2: 'down', 3: 'mismatch' };

function mergeMemberLists(existing, discovered) {
  const pool = existing.map((member) => ({ ...member }));
  const used = new Set();
  for (const member of discovered) {
    let slot = pool.findIndex((prior, index) => !used.has(index) && prior.entPhysicalIndex && prior.entPhysicalIndex === member.entPhysicalIndex);
    if (slot < 0) slot = pool.findIndex((prior, index) => !used.has(index) && prior.memberId === member.memberId);
    const prior = slot >= 0 ? pool[slot] : {};
    const next = {
      memberId: member.memberId || prior.memberId,
      role: member.role || prior.role || 'Member',
      operStatus: member.operStatus || prior.operStatus || 'up',
      model: member.model || prior.model || '',
      serialNumber: member.serialNumber || prior.serialNumber || '',
      priority: member.priority == null ? (prior.priority ?? null) : member.priority,
      entPhysicalIndex: member.entPhysicalIndex || prior.entPhysicalIndex || '',
    };
    if (slot >= 0) {
      used.add(slot);
      pool[slot] = next;
    } else pool.push(next);
  }
  return pool.sort((a, b) => a.memberId - b.memberId);
}

function pairCables(directed) {
  const pending = directed.map((edge, index) => ({ ...edge, index }));
  const used = new Set();
  const cables = [];
  for (const edge of pending) {
    if (used.has(edge.index)) continue;
    used.add(edge.index);
    const reverse = pending.find((other) => !used.has(other.index) && other.fromMember === edge.toMember && other.toMember === edge.fromMember);
    if (reverse) used.add(reverse.index);
    const low = Math.min(edge.fromMember, edge.toMember);
    const high = Math.max(edge.fromMember, edge.toMember);
    const lowPort = edge.fromMember === low ? edge.fromPort : (reverse?.fromPort || '');
    const highPort = edge.fromMember === high ? edge.fromPort : (reverse?.fromPort || '');
    const up = edge.operStatus === 1 && (!reverse || reverse.operStatus === 1);
    cables.push({
      fromMember: low,
      toMember: high,
      fromPort: lowPort,
      toPort: highPort,
      operStatus: up ? 1 : 2,
    });
  }
  return cables;
}

export function ringFromCables(cables, memberCount, ringValue) {
  if (Number(ringValue) === 1) return 'full';
  if (Number(ringValue) === 2) {
    return (cables || []).some((cable) => cable.operStatus === 1) ? 'degraded' : 'down';
  }
  const up = (cables || []).filter((cable) => cable.operStatus === 1);
  if (!(cables || []).length) return 'unknown';
  if (!up.length) return 'down';
  const degree = new Map();
  for (const cable of up) {
    degree.set(cable.fromMember, (degree.get(cable.fromMember) || 0) + 1);
    degree.set(cable.toMember, (degree.get(cable.toMember) || 0) + 1);
  }
  const seen = [...degree.keys()];
  if (memberCount >= 2 && seen.length === memberCount && seen.every((id) => degree.get(id) === 2)) return 'full';
  return 'degraded';
}

function ciscoCables(portTable, portNames, physicalToMember) {
  const directed = [];
  for (const [ifIndex, row] of Object.entries(portTable || {})) {
    const neighbor = Number(cell(row, 2));
    if (!Number.isFinite(neighbor) || neighbor <= 0) continue;
    const toMember = physicalToMember.get(String(neighbor));
    const name = text(portNames?.[ifIndex] || portNames?.[String(ifIndex)] || '');
    const fromMember = memberIdFromName(name).memberId;
    if (!fromMember || !toMember || fromMember === toMember) continue;
    directed.push({
      fromMember,
      toMember,
      fromPort: name,
      operStatus: Number(cell(row, 1)) === 1 ? 1 : 2,
    });
  }
  return pairCables(directed);
}

export function applyCiscoStack(stack, table, ringValue, extra = {}) {
  const identities = extra.identities || {};
  const modules = extra.modules || [];
  const discovered = [];
  for (const [index, row] of Object.entries(table || {})) {
    const number = Number(cell(row, 1));
    if (!Number.isFinite(number) || number <= 0) continue;
    const identity = identities[index] || identities[String(index)] || {};
    const moduleRow = modules.find((item) => item.memberId === number) || {};
    const priority = Number(cell(row, 4));
    const state = Number(cell(row, 6));
    discovered.push({
      memberId: number,
      role: CISCO_ROLE[Number(cell(row, 3))] || 'Member',
      operStatus: CISCO_STATE[state] || 'up',
      model: pickModel(identity) || moduleRow.model || '',
      serialNumber: text(identity.serial) || moduleRow.serialNumber || '',
      priority: Number.isFinite(priority) ? priority : null,
      entPhysicalIndex: String(index),
    });
  }
  const members = mergeMemberLists(stack?.members || [], discovered);
  if (members.length < 2) return stack || null;
  const physicalToMember = new Map();
  for (const member of members) {
    if (member.entPhysicalIndex) physicalToMember.set(String(member.entPhysicalIndex), member.memberId);
  }
  const cables = extra.ports ? ciscoCables(extra.ports, extra.portNames || {}, physicalToMember) : (stack?.cables || []);
  const ring = discovered.length ? ringFromCables(cables, members.length, ringValue) : (stack?.ring || 'unknown');
  return {
    members,
    sensors: stack?.sensors || [],
    links: stack?.links || [],
    ports: stack?.ports || [],
    cables,
    ring: ring === 'unknown' ? (stack?.ring || 'unknown') : ring,
    count: members.length,
    source: discovered.length ? 'cisco-stackwise' : (stack?.source || ''),
    ...(stack?.probedAt ? { probedAt: stack.probedAt } : {}),
  };
}

function extremeCables(portTable, portNames, macToMember) {
  const directed = [];
  for (const [ifIndex, row] of Object.entries(portTable || {})) {
    const mac = macKey(cell(row, 2));
    if (!mac || mac === '000000000000') continue;
    const toMember = macToMember.get(mac);
    const name = text(portNames?.[ifIndex] || portNames?.[String(ifIndex)] || '');
    const fromMember = memberIdFromName(name).memberId;
    if (!fromMember || !toMember || fromMember === toMember) continue;
    directed.push({
      fromMember,
      toMember,
      fromPort: name,
      operStatus: Number(cell(row, 4)) === 1 ? 1 : 2,
    });
  }
  return pairCables(directed);
}

export function applyExtremeStack(stack, table, extra = {}) {
  const identities = extra.identities || {};
  const discovered = [];
  const macToMember = new Map();
  for (const [index, row] of Object.entries(table || {})) {
    const slot = Number(cell(row, 1)) || Number(index);
    if (!Number.isFinite(slot) || slot <= 0) continue;
    const physical = text(cell(row, 5));
    const identity = identities[physical] || {};
    const priority = Number(cell(row, 14));
    const mac = macKey(cell(row, 6));
    discovered.push({
      memberId: slot,
      role: EXTREME_ROLE[Number(cell(row, 4))] || 'Member',
      operStatus: EXTREME_OPER[Number(cell(row, 3))] || 'up',
      model: pickModel(identity),
      serialNumber: text(identity.serial),
      priority: Number.isFinite(priority) ? priority : null,
      entPhysicalIndex: physical,
    });
    if (mac && mac !== '000000000000') macToMember.set(mac, slot);
  }
  const members = mergeMemberLists(stack?.members || [], discovered);
  if (members.length < 2) return stack || null;
  const cables = extra.ports ? extremeCables(extra.ports, extra.portNames || {}, macToMember) : (stack?.cables || []);
  const ring = discovered.length ? ringFromCables(cables, members.length) : (stack?.ring || 'unknown');
  return {
    members,
    sensors: stack?.sensors || [],
    links: stack?.links || [],
    ports: stack?.ports || [],
    cables,
    ring,
    count: members.length,
    source: discovered.length ? 'extreme-stack' : (stack?.source || ''),
    ...(stack?.probedAt ? { probedAt: stack.probedAt } : {}),
  };
}

export function ringLabel(ring) {
  if (ring === 'full') return 'Ring closed';
  if (ring === 'degraded') return 'Ring open';
  if (ring === 'down') return 'Ring down';
  return '';
}
