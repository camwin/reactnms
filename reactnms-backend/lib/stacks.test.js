import test from 'node:test';
import assert from 'node:assert/strict';
import { alertMemberNote, applyCiscoStack, applyInterfaceMap, applyStackTokens, buildStack, isStackInterface, memberIdFromName } from './stacks.js';

test('two chassis become stack members and stack ports stay out of the ethernet list', () => {
  const stack = buildStack({
    1: { 2: 'Switch 1 - Master', 4: 0, 5: 3, 6: 1, 7: 'Switch 1', 11: 'FOC1', 13: 'C9300-48P' },
    2: { 2: 'Switch 2', 4: 0, 5: 3, 6: 2, 7: 'Switch 2', 11: 'FOC2', 13: 'C9300-48P' },
    3: { 2: 'Switch 1 inlet', 4: 1, 5: 8, 7: 'Temp 1', 11: '', 13: '' },
  });
  assert.equal(stack.count, 2);
  assert.equal(stack.members[0].role, 'Active');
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

test('Cisco StackWise role and ring override the entity guess', () => {
  const stack = buildStack({
    10: { 2: 'Switch 1', 5: 3, 6: 1, 7: 'Switch 1', 11: 'FOC1', 13: 'C9300' },
    20: { 2: 'Switch 2', 5: 3, 6: 2, 7: 'Switch 2', 11: 'FOC2', 13: 'C9300' },
  });
  const next = applyCiscoStack(stack, {
    10: { 1: 1, 3: 1, 4: 15, 6: 4 },
    20: { 1: 2, 3: 4, 4: 14, 6: 4 },
  }, 1);
  assert.equal(next.members[0].role, 'Active');
  assert.equal(next.members[0].priority, 15);
  assert.equal(next.members[1].role, 'Standby');
  assert.equal(next.ring, 'full');
  assert.equal(next.source, 'cisco-stackwise');
});
