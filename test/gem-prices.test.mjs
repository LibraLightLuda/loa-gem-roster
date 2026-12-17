import assert from 'node:assert/strict';
import test from 'node:test';
import { gemPrices, parseGemPrices } from '../server/gem-prices.mjs';
import { localDatabase } from '../server/local-database.mjs';
import { calculate, remainingGems, valueLoadout } from '../site/calculator.mjs';

function marketHtml(step) {
  return Array.from({ length: 10 }, (_, index) => ['겁화', '작열'].map((type, offset) => {
    const level = index + 1;
    return `<button title="${level}레벨 ${type}의 보석 일별 시세 차트 펼치기"><span title="현재 즉시구매 최저가">${(level * step + offset).toLocaleString('en-US')}<!-- --> <span>G</span></span></button>`;
  }).join('')).join('');
}

test('4티어 겁화·작열 양쪽의 레벨별 최저가 중 작은 금액을 사용', () => {
  const html = marketHtml(1000);
  assert.equal(parseGemPrices(html)[10], 10000);
  assert.throws(() => parseGemPrices(html.replace('10레벨 작열', '10레벨 홍염')));
});

test('공개 보석 시세 데이터에서 현재 구매가만 사용하고 시세 누락 시 저장본을 보호한다', () => {
  const quotes = Array.from({ length: 10 }, (_, index) => [
    { key: 'gem:hellfire-' + (index + 1), buyPrice: 2000 + index, previousPrice: 1 },
    { key: 'gem:blaze-' + (index + 1), buyPrice: 2008 - index, previousPrice: 2 },
  ]).flat();
  const html = () => JSON.stringify(JSON.stringify({ gemPrices: { quotes } }));
  assert.equal(parseGemPrices(html())[1], 2000);
  assert.equal(parseGemPrices(html())[10], 1999);
  quotes[1].buyPrice = null;
  assert.throws(() => parseGemPrices(html()), /Incomplete/);
});

test('공유 캐시는 60초 동안 동시 요청을 합치고 실패 시 마지막 저장본을 반환', async () => {
  const db = localDatabase();
  let calls = 0;
  const fetchPage = async () => new Response(marketHtml(++calls * 1000));
  const snapshots = await Promise.all([
    gemPrices(db, { now: 1000, fetchPage }),
    gemPrices(db, { now: 1000, fetchPage }),
  ]);
  assert.equal(calls, 1);
  assert.equal(snapshots[0].prices[10], 10000);
  assert.equal((await gemPrices(db, { now: 60999, fetchPage })).checkedAt, 1000);
  assert.equal((await gemPrices(db, { now: 61000, fetchPage })).prices[10], 20000);
  const stale = await gemPrices(db, { now: 121000, fetchPage: async () => new Response('', { status: 503 }) });
  assert.equal(stale.stale, true);
  assert.equal(stale.checkedAt, 61000);
  assert.equal(stale.prices[10], 20000);
});

test('장착에 필요한 재료만 빼고 잔여를 보여주며 가치는 높은 세 개만 더함', () => {
  const gems = [
    { type: '겁화', level: 10, quantity: 12 },
    { type: '광휘', level: 9, quantity: 2 },
    { type: '홍염', level: 10, quantity: 4 },
    { type: '광휘', level: 3, quantity: 7 },
  ];
  const { slots } = calculate(gems);
  const remaining = remainingGems(gems, slots);
  assert.deepEqual(slots, [11, ...Array(10).fill(10)]);
  assert.deepEqual(remaining, [{ rank: 8, count: 1 }, { rank: 3, count: 7 }]);
  assert.deepEqual(valueLoadout(slots, remaining, parseGemPrices(marketHtml(1000))), {
    equipped: 130000, spare: 14000, spareSlots: [8, 3, 3],
  });
});
