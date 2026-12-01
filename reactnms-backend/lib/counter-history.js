const RETAIN_1M_MS = 31 * 24 * 3600 * 1000;

export function ensureCounterTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS counter_raw (
      ip TEXT NOT NULL,
      if_index TEXT NOT NULL,
      t INTEGER NOT NULL,
      in_discards INTEGER NOT NULL,
      out_discards INTEGER NOT NULL,
      in_errors INTEGER NOT NULL,
      out_errors INTEGER NOT NULL,
      in_unknown INTEGER NOT NULL,
      crc INTEGER NOT NULL,
      PRIMARY KEY (ip, if_index, t)
    );
    CREATE TABLE IF NOT EXISTS counter_1m (
      ip TEXT NOT NULL,
      if_index TEXT NOT NULL,
      bucket INTEGER NOT NULL,
      in_discards INTEGER NOT NULL,
      out_discards INTEGER NOT NULL,
      in_errors INTEGER NOT NULL,
      out_errors INTEGER NOT NULL,
      in_unknown INTEGER NOT NULL,
      crc INTEGER NOT NULL,
      PRIMARY KEY (ip, if_index, bucket)
    );
  `);
}

const PRUNE_RAW = 100;
const PRUNE_1M = 40;
const counterSql = new WeakMap();

function counterStatements(db) {
  let cached = counterSql.get(db);
  if (cached) return cached;
  cached = {
    insert: db.prepare(`
      INSERT OR REPLACE INTO counter_raw
        (ip, if_index, t, in_discards, out_discards, in_errors, out_errors, in_unknown, crc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    recent: db.prepare(`
      SELECT (t / 60000) * 60000 AS bucket,
        AVG(in_discards) AS in_discards, AVG(out_discards) AS out_discards,
        AVG(in_errors) AS in_errors, AVG(out_errors) AS out_errors,
        AVG(in_unknown) AS in_unknown, AVG(crc) AS crc
      FROM counter_raw
      WHERE ip = ? AND if_index = ? AND t >= ?
      GROUP BY bucket
    `),
    upsert: db.prepare(`
      INSERT OR REPLACE INTO counter_1m
        (ip, if_index, bucket, in_discards, out_discards, in_errors, out_errors, in_unknown, crc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    pruneRaw: db.prepare(`
      DELETE FROM counter_raw WHERE rowid IN (
        SELECT rowid FROM counter_raw WHERE ip = ? AND if_index = ? AND t < ? LIMIT ?
      )
    `),
    prune1m: db.prepare(`
      DELETE FROM counter_1m WHERE rowid IN (
        SELECT rowid FROM counter_1m WHERE ip = ? AND if_index = ? AND bucket < ? LIMIT ?
      )
    `),
  };
  counterSql.set(db, cached);
  return cached;
}

// Roll up and prune one device's series. A time filter without ip scans the whole history table
// and blocks the process, so every statement leads with the primary key and the delete is capped.
export function recordCounters(db, ip, rows, now = Date.now()) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return;
  const sql = counterStatements(db);
  const cutoff = now - 60_000;
  const rawCutoff = now - 2 * 3600 * 1000;
  const minuteCutoff = now - RETAIN_1M_MS;
  const tx = db.transaction((items) => {
    const seen = [];
    for (const row of items) {
      const index = String(row.index);
      seen.push(index);
      sql.insert.run(
        ip,
        index,
        now,
        Number(row.inDiscards || 0),
        Number(row.outDiscards || 0),
        Number(row.inErrors || 0),
        Number(row.outErrors || 0),
        Number(row.inUnknown || 0),
        Number(row.crc || 0),
      );
    }
    for (const index of seen) {
      for (const bucket of sql.recent.all(ip, index, cutoff)) {
        if (bucket.bucket == null) continue;
        sql.upsert.run(
          ip,
          index,
          bucket.bucket,
          Math.round(bucket.in_discards),
          Math.round(bucket.out_discards),
          Math.round(bucket.in_errors),
          Math.round(bucket.out_errors),
          Math.round(bucket.in_unknown),
          Math.round(bucket.crc),
        );
      }
      sql.pruneRaw.run(ip, index, rawCutoff, PRUNE_RAW);
      sql.prune1m.run(ip, index, minuteCutoff, PRUNE_1M);
    }
  });
  tx(list);
}

export function thinSeries(rows, max = 800) {
  if (!rows || rows.length <= max) return rows || [];
  const step = Math.ceil(rows.length / max);
  const out = [];
  for (let i = 0; i < rows.length; i += step) out.push(rows[i]);
  const last = rows[rows.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

export function counterHistory(db, ip, indexes, from, to) {
  const use1m = to - from > 2 * 3600 * 1000;
  const table = use1m ? 'counter_1m' : 'counter_raw';
  const timeCol = use1m ? 'bucket' : 't';
  const stmt = db.prepare(`
    SELECT ${timeCol} AS t, in_discards AS inDiscards, out_discards AS outDiscards,
      in_errors AS inErrors, out_errors AS outErrors, in_unknown AS inUnknown, crc
    FROM ${table}
    WHERE ip = ? AND if_index = ? AND ${timeCol} BETWEEN ? AND ?
    ORDER BY ${timeCol}
  `);
  const series = {};
  for (const index of indexes) series[index] = thinSeries(stmt.all(ip, String(index), from, to));
  return series;
}
