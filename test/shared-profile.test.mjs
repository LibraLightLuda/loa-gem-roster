import assert from 'node:assert/strict';
import test from 'node:test';
import { lookup, parseProfile } from '../server/profile.mjs';
import { cachedProfile } from '../server/profile-cache.mjs';
import { localDatabase } from '../server/local-database.mjs';
import worker from '../server/worker.mjs';

function slot(SlotIndex, Level, type, trade = '거래가능') {
  return { SlotIndex, Level, IsEmpty: false, Tooltip: {
    Element_000: { type: 'NameTagBox', value: '<FONT>' + Level + '레벨 ' + type + '의 보석</FONT>' },
    Element_002: { type: 'MultiTextBox', value: '|' + trade },
    Element_003: { type: 'SingleTextBox', value: '스킬 [테스트] "]"' },
  } };
}

function page(slots) {
  return `<span class="profile-character-info__name" title="대표">대표</span>
    <span class="profile-character-info__server" title="@루페온">@루페온</span>
    <span>장착 아이템 레벨</span><span><small>Lv.</small>1,818<small>.12</small></span>
    <div id="expand-character-list"><strong class="profile-character-list__server">@루페온</strong>
    <ul><li onclick="location.href='/Profile/Character/대표'"></li><li onclick="location.href='/Profile/Character/부캐'"></li></ul>
    <strong class="profile-character-list__server">@카단</strong><ul><li onclick="location.href='/Profile/Character/타섭'"></li></ul>
    레이어 닫기</button>
    <script>const data = ${JSON.stringify({ GrowthGem: slots, Skill: [slot(0, 12, '성휘')] }, null, 2)};</script>
    <div data-gemtooltip="8레벨 광휘의 보석 (귀속)"></div>`;
}

test('공용 슬롯은 한 번만 집계하고 스킬 중복, 캐릭터 귀속, 타 서버는 제외한다', async () => {
  const slots = [slot(0, 11, '성휘'), slot(1, 11, '성휘'), slot(2, 12, '성휘'), slot(3, 9, '광휘'),
    slot(4, 10, '겁화'), slot(5, 8, '작열'), slot(6, 8, '광휘', '거래 불가'), slot(7, 10, '광휘', ''),
    slot(8, 9, '성휘'), slot(9, 11, '광휘'), { SlotIndex: 10, IsEmpty: true }];
  let calls = 0;
  const result = await lookup('대표', { fetchPage: async () => { calls++; return new Response(page(slots)); } });
  assert.equal(calls, 1);
  assert.equal(result.shared, true);
  assert.deepEqual(result.members, ['대표', '부캐']);
  assert.deepEqual(result.characters, [{ name: '대표', itemLevel: '1,818.12', excluded: 1, unknown: 3,
    gems: [{ type: '성휘', level: 11 }, { type: '성휘', level: 11 }, { type: '성휘', level: 12 },
      { type: '광휘', level: 9 }, { type: '광휘', level: 10 }, { type: '광휘', level: 8 }] }]);
});

test('공용 슬롯이 비어 있는 경우와 비정상 슬롯을 구분한다', () => {
  assert.deepEqual(parseProfile(page([])).gems, []);
  assert.equal(parseProfile(page([slot(1, 8, '광휘'), slot(1, 8, '광휘')])).unsupported, true);
  assert.equal(parseProfile(page([]).replace('GrowthGem', 'Invalid')).unsupported, true);
});

test('공식 정보 갱신 대기는 없는 캐릭터와 구별하고 1분 뒤 재조회한다', async () => {
  const db = localDatabase();
  const waiting = parseProfile('최신화된 캐릭터 정보가 존재하지 않습니다.');
  const get = now => cachedProfile(db, '대표', async () => now ? parseProfile(page([])) : waiting, { now });
  assert.deepEqual(await get(0), { awaitingUpdate: true });
  assert.deepEqual(await get(59999), waiting);
  assert.equal((await get(60000)).shared, true);
  const response = await worker.fetch(new Request('https://example.org/api/roster?name=대표'),
    { PROFILE_SERVICE: { fetch: async () => Response.json(waiting) } });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /최신 캐릭터 정보/);
});
