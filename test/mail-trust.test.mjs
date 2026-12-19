import assert from 'node:assert/strict';
import test from 'node:test';
import { mailTrust, shipmentGold } from '../site/mail-trust.mjs';

const prices = [0, 100, 300, 900, 2700, 8100, 24300, 72900, 218700, 656100, 1968300];

test('우편 신뢰도는 수령 수수료 차감 전 골드 기준', () => {
  assert.equal(mailTrust(0), 0);
  assert.equal(mailTrust(5000), 5000);
  assert.equal(mailTrust(64835000), 64835000);
});

test('이동할 보석의 이관 등급과 수량만 시세에 반영', () => {
  assert.equal(shipmentGold([], prices), 0);
  assert.equal(shipmentGold([
    { type: '광휘', level: 7, adjustment: 'bound8' },
    { type: '멸화', level: 10, quantity: 2 },
    { type: '성휘', level: 2 },
  ], prices), prices[7] + 2 * prices[8] + 6 * prices[10]);
  assert.equal(shipmentGold([{ type: '홍염', level: 2, quantity: 2 }], prices), 67);
});
