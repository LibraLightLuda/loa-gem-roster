import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../site/calculator.mjs';
import { parseProfile } from '../server/profile.mjs';

test('광휘 10 세 개로 성휘 1, 여섯 개로 성휘 2', () => {
  const gems = quantity => [{ type: '겁화', level: 10, quantity }];
  assert.equal(calculate(gems(32)).floor, 10);
  assert.deepEqual(calculate(gems(33)).slots, [12, 12, 12, 12, 11, 10, 10, 10, 10, 10, 10]);
  assert.equal(calculate(gems(65)).floor, 11);
  assert.deepEqual(calculate(gems(66)).slots, Array(11).fill(12));
});

test('11자리를 먼저 확보한 뒤 높은 슬롯부터 최대화', () => {
  assert.deepEqual(calculate([{ type: '작열', level: 10, quantity: 17 }]).slots, [12, ...Array(10).fill(10)]);
  assert.deepEqual(calculate([{ type: '성휘', level: 2, quantity: 10 }]).slots, [...Array(10).fill(12), 0]);
  assert.deepEqual(calculate([{ type: '광휘', level: 1, quantity: 11 }]).slots, Array(11).fill(1));
  assert.deepEqual(calculate([{ type: '광휘', level: 1, quantity: 10 }]).slots, [...Array(10).fill(1), 0]);
});

test('광휘 8·9·10레벨 혼합에서 최고 슬롯과 나머지 자리 모두 확보', () => {
  const gems = [
    { type: '겁화', level: 10, quantity: 13 },
    { type: '작열', level: 9, quantity: 11 },
    { type: '광휘', level: 8, quantity: 10 },
  ];
  assert.deepEqual(calculate(gems), { floor: 8, slots: [12, 12, 11, 10, 10, 8, 8, 8, 8, 8, 8], excluded: 0 });
});

test('멸화·홍염 이관과 저레벨 사전 합성', () => {
  assert.equal(calculate([{ type: '멸화', level: 10, quantity: 11 }]).floor, 8);
  const prior = calculate([{ type: '홍염', level: 1, quantity: 30 }, { type: '멸화', level: 2, quantity: 31 }]);
  assert.deepEqual(prior, { floor: 1, slots: [2, ...Array(10).fill(1)], excluded: 2 });
});

test('공개 프로필 파서는 다른 서버와 거래 불가·불명 보석을 분리', () => {
  const group = (server, name) => `<strong class="profile-character-list__server">@${server}</strong><ul><button onclick="location.href='/Profile/Character/${name}'"></button></ul>`;
  const gem = (id, type, trade) => [
    `<span id="gem${id}" class="jewel_btn" data-grade="5" data-item="SomeGem_${id}"></span>`,
    `    "SomeGem_${id}": {\n      "Element_000": {"type":"NameTagBox","value":"10레벨 ${type}의 보석"},\n      "Element_001": {"type":"MultiTextBox","value":"|<font>${trade}</font>"},\n      "Element_999": null\n    }`,
  ].join('\n');
  const html = `<span class="profile-character-info__name">테스트</span><span class="profile-character-info__server">@루페온</span>
  <div id="expand-character-list">${group('루페온', '테스트')}${group('카단', '다른서버')}레이어 닫기</button>
  <div id="profile-jewel"><div class="jewel-effect__wrap">\n${gem('00', '작열', '거래가능')}\n${gem('01', '겁화', '거래 불가')}\n${gem('02', '광휘', '확인불가')}`;
  const profile = parseProfile(html);
  assert.deepEqual(profile.roster, ['테스트']);
  assert.deepEqual(profile.gems, [{ type: '작열', level: 10 }]);
  assert.equal(profile.excluded, 1);
  assert.equal(profile.unknown, 1);
  assert.equal(profile.unsupported, false);
  assert.equal(parseProfile('캐릭터 정보가 없습니다.'), null);
});
