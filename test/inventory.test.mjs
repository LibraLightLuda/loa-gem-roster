import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTens, inventoryStats } from '../site/inventory.mjs';

const prices = Array.from({ length: 11 }, (_, rank) => rank * 100);
const gems = [
  { type: '겁화', level: 10, quantity: 18 },
  { type: '작열', level: 9 },
  { type: '광휘', level: 7, adjustment: 'bound8' },
  { type: '멸화', level: 10 },
  { type: '홍염', level: 2, quantity: 4 },
  { type: '성휘', level: 2 },
];

test('inventory charts include every gem and use the same converted market value in both views', () => {
  const raw = inventoryStats(gems, 'all', prices);
  const converted = inventoryStats(gems, 'converted', prices);
  assert.equal(raw.total, 26);
  assert.equal(raw.levels.get(8), 1);
  assert.equal(raw.types.get('겁화'), 18);
  assert.equal(converted.total, 23);
  assert.deepEqual([...converted.levels], [[1, 1], [7, 1], [8, 1], [9, 1], [10, 18], [12, 1]]);
  assert.equal(converted.excluded, 1);
  assert.equal(raw.units, 24 * 19683 + 6561 + 729 + 2187 + 1);
  assert.equal(raw.gold, 24482);
  assert.equal(raw.units, converted.units);
  assert.equal(raw.gold, converted.gold);
});

test('type filters keep original levels, missing prices are distinct from zero', () => {
  assert.equal(inventoryStats(gems, '멸화', prices).levels.get(10), 1);
  assert.equal(inventoryStats(gems, '광휘', prices).gold, 37);
  assert.equal(inventoryStats(gems, '작열').gold, null);
  assert.equal(inventoryStats([], 'all', prices).gold, 0);
});

test('10광휘 환산은 합성 순서와 수량 표기 방식에 관계없이 같은 가치를 비교한다', () => {
  const units = (type, level, quantity) => inventoryStats([{ type, level, quantity }], 'all').units;
  const ten = units('광휘', 10, 1);
  assert.equal(units('겁화', 9, 3), ten);
  assert.equal(units('작열', 8, 9), ten);
  assert.equal(units('광휘', 1, 19683), ten);
  assert.equal(units('성휘', 1, 1), ten * 3);
  assert.equal(units('성휘', 2, 1), ten * 6);
  assert.equal(formatTens(units('광휘', 1, 1)), '0.00005');
  assert.equal(formatTens(ten), '1');
  assert.equal(formatTens(ten / 3), '0.33');
});
