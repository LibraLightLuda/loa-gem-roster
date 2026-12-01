import assert from 'node:assert/strict';
import test from 'node:test';
import { localDatabase } from '../server/local-database.mjs';
import { visits } from '../server/visits.mjs';

const origin = 'https://libralightluda.github.io';
const url = 'https://worker.example/api/visits';
const beforeMidnight = Date.parse('2026-12-01T14:59:59Z');
const afterMidnight = beforeMidnight + 1000;
const firstId = '12345678-aaaa-4bbb-8ccc-123456789012';
const secondId = '12345678-aaaa-4bbb-8ccc-123456789013';

test('same browser counts once a day, and total survives Korean midnight', async () => {
  const db = localDatabase();
  const record = (day, token, time) => visits(new Request(url, {
    method: 'POST', headers: { Origin: origin }, body: `${day}:${token}`,
  }), db, origin, {}, time);
  const duplicates = await Promise.all(Array.from({ length: 4 }, () => record('2026-12-01', firstId, beforeMidnight)));
  for (const response of duplicates) assert.deepEqual(await response.json(), { day: '2026-12-01', today: 1, total: 1 });
  assert.deepEqual(await (await record('2026-12-01', secondId, beforeMidnight)).json(),
    { day: '2026-12-01', today: 2, total: 2 });
  assert.equal((await record('2026-12-01', firstId, afterMidnight)).status, 409);
  const midnight = await visits(new Request(url), db, origin, {}, afterMidnight);
  assert.deepEqual(await midnight.json(), { day: '2026-12-02', today: 0, total: 2 });
  assert.deepEqual(await (await record('2026-12-02', firstId, afterMidnight)).json(),
    { day: '2026-12-02', today: 1, total: 3 });
  await record('2026-12-03', secondId, afterMidnight + 86400000);
  assert.equal(db.prepare('SELECT COUNT(*) AS amount FROM visit_keys WHERE day = ?').bind('2026-12-01').first().amount, 0);
});

test('counter rejects invalid submissions without affecting the aggregate', async () => {
  const db = localDatabase();
  const reject = (body, source) => visits(new Request(url, {
    method: 'POST', headers: { Origin: source }, body,
  }), db, origin, {}, beforeMidnight);
  assert.equal((await reject(`2026-12-01:${firstId}`, 'https://elsewhere.example')).status, 403);
  assert.equal((await reject('invalid', origin)).status, 400);
  assert.equal((await reject('a'.repeat(48), origin)).status, 400);
  const response = await visits(new Request(url), db, origin, {}, beforeMidnight);
  assert.deepEqual(await response.json(), { day: '2026-12-01', today: 0, total: 0 });
});

test('unique today and total deduplicate concurrent requests, retries and repeat visits across days', async () => {
  const db = localDatabase();
  const unique = url + '?v=2';
  const record = async (token, time) => {
    const response = await visits(new Request(unique, {
      method: 'POST', headers: { Origin: origin }, body: token,
    }), db, origin, {}, time);
    assert.equal(response.status, 200);
    return response.json();
  };
  const first = { day: '2026-12-01', today: 1, total: 1 };
  const duplicates = await Promise.all(Array.from({ length: 6 }, () => record(firstId, beforeMidnight)));
  for (const count of duplicates) assert.deepEqual(count, first);
  assert.deepEqual(await record(secondId, beforeMidnight), { day: '2026-12-01', today: 2, total: 2 });
  const afterBoundary = await visits(new Request(unique), db, origin, {}, afterMidnight);
  assert.deepEqual(await afterBoundary.json(), { day: '2026-12-02', today: 0, total: 2 });
  const nextDay = { day: '2026-12-02', today: 1, total: 2 };
  assert.deepEqual(await record(firstId, afterMidnight), nextDay);
  await record(firstId, beforeMidnight);
  assert.deepEqual(await record(firstId, afterMidnight), nextDay);
  const saved = db.prepare('SELECT token_hash FROM visit_browsers').first().token_hash;
  assert.match(saved, /^[0-9a-f]{64}$/);
});
