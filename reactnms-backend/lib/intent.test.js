import test from 'node:test';
import assert from 'node:assert/strict';
import { intentDiffs } from './intent.js';

test('intent diffs name, location, and serial when both sides are present', () => {
  assert.deepEqual(intentDiffs(
    { name: 'core-a', site: 'HQ', serial: 'ABC' },
    { name: 'core-b', location: 'Remote', serial: 'ABC' },
  ), ['name', 'location']);
  assert.deepEqual(intentDiffs(
    { name: 'core-a', site: 'Building HQ', serial: '' },
    { name: 'core-a', location: 'HQ', serial: 'ABC' },
  ), []);
});
