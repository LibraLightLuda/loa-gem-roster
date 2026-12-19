import { rankGold, transferRank } from './calculator.mjs?v=1.18.0';

// Estimate at the gold-mail rate. Item-specific trust is not in the price feed.
const TRUST_PER_GOLD = 1;
export const mailTrust = gold => Math.round(gold * TRUST_PER_GOLD);

// Only the sender's outgoing gems count. Low-level legacy gems may be split
// between senders, so value their share of a rank-one gem before rounding.
export function shipmentGold(gems, prices) {
  let gold = 0;
  let legacy = 0;
  for (const gem of gems) {
    const rank = transferRank(gem);
    if (rank === null) continue;
    const count = gem.quantity ?? 1;
    if (rank === 0) legacy += count * (gem.level === 2 ? 3 : 1);
    else gold += count * rankGold(rank, prices);
  }
  return gold + Math.round(legacy * prices[1] / 9);
}

export function trustLine(gold, label = '우편 신뢰도') {
  const line = document.createElement('span');
  line.className = 'mail-trust';
  const amount = mailTrust(gold);
  const value = document.createElement('b');
  value.textContent = amount ? `−${amount.toLocaleString('ko-KR')}` : '0';
  line.append(label + ' ', value);
  line.setAttribute('aria-label', `우편 발송 시 예상 신뢰도 소모 ${amount.toLocaleString('ko-KR')}`);
  line.title = '골드 우편 1 G당 신뢰도 1 기준 예상 소모량';
  return line;
}
