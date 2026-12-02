import test from 'node:test';
import assert from 'node:assert/strict';
import { alertMemberNote, applyCiscoStack, applyExtremeStack, applyInterfaceMap, applyStackTokens, buildStack, isStackInterface, memberIdFromName, mergeStacks, stackFromInterfaces } from './stacks.js';

test('two chassis become stack members and stack ports stay out of the ethernet list', () => {
  const stack = buildStack({
    1: { 2: 'Switch 1 - Master', 4: 0, 5: 3, 6: 1, 7: 'Switch 1', 11: 'FOC1', 13: 'C9300-48P' },
    2: { 2: 'Switch 2', 4: 0, 5: 3, 6: 2, 7: 'Switch 2', 11: 'FOC2', 13: 'C9300-48P' },
    3: { 2: 'Switch 1 inlet', 4: 1, 5: 8, 7: 'Temp 1', 11: '', 13: '' },
  });
  assert.equal(stack.count, 2);
  assert.equal(stack.members[0].role, 'Master');
  assert.equal(stack.members[0].serialNumber, 'FOC1');
  assert.equal(stack.sensors[0].memberId, 1);
  const mapped = applyInterfaceMap(stack, [
    { index: '1', name: 'GigabitEthernet1/0/1', operStatus: 1 },
    { index: '2', name: 'GigabitEthernet2/0/1', operStatus: 1 },
    { index: '3', name: 'StackPort1', operStatus: 1 },
    { index: '4', name: 'StackSub-St1-1', operStatus: 2 },
  ]);
  assert.deepEqual(mapped.ports.map((port) => port.memberId), [1, 2]);
  assert.equal(mapped.links.length, 2);
  assert.equal(mapped.ring, 'degraded');
  assert.equal(isStackInterface('VCP-0'), true);
  assert.equal(memberIdFromName('xe-0/0/1').memberId, 0);
  assert.match(alertMemberNote(mapped, 'GigabitEthernet2/0/1'), /switch 2/);
  assert.equal(applyStackTokens('member {{member_id}} {{member_serial}}', mapped, 'GigabitEthernet1/0/1'), 'member 1 FOC1');
});

test('a single chassis is not a stack', () => {
  assert.equal(buildStack({ 1: { 5: 3, 7: 'Chassis', 11: 'ABC', 13: 'C9200' } }), null);
});

test('9200 switch modules are members when the stack is one chassis', () => {
  const stack = buildStack({
    1: { 2: 'c92xx Stack', 5: 3, 7: 'c92xx Stack', 11: '', 13: '' },
    1000: { 2: 'C9200L-48P-4X', 5: 9, 7: 'Switch 1', 11: 'FOC1', 13: 'C9200L-48P-4X' },
    2000: { 2: 'C9200L-48P-4X', 5: 9, 7: 'Switch 2', 11: 'FOC2', 13: 'C9200L-48P-4X' },
    1001: { 2: 'Power Supply', 5: 6, 7: 'Switch 1 - Power Supply A', 11: 'PSU1', 13: 'PWR-C5-1KWAC' },
  });
  assert.equal(stack.count, 2);
  assert.equal(stack.members[0].serialNumber, 'FOC1');
  assert.equal(stack.members[1].memberId, 2);
});

test('interface names still show a 9200 stack when inventory only saw switch 1', () => {
  const names = stackFromInterfaces([
    { name: 'GigabitEthernet1/0/4' },
    { name: 'GigabitEthernet2/0/37' },
    { name: 'GigabitEthernet3/0/1' },
    { name: 'GigabitEthernet4/0/2' },
    { name: 'TenGigabitEthernet1/1/1' },
    { name: 'Port-channel1' },
  ], 'Cisco IOS Software, Catalyst L3 Switch Software (CAT9K_LITE_IOSXE), Version 17.9.5');
  assert.deepEqual(names.members.map((member) => member.memberId), [1, 2, 3, 4]);
  assert.equal(stackFromInterfaces([{ name: 'GigabitEthernet1/0/1' }], 'CAT9K_LITE_IOSXE'), null);
  assert.equal(stackFromInterfaces([
    { name: 'GigabitEthernet1/0/1' },
    { name: 'GigabitEthernet2/0/1' },
  ], 'Cisco Catalyst 9400'), null);
  const merged = mergeStacks(null, names);
  assert.equal(merged.count, 4);
  const withSerial = mergeStacks({
    members: [{ memberId: 1, role: 'Active', operStatus: 'ready', model: 'C9200L-48P-4X', serialNumber: 'FOC1', priority: 15, entPhysicalIndex: '1000' }],
    sensors: [],
    count: 1,
  }, names);
  assert.equal(withSerial.members.find((member) => member.memberId === 1).serialNumber, 'FOC1');
  assert.equal(withSerial.members.find((member) => member.memberId === 1).role, 'Active');
  assert.equal(withSerial.count, 4);
});

test('Cisco StackWise role and ring override the entity guess', () => {
  const stack = buildStack({
    10: { 2: 'Switch 1', 5: 3, 6: 1, 7: 'Switch 1', 11: 'FOC1', 13: 'C9300' },
    20: { 2: 'Switch 2', 5: 3, 6: 2, 7: 'Switch 2', 11: 'FOC2', 13: 'C9300' },
  });
  const next = applyCiscoStack(stack, {
    10: { 1: 1, 3: 1, 4: 15, 6: 4 },
    20: { 1: 2, 3: 4, 4: 14, 6: 4 },
  }, 1);
  assert.equal(next.members[0].role, 'Master');
  assert.equal(next.members[0].priority, 15);
  assert.equal(next.members[1].role, 'Standby');
  assert.equal(next.ring, 'full');
  assert.equal(next.source, 'cisco-stackwise');
});

test('Cisco StackWise fills every member, the master, and the real cables', () => {
  const names = stackFromInterfaces([
    { name: 'GigabitEthernet1/0/1' },
    { name: 'GigabitEthernet2/0/1' },
    { name: 'GigabitEthernet3/0/1' },
    { name: 'GigabitEthernet4/0/1' },
  ], 'CAT9K_LITE_IOSXE');
  const next = applyCiscoStack(names, {
    1000: { 1: 1, 3: 1, 4: 15, 6: 4 },
    2000: { 1: 2, 3: 2, 4: 14, 6: 4 },
    3000: { 1: 3, 3: 2, 4: 13, 6: 4 },
    4000: { 1: 4, 3: 4, 4: 12, 6: 4 },
  }, 1, {
    identities: {
      1000: { model: 'C9200L-48P-4X', serial: 'FOC1' },
      2000: { model: 'C9200L-48P-4X', serial: 'FOC2' },
      3000: { serial: 'FOC3' },
      4000: { serial: 'FOC4' },
    },
    modules: [{ memberId: 3, model: 'C9200L-24P-4X', serialNumber: 'IGNORED' }],
    ports: {
      10: { 1: 1, 2: 2000 },
      11: { 1: 1, 2: 4000 },
      20: { 1: 1, 2: 1000 },
      21: { 1: 1, 2: 3000 },
      30: { 1: 1, 2: 2000 },
      31: { 1: 2, 2: 4000 },
      40: { 1: 1, 2: 3000 },
      41: { 1: 1, 2: 1000 },
    },
    portNames: {
      10: 'StackPort1/1',
      11: 'StackPort1/2',
      20: 'StackPort2/1',
      21: 'StackPort2/2',
      30: 'StackPort3/1',
      31: 'StackPort3/2',
      40: 'StackPort4/1',
      41: 'StackPort4/2',
    },
  });
  assert.deepEqual(next.members.map((member) => member.memberId), [1, 2, 3, 4]);
  assert.equal(next.members[0].role, 'Master');
  assert.equal(next.members[1].serialNumber, 'FOC2');
  assert.equal(next.members[2].model, 'C9200L-24P-4X');
  assert.equal(next.members[2].serialNumber, 'FOC3');
  assert.equal(next.members[3].role, 'Standby');
  assert.equal(next.ring, 'full');
  const closed = next.cables.find((cable) => cable.fromMember === 1 && cable.toMember === 4);
  const broken = next.cables.find((cable) => cable.fromMember === 3 && cable.toMember === 4);
  assert.equal(closed.operStatus, 1);
  assert.equal(broken.operStatus, 2);
  assert.equal(next.cables.length, 4);
  const kept = applyInterfaceMap(next, [{ index: '1', name: 'GigabitEthernet1/0/1', operStatus: 1 }]);
  assert.equal(kept.ring, 'full');
  assert.equal(kept.cables.length, 4);
});

test('Extreme stacking reports the master, serials, and stack-port peers', () => {
  const names = stackFromInterfaces([
    { name: '1:1' },
    { name: '1:2' },
    { name: '2:1' },
  ], 'ExtremeXOS version 32.6');
  assert.deepEqual(names.members.map((member) => member.memberId), [1, 2]);
  assert.equal(stackFromInterfaces([{ name: '1:1' }, { name: '1:2' }], 'ExtremeXOS'), null);
  const next = applyExtremeStack(null, {
    1: { 1: 1, 3: 1, 4: 1, 5: 10, 6: 'aa:bb:cc:dd:ee:01', 14: 10 },
    2: { 1: 2, 3: 1, 4: 2, 5: 20, 6: Buffer.from([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x02]), 14: 5 },
  }, {
    identities: {
      10: { model: 'X460-48p', serial: 'EX1' },
      20: { model: 'X460-48p', serial: 'EX2' },
    },
    ports: {
      51: { 2: 'aa:bb:cc:dd:ee:02', 4: 1 },
      52: { 2: 'aa:bb:cc:dd:ee:01', 4: 1 },
      53: { 2: 'aabbccddee02', 4: 1 },
      54: { 2: 'aa-bb-cc-dd-ee-01', 4: 2 },
    },
    portNames: {
      51: '1:51',
      52: '2:51',
      53: '1:52',
      54: '2:52',
    },
  });
  assert.equal(next.members[0].role, 'Master');
  assert.equal(next.members[0].serialNumber, 'EX1');
  assert.equal(next.members[1].model, 'X460-48p');
  assert.equal(next.members[1].role, 'Member');
  assert.equal(next.cables.length, 2);
  assert.equal(next.cables.filter((cable) => cable.operStatus === 1).length, 1);
  assert.equal(next.ring, 'degraded');
  assert.equal(next.source, 'extreme-stack');
});
