import assert from 'node:assert/strict';
import test from 'node:test';
import { addedRanks, calculate, compareSlots, contributingCharacters, gemScore, planPurchase, planRosterAllocation, planRosterTransfer, planTargetPurchase, prepareInventory, remainingGems } from '../site/calculator.mjs';
import { parseProfile } from '../server/profile.mjs';

test('등급 고정은 상위 보석을 남기고 선택 등급을 만들 수 있는 만큼만 채운다', () => {
  const gems = [
    { type: '광휘', level: 10, quantity: 2 },
    { type: '광휘', level: 8, quantity: 5 },
    { type: '광휘', level: 7, quantity: 20 },
  ];
  const fixed = rank => calculate(gems, true, false, 1, 11, rank).slots;
  assert.deepEqual(fixed(8), Array(11).fill(8));
  assert.deepEqual(remainingGems(gems, fixed(8)), [{ rank: 10, count: 2 }, { rank: 7, count: 2 }]);
  assert.deepEqual(fixed(9), [9, 9, 9, ...Array(8).fill(0)]);
  assert.deepEqual(remainingGems(gems, fixed(9)), [{ rank: 10, count: 2 }, { rank: 7, count: 8 }]);
  assert.deepEqual(planPurchase(gems, false, 1, 11, 8).plans, []);
  assert.deepEqual(planPurchase(gems, false, 1, 11, 1).plans.map(p => p.quantity), [1]);
});

test('고정 등급의 이동 보석, 빈 슬롯 구매 및 성휘 합성은 정확한 등급을 목표로 한다', () => {
  const base = [{ type: '광휘', level: 8, quantity: 2 }, { type: '광휘', level: 10, quantity: 10 }];
  const donor = [{ type: '광휘', level: 9, quantity: 2 }, { type: '광휘', level: 7, quantity: 4 }];
  const slots = calculate([...base, ...donor], true, false, 1, 11, 8).slots;
  assert.deepEqual(slots, [8, 8, 8, ...Array(8).fill(0)]);
  assert.deepEqual(planRosterAllocation(base, [donor], slots, true)[0], {
    move: [{ type: '광휘', level: 7, quantity: 3 }],
    keep: [{ type: '광휘', level: 9, quantity: 2 }, { type: '광휘', level: 7, quantity: 1 }],
  });
  assert.equal(planTargetPurchase(base, 8, true).find(p => p.level === 8).quantity, 9);
  assert.equal(planPurchase(base, false, 1, 11, 8).plans.find(p => p.level === 8).gain, 80);
  const star = [{ type: '광휘', level: 10, quantity: 7 }, { type: '성휘', level: 2 }];
  const fixed = calculate(star, true, false, 1, 11, 11).slots;
  assert.deepEqual(fixed, [11, 11, ...Array(9).fill(0)]);
  assert.deepEqual(remainingGems(star, fixed), [{ rank: 12, count: 1 }, { rank: 10, count: 1 }]);
});

test('성휘 11레벨로 11자리를 확보한 뒤 남는 광휘 10레벨로 성휘 12레벨 합성', () => {
  const gems = quantity => [{ type: '겁화', level: 10, quantity }];
  assert.equal(calculate(gems(32)).floor, 10);
  assert.deepEqual(calculate(gems(33)).slots, Array(11).fill(11));
  assert.deepEqual(calculate(gems(35)).slots, Array(11).fill(11));
  assert.deepEqual(calculate(gems(36)).slots, [12, ...Array(10).fill(11)]);
  assert.equal(calculate(gems(65)).floor, 11);
  assert.deepEqual(calculate(gems(66)).slots, Array(11).fill(12));
});

test('11자리를 먼저 확보한 뒤 높은 슬롯부터 최대화', () => {
  assert.deepEqual(calculate([{ type: '작열', level: 10, quantity: 17 }], true, true).slots, [12, ...Array(10).fill(10)]);
});

test('고점 두 자리 이후 나머지 아홉 자리는 낮은 등급부터 균등하게 올림', () => {
  const gems = [{ type: '겁화', level: 10, quantity: 27 }];
  const result = calculate(gems, true, true, 1, 2);
  assert.deepEqual(result.slots, [12, 12, 11, 11, 11, ...Array(6).fill(10)]);
  assert.deepEqual(remainingGems(gems, result.slots), []);
  assert.deepEqual(calculate(gems, true, true, 1, 11), calculate(gems, true, true));
  assert.deepEqual(calculate(gems, true, false, 10, 2), calculate(gems));
  const purchase = planPurchase(gems, true, 1, 2);
  assert.deepEqual(purchase.slots, result.slots);
  for (const plan of purchase.plans) {
    assert.deepEqual(plan.slots, [12, 12, ...Array(4).fill(11), ...Array(5).fill(10)]);
    assert.equal(plan.gain, 10);
  }
});

test('고점 수량을 늘려도 장착 가능한 자리를 합성에 쓰지 않음', () => {
  const gems = quantity => [{ type: '광휘', level: 10, quantity }];
  assert.deepEqual(calculate(gems(11), true, true, 1, 2).slots, Array(11).fill(10));
  assert.deepEqual(calculate(gems(20), true, true, 1, 2).slots, [12, 11, 11, ...Array(8).fill(10)]);
  assert.deepEqual(calculate(gems(9), true, true, 1, 2).slots, [...Array(9).fill(10), 0, 0]);
  assert.deepEqual(calculate(gems(8), true, true, 11, 3).slots, [11, 11, ...Array(9).fill(0)]);
  for (const count of [0, 1.5, 12]) assert.throws(() => calculate(gems(11), true, true, 1, count), RangeError);
});

test('고점 우선의 최저 등급은 합성으로 충족 가능한 슬롯만 채움', () => {
  const gems = [{ type: '광휘', level: 8, quantity: 13 }, { type: '광휘', level: 9 }];
  assert.deepEqual(calculate(gems, true, true, 8), calculate(gems, true, true));
  const minimumNine = calculate(gems, true, true, 9);
  assert.deepEqual(minimumNine.slots, [...Array(5).fill(9), ...Array(6).fill(0)]);
  assert.deepEqual(remainingGems(gems, minimumNine.slots), [{ rank: 8, count: 1 }]);
  assert.deepEqual(calculate(gems, true, true, 11).slots, Array(11).fill(0));
  assert.deepEqual(calculate(gems, true, false, 9), calculate(gems));
  const ample = [{ type: '광휘', level: 8, quantity: 40 }];
  assert.deepEqual(calculate(ample, true, true, 9).slots, [10, ...Array(10).fill(9)]);
  const tierTwo = [{ type: '작열', level: 10, quantity: 13 }];
  assert.deepEqual(calculate(tierTwo, true, true, 12).slots, [12, 12, ...Array(9).fill(0)]);
});

test('11자리를 채울 수 없으면 합성으로 채운 슬롯 수를 줄이지 않음', () => {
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
  assert.deepEqual(calculate(gems), { floor: 10, slots: [11, 11, 11, 10, 10, 10, 10, 10, 10, 10, 10], excluded: 0 });
  assert.deepEqual(calculate(gems, true, true), { floor: 8, slots: [12, 12, 11, 10, 10, 8, 8, 8, 8, 8, 8], excluded: 0 });
});

test('보석 점수는 10레벨 11개 기준 1,100점이며 성휘에 더 높은 배점을 적용', () => {
  const empty = planPurchase([]);
  assert.equal(empty.score, 0);
  assert.ok(empty.plans.every(plan => plan.quantity === 1 && plan.gain > 0));
  for (let level = 1; level <= 10; level++) {
    assert.equal(planPurchase([{ type: '광휘', level }]).score, level * 10);
  }
  assert.equal(planPurchase([{ type: '겁화', level: 10, quantity: 6 }, { type: '작열', level: 10, quantity: 5 }]).score, 1100);
  assert.equal(planPurchase([{ type: '성휘', level: 1 }]).score, 110);
  assert.equal(planPurchase([{ type: '성휘', level: 2, quantity: 10 }]).score, 1150);
  const full = planPurchase([{ type: '겁화', level: 10, quantity: 66 }]);
  assert.equal(full.score, 1265);
  assert.deepEqual(full.plans, []);
});

test('9레벨 한 슬롯을 올리는 구매량과 점수를 각각 계산', () => {
  const gems = [{ type: '겁화', level: 10, quantity: 10 }, { type: '작열', level: 9 }];
  const { score, plans } = planPurchase(gems);
  assert.equal(score, 1090);
  assert.deepEqual(plans.map(({ level, quantity, score, gain }) => ({ level, quantity, score, gain })), [
    { level: 9, quantity: 2, score: 1100, gain: 10 },
    { level: 10, quantity: 1, score: 1100, gain: 10 },
  ]);
  assert.ok(plans.every(plan => plan.slots.every(rank => rank === 10)));
  assert.equal(calculate([...gems, { type: '광휘', level: 9 }]).floor, 9);
});

test('같은 최저 레벨이 여러 개면 한 슬롯만 다음 단계로 올리는 수량을 추천', () => {
  const { plans } = planPurchase([{ type: '광휘', level: 10, quantity: 11 }]);
  const direct = plans.find(plan => plan.level === 10);
  assert.equal(direct.quantity, 2);
  assert.deepEqual(direct.slots, [11, ...Array(10).fill(10)]);
});

test('목표 구매량은 11슬롯을 채우는 각 레벨의 최소 수량', () => {
  const gems = [{ type: '겁화', level: 10, quantity: 10 }, { type: '작열', level: 9 }];
  assert.deepEqual(planTargetPurchase(gems, 9), []);
  assert.deepEqual(planTargetPurchase(gems, 10).slice(0, 2), [{ level: 10, quantity: 1 }, { level: 9, quantity: 2 }]);
  assert.deepEqual(planTargetPurchase(gems, 11).slice(0, 2), [{ level: 10, quantity: 23 }, { level: 9, quantity: 68 }]);
  assert.deepEqual(planTargetPurchase(gems, 12).slice(0, 2), [{ level: 10, quantity: 56 }, { level: 9, quantity: 167 }]);
  const plan = planTargetPurchase([], 12).at(-1);
  assert.deepEqual(plan, { level: 1, quantity: 1299078 });
  const buy = quantity => [{ type: '광휘', level: 1, quantity: 999999 }, { type: '광휘', level: 1, quantity: quantity - 999999 }];
  assert.equal(calculate(buy(plan.quantity)).floor, 12);
  assert.ok(calculate(buy(plan.quantity - 1)).floor < 12);
});

test('원정대 합산은 그대로 남은 등급을 빼고 빈 슬롯과 등급 변화만 비교', () => {
  assert.deepEqual(compareSlots([10, 9, 0], [11, 10, 9]), [{ index: 0, from: 0, to: 11 }]);
  assert.deepEqual(compareSlots([11, 10, 9, 0], [12, 11, 9, 8]), [
    { index: 0, from: 10, to: 12 },
    { index: 3, from: 0, to: 8 },
  ]);
  assert.deepEqual(compareSlots([11, 10, 0], [12, 9, 8]), [
    { index: 0, from: 11, to: 12 },
    { index: 1, from: 10, to: 9 },
    { index: 2, from: 0, to: 8 },
  ]);
  assert.deepEqual(compareSlots([10, 9, 0], [10, 9, 0]), []);
});

test('합산 점수와 구매 계획은 현재 슬롯 조건을 따르고 필요한 보석만 옮겨서 재현한다', () => {
  const base = [{ type: '겁화', level: 10, quantity: 10 }, { type: '광휘', level: 9 }];
  const other = [[{ type: '작열', level: 9, quantity: 2 }, { type: '광휘', level: 1, quantity: 20 }]];
  const merged = [...base, ...other.flat()];
  const { slots, score, plans } = planPurchase(merged, true, 10);
  assert.equal(gemScore(calculate(base, true, true, 10).slots), 1000);
  assert.equal(score, 1100);
  assert.deepEqual(slots, Array(11).fill(10));
  assert.deepEqual(plans.map(plan => plan.gain), [10, 10]);
  const transfer = planRosterTransfer(base, other, slots);
  assert.deepEqual(transfer, [[other[0][0]]]);
  assert.deepEqual(calculate([...base, ...transfer.flat()], true, true, 10).slots, slots);
  assert.deepEqual(planRosterTransfer(base, other, calculate(base).slots), [[]]);
  assert.equal(planPurchase([], true, 9).nextRank, 9);
});

test('추가 원정대에서 필요한 보석만 옮기고 남은 원본 보석은 합성하지 않는다', () => {
  const base = [{ type: '겁화', level: 10, quantity: 10 }, { type: '겁화', level: 9 }, { type: '작열', level: 8 }];
  const other = [[{ type: '작열', level: 9 }, { type: '겁화', level: 8, quantity: 5 }],
    [{ type: '광휘', level: 7, quantity: 2, adjustment: 'bound8' }, { type: '멸화', level: 2, quantity: 2 }]];
  const original = structuredClone(other);
  for (const [peak, minimum, priority] of [[false, 1, 11], [true, 10, 2], [true, 10, 11]]) {
    const slots = calculate([...base, ...other.flat()], true, peak, minimum, priority).slots;
    assert.deepEqual(slots, Array(11).fill(10));
    const allocation = planRosterAllocation(base, other, slots);
    assert.deepEqual(allocation, [
      { move: [{ type: '작열', level: 9, quantity: 1 }, { type: '겁화', level: 8, quantity: 2 }],
        keep: [{ type: '겁화', level: 8, quantity: 3 }] },
      { move: [], keep: other[1] },
    ]);
    const moved = allocation.flatMap(({ move }) => move);
    assert.deepEqual(calculate([...base, ...moved], true, peak, minimum, priority).slots, slots);
    assert.deepEqual(remainingGems([...base, ...moved], slots), []);
    assert.deepEqual(other, original);
  }
});

test('여러 원정대의 이관 전 합성 재료를 각각 원래 종류와 수량으로 안내한다', () => {
  const base = [{ type: '광휘', level: 10, quantity: 10 }, { type: '멸화', level: 2 }];
  const sourceA = { type: '홍염', level: 1, quantity: 3 };
  const sourceB = { type: '멸화', level: 2, quantity: 1 };
  const other = [[sourceA], [sourceB]];
  const { slots } = calculate([...base, ...other.flat()]);
  assert.equal(slots.at(-1), 1);
  const transfers = planRosterTransfer(base, other, slots);
  assert.deepEqual(transfers, [[sourceA], [sourceB]]);
  assert.deepEqual(calculate([...base, ...transfers.flat()]).slots, slots);
});

test('멸화·홍염 이관과 저레벨 사전 합성', () => {
  assert.equal(calculate([{ type: '멸화', level: 10, quantity: 11 }]).floor, 8);
  const prior = calculate([{ type: '홍염', level: 1, quantity: 30 }, { type: '멸화', level: 2, quantity: 31 }]);
  assert.deepEqual(prior, { floor: 1, slots: [2, ...Array(10).fill(1)], excluded: 2 });
});

test('캐릭터 집계는 직접 이관 보석이나 실제 소비한 저레벨 합성 재료가 있는 경우만 표시', () => {
  const characters = [
    { name: '빈 캐릭터', gems: [], excluded: 2 },
    { name: '직접 이관', gems: [{ type: '작열', level: 8 }] },
    { name: '합성 재료', gems: [{ type: '홍염', level: 1, quantity: 3 }] },
    { name: '남는 재료', gems: [{ type: '멸화', level: 1, quantity: 2 }] },
  ];
  const base = characters.flatMap(character => character.gems);
  const before = prepareInventory(base);
  const after = prepareInventory([...base, { type: '홍염', level: 2, quantity: 2 }]);
  assert.deepEqual(contributingCharacters(characters, before.legacyUsed), [characters[1]]);
  assert.deepEqual(contributingCharacters(characters, after.legacyUsed), characters.slice(1, 3));
  assert.deepEqual(addedRanks(before.counts, after.counts), [{ rank: 1, count: 1 }]);
});

test('공개 프로필 파서는 다른 서버와 거래 불가·불명 보석을 분리', () => {
  const group = (server, name) => `<strong class="profile-character-list__server">@${server}</strong><ul><button onclick="location.href='/Profile/Character/${name}'"></button></ul>`;
  const gem = (id, type, trade, { level = 10, suffix = '', detail = '' } = {}) => [
    `<span id="gem${id}" class="jewel_btn" data-grade="5" data-item="SomeGem_${id}"></span>`,
    `    "SomeGem_${id}": {\n      "Element_000": {"type":"NameTagBox","value":"${level}레벨 ${type}의 보석${suffix}"},\n      "Element_001": {"type":"MultiTextBox","value":"|<font>${trade}</font>"},\n      "Element_002": {"type":"SingleTextBox","value":"${detail}"},\n      "Element_999": null\n    }`,
  ].join('\n');
  const html = `<span class="profile-character-info__name">테스트</span><span class="profile-character-info__server">@루페온</span>
  <div><span>장착 아이템 레벨</span><span><small>Lv.</small>1,784<small>.16</small></span></div>
  <div><span>전투력</span><span>4,978.38</span></div>
  <div id="expand-character-list">${group('루페온', '테스트')}${group('카단', '다른서버')}레이어 닫기</button>
  <div id="profile-jewel"><div class="jewel-effect__wrap">\n${[
    gem('00', '작열', '거래가능'),
    gem('01', '겁화', '거래 불가'),
    gem('02', '광휘', '확인불가'),
    gem('03', '광휘', '거래 불가', { level: 8, detail: '캐릭터 귀속됨, 보석 전문가에게 복원할 수 있으며' }),
    gem('04', '광휘', '거래 불가', { level: 8, suffix: ' (귀속)', detail: '캐릭터 귀속됨, 해당 보석은 복원이 불가능합니다.' }),
    gem('05', '광휘', '거래 불가', { level: 7, suffix: ' (귀속)', detail: '캐릭터 귀속됨' }),
    gem('06', '광휘', '거래 가능', { level: 8 }),
  ].join('\n')}`;
  const profile = parseProfile(html);
  assert.deepEqual(profile.roster, ['테스트']);
  assert.equal(profile.itemLevel, '1,784.16');
  assert.deepEqual(profile.gems, [
    { type: '작열', level: 10 },
    { type: '광휘', level: 8, adjustment: 'restorable' },
    { type: '광휘', level: 7, adjustment: 'bound8' },
    { type: '광휘', level: 8 },
  ]);
  assert.equal(profile.excluded, 2);
  assert.equal(profile.unknown, 1);
  assert.equal(profile.unsupported, false);
  assert.equal(parseProfile('캐릭터 정보가 없습니다.'), null);
});
