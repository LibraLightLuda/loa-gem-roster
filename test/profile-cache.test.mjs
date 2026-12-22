import assert from 'node:assert/strict';
import test from 'node:test';
import { cachedProfile, PROFILE_TTL } from '../server/profile-cache.mjs';
import { lookup } from '../server/profile.mjs';
import { localDatabase } from '../server/local-database.mjs';

test('동시에 같은 캐릭터를 조회하면 외부 요청 한 건을 공유하고 15분 뒤 갱신한다', async () => {
  const db = localDatabase();
  let calls = 0;
  const load = async name => {
    calls++;
    await new Promise(resolve => setTimeout(resolve, 20));
    return { name };
  };
  const now = Date.UTC(2026, 11, 21);
  const results = await Promise.all(Array.from({ length: 8 }, () => cachedProfile(db, '테스트', load, { now })));
  assert.equal(calls, 1);
  assert.ok(results.every(result => result.name === '테스트'));
  await cachedProfile(db, '테스트', load, { now: now + PROFILE_TTL - 1 });
  assert.equal(calls, 1);
  await cachedProfile(db, '테스트', load, { now: now + PROFILE_TTL });
  assert.equal(calls, 2);
});

test('같은 원정대의 다른 닉네임으로 재검색해도 원본 프로필을 공유한다', async () => {
  const db = localDatabase();
  const calls = [];
  const names = ['테스트일', '테스트이'];
  const fetchPage = async url => {
    const name = decodeURIComponent(url.split('/').at(-1));
    calls.push(name);
    const roster = names.map(character => `<li onclick="location.href='/Profile/Character/${character}'"></li>`).join('');
    return new Response(`<span class="profile-character-info__name">${name}</span><span class="profile-character-info__server">@루페온</span>
      <div id="expand-character-list"><strong class="profile-character-list__server">@루페온</strong><ul>${roster}</ul>레이어 닫기</button>
      <div id="profile-jewel"><div class="jewel-effect__wrap"></div></div>`);
  };
  const first = await lookup(names[0], { db, fetchPage });
  const second = await lookup(names[1], { db, fetchPage });
  assert.deepEqual(calls, names);
  assert.equal(first.characters.length, 2);
  assert.equal(second.characters.length, 2);
  assert.equal(second.name, names[1]);
});

test('없는 닉네임과 일시 장애도 반복 호출하지 않고 장애는 1분 후 재시도한다', async () => {
  const db = localDatabase();
  let calls = 0;
  const missing = async () => { calls++; return null; };
  assert.equal(await cachedProfile(db, '없음', missing), null);
  assert.equal(await cachedProfile(db, '없음', missing), null);
  const failed = async () => { calls++; throw Error('503'); };
  await assert.rejects(cachedProfile(db, '실패', failed));
  await assert.rejects(cachedProfile(db, '실패', failed));
  assert.equal(calls, 2);
});

test('이전 Worker가 중단되어 남은 pending 캐시를 다시 조회할 수 있다', async () => {
  const db = localDatabase();
  const now = Date.now();
  await db.prepare("INSERT INTO profile_cache (name, expires_at, status) VALUES (?, ?, 'pending')")
    .bind('테스트', now + PROFILE_TTL).run();
  assert.deepEqual(await cachedProfile(db, '테스트', async name => ({ name }), { now }), { name: '테스트' });
  const row = await db.prepare('SELECT status, expires_at FROM profile_cache WHERE name = ?').bind('테스트').first();
  assert.equal(row.status, 'ready');
  assert.equal(row.expires_at, now + PROFILE_TTL);
});
