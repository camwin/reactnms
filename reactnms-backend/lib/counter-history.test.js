import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ensureCounterTables, recordCounters } from './counter-history.js';

function openDb() {
  const db = new Database(':memory:');
  ensureCounterTables(db);
  return db;
}

test('counter rollup stays on the device that was sampled', () => {
  const db = openDb();
  const now = Date.now();
  const old = now - 3 * 3600 * 1000;
  db.prepare(`
    INSERT INTO counter_raw (ip, if_index, t, in_discards, out_discards, in_errors, out_errors, in_unknown, crc)
    VALUES (?, ?, ?, 1, 0, 0, 0, 0, 0)
  `).run('10.0.0.2', '1', old);
  recordCounters(db, '10.0.0.1', [{ index: '4', inDiscards: 8, outDiscards: 1, inErrors: 2, outErrors: 3, inUnknown: 4, crc: 5 }], now);
  const kept = db.prepare('SELECT ip, if_index FROM counter_raw ORDER BY ip').all();
  assert.deepEqual(kept, [
    { ip: '10.0.0.1', if_index: '4' },
    { ip: '10.0.0.2', if_index: '1' },
  ]);
  const rolled = db.prepare('SELECT in_discards, crc FROM counter_1m WHERE ip = ?').get('10.0.0.1');
  assert.equal(rolled.in_discards, 8);
  assert.equal(rolled.crc, 5);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM counter_1m WHERE ip = ?').get('10.0.0.2').c, 0);
  db.close();
});

test('one counter sample deletes at most a capped batch of old rows', () => {
  const db = openDb();
  const now = Date.now();
  const insert = db.prepare(`
    INSERT INTO counter_raw (ip, if_index, t, in_discards, out_discards, in_errors, out_errors, in_unknown, crc)
    VALUES ('10.0.0.1', '1', ?, 0, 0, 0, 0, 0, 0)
  `);
  const base = now - 5 * 3600 * 1000;
  for (let i = 0; i < 300; i += 1) insert.run(base + i);
  recordCounters(db, '10.0.0.1', [{ index: '1', inDiscards: 1 }], now);
  const oldLeft = db.prepare('SELECT COUNT(*) AS c FROM counter_raw WHERE ip = ? AND t < ?').get('10.0.0.1', now - 2 * 3600 * 1000).c;
  assert.equal(oldLeft, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM counter_raw WHERE ip = ? AND t = ?').get('10.0.0.1', now).c, 1);
  db.close();
});
