import { addedRanks, calculate, compareSlots, contributingCharacters, gemScore, MAX_RANK, planPurchase, planRosterAllocation, planTargetPurchase, prepareInventory, rankLabel, remainingGems, SLOT_COUNT, transferRank, valueLoadout } from './calculator.mjs?v=1.25.0';
import { drawInventory, drawComparison, setupMode } from './charts.mjs?v=1.25.0';
import { shipmentGold, trustLine } from './mail-trust.mjs?v=1.25.0';
import { formatTens, radiantUnits } from './inventory.mjs?v=1.25.0';
import { gemIcon } from './gem-icon.mjs?v=1.25.0';
import { setupMarket } from './market.mjs?v=1.25.0';

const byId = id => document.getElementById(id);
const nameInput = byId('name');
const message = byId('message');
const search = byId('search');
const searchButton = search.querySelector('button');
const recent = byId('recent');
const recentList = byId('recent-list');
const recentKey = 'loa-gem-roster:recent-searches';
const favoritesKey = 'loa-gem-roster:favorites';
const validNickname = /^[\p{L}\p{N}]{1,20}$/u;
const results = byId('results');
const peakMode = byId('peak-mode');
const peakCount = byId('peak-count');
const peakMinimum = byId('peak-minimum');
const fixedRankSelect = byId('fixed-rank');
const manual = byId('manual');
const rows = byId('rows');
const combine = byId('combine');
const combineForm = byId('combine-form');
const combineName = byId('combine-name');
const combineButton = combineForm.querySelector('button');
const types = ['광휘', '성휘', '겁화', '작열', '멸화', '홍염'];
const dataApiBase = location.origin === 'https://libralightluda.github.io' ? 'https://roster-gem-planner.pages.dev' : '';
const endpoint = `${dataApiBase}/api/roster`;
const demo = {
  name: '예시 원정대', server: '예시 데이터', rosterKnown: true, shared: true, unavailable: [],
  characters: [
    { name: '원정대 공용', gems: [{ type: '성휘', level: 12 }, { type: '성휘', level: 11, quantity: 2 },
      { type: '광휘', level: 10, quantity: 5 }, { type: '광휘', level: 9, quantity: 3 }], excluded: 0, unknown: 0 },
  ],
};
let current = null;
let additionalRosters = [];
let entered = [];
let activeLookup;
let activeCombine;
let recentNames = [];
let favoriteNames = [];
let scoredRoster;
let scoreLoadout;
let priceSnapshot;
let priceRequest;
let inventoryGems = [];
let comparedRosters;
let comparisonRequest;
const quantity = gems => gems.reduce((total, gem) => total + (gem.quantity ?? 1), 0);

try {
  const saved = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
  if (Array.isArray(saved)) {
    recentNames = [...new Set(saved.filter(name => typeof name === 'string' && validNickname.test(name)))].slice(0, 20);
  }
} catch { /* Recent searches still work in this tab. */ }

try {
  const saved = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]');
  if (Array.isArray(saved)) {
    for (const name of saved) {
      if (typeof name === 'string' && validNickname.test(name) && !isFavorite(name)) favoriteNames.push(name);
    }
  }
} catch { /* Favorites still work in this tab. */ }

function isFavorite(name) {
  return favoriteNames.some(saved => saved.toLowerCase() === name.toLowerCase());
}

function updateFavoriteButton(button, name) {
  button.dataset.favorite = name;
  const selected = isFavorite(name);
  button.textContent = button.id === 'favorite-current'
    ? (selected ? '★ 즐겨찾기' : '☆ 즐겨찾기')
    : (selected ? '★' : '☆');
  button.setAttribute('aria-pressed', String(selected));
  button.setAttribute('aria-label', `${name} 즐겨찾기 ${selected ? '해제' : '추가'}`);
}

function toggleFavorite(name) {
  if (isFavorite(name)) favoriteNames = favoriteNames.filter(saved => saved.toLowerCase() !== name.toLowerCase());
  else favoriteNames.push(name);
  try { localStorage.setItem(favoritesKey, JSON.stringify(favoriteNames)); } catch { /* Keep the in-tab list. */ }
  renderFavorites();
  for (const button of document.querySelectorAll('button[data-favorite]')) {
    updateFavoriteButton(button, button.dataset.favorite);
  }
}

function renderFavorites() {
  byId('favorites').hidden = byId('combine-favorites').hidden = !favoriteNames.length;
  byId('favorite-list').replaceChildren(...favoriteNames.map(name => {
    const chip = document.createElement('span');
    chip.className = 'favorite-chip';
    const lookup = document.createElement('button');
    lookup.type = 'button';
    lookup.textContent = name;
    lookup.addEventListener('click', () => {
      nameInput.value = name;
      search.requestSubmit();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `${name} 즐겨찾기 삭제`);
    remove.addEventListener('click', () => {
      toggleFavorite(name);
      const next = byId('favorite-list').querySelector('button');
      (next ?? nameInput).focus();
    });
    chip.append(lookup, remove);
    return chip;
  }));
  byId('combine-favorite').replaceChildren(new Option('닉네임 선택', ''), ...favoriteNames.map(name => new Option(name, name)));
}

function renderRecent() {
  recent.hidden = recentNames.length === 0;
  recentList.replaceChildren(...recentNames.map(name => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', () => {
      nameInput.value = name;
      search.requestSubmit();
    });
    return button;
  }));
}

function rememberSearch(name) {
  recentNames = [name, ...recentNames.filter(previous => previous.toLowerCase() !== name.toLowerCase())].slice(0, 20);
  try { localStorage.setItem(recentKey, JSON.stringify(recentNames)); } catch { /* Keep the in-tab list. */ }
  renderRecent();
}

function showMessage(text = '', problem = false, target = message) {
  target.textContent = text;
  target.hidden = !text;
  target.classList.toggle('problem', problem);
}

function focusResult() {
  const title = byId('result-title');
  title.focus({ preventScroll: true });
  const board = byId('slots');
  if (title.getBoundingClientRect().top < 0 || board.getBoundingClientRect().bottom > window.innerHeight) {
    title.scrollIntoView({ block: 'start' });
  }
}

function conversionLabel(gem) {
  const rank = transferRank(gem);
  if (!rank) return '';
  if (gem.adjustment === 'bound8') return '귀속 광휘 8레벨 → 거래 가능 광휘 7레벨';
  const original = `${gem.type} ${gem.level}레벨`;
  if (gem.adjustment === 'restorable') return `조율 광휘 ${gem.level}레벨 → 복원 후 거래 가능 광휘 ${gem.level}레벨`;
  if (gem.type === '광휘' || gem.type === '성휘') return '';
  return `${original} → ${rankLabel(rank)}`;
}

function rosterNames(roster) {
  return new Set([roster.name, ...(roster.members ?? []), ...roster.characters.map(character => character.name), ...roster.unavailable]
    .map(name => name.normalize('NFC').toLowerCase()));
}

function summarizeChanges(changes) {
  const filled = changes.filter(({ from, to }) => !from && to).length;
  const upgraded = changes.filter(({ from, to }) => from && to > from).length;
  const lowered = changes.filter(({ from, to }) => to < from).length;
  return [
    filled && `빈 슬롯 ${filled}칸 채움`,
    upgraded && `등급 상승 ${upgraded}칸`,
    lowered && `등급 하락 ${lowered}칸`,
  ].filter(Boolean).join(' · ') || '11슬롯 변화 없음';
}

const summarizeRanks = ranks => ranks.map(({ rank, count }) => `${rankLabel(rank)} ×${count.toLocaleString('ko-KR')}`).join(' · ');
const formatNumber = amount => amount.toLocaleString('ko-KR');
const formatDelta = (amount, unit) => `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatNumber(Math.abs(amount))}${unit}`;

function renderMetric(id, before, after, difference, unit) {
  const row = byId(id);
  const [from, to, delta] = row.querySelectorAll('[data-value]');
  from.textContent = before;
  to.textContent = after;
  delta.textContent = formatDelta(difference, unit);
  delta.dataset.direction = Math.sign(difference);
  row.hidden = false;
}

function renderTransferGems(gems, kept) {
  const groups = new Map();
  for (const gem of gems) {
    const key = `${gem.type}/${gem.level}/${gem.adjustment ?? ''}`;
    const group = groups.get(key) ?? { ...gem, quantity: 0 };
    group.quantity += gem.quantity;
    groups.set(key, group);
  }
  const list = document.createElement('ul');
  list.className = 'transfer-gems';
  list.replaceChildren(...[...groups.values()].sort((a, b) => transferRank(b) - transferRank(a)).map(gem => {
    const item = document.createElement('li');
    const text = document.createElement('span');
    const bound = gem.adjustment === 'bound8';
    const level = bound && !kept ? 8 : gem.level;
    const original = bound && !kept ? '귀속 광휘 8레벨' : `${gem.type} ${level}레벨`;
    const amount = document.createElement('strong');
    amount.textContent = ` ×${formatNumber(gem.quantity)}`;
    text.append(original, amount);
    const conversion = conversionLabel(gem);
    const explanation = kept
      ? (bound ? '귀속 8레벨 환산' : gem.adjustment === 'restorable' ? '복원 가능' : '')
      : conversion ? `→ ${conversion.split(' → ')[1]}` : transferRank(gem) === 0 ? '3레벨까지 합성 후 이관' : '';
    if (explanation) {
      const note = document.createElement('small');
      note.textContent = explanation;
      text.append(note);
    }
    item.append(gemIcon(gem.type, level), text);
    return item;
  }));
  if (!gems.length) {
    const item = document.createElement('li');
    item.className = 'summary';
    item.textContent = kept ? '없음' : '11슬롯 재현에 필요한 보석 없음';
    list.append(item);
  }
  return list;
}

function renderContribution(before, after, changes, allocations, rosterImpacts) {
  const section = byId('combine-impact');
  section.hidden = !before;
  if (!before) return;
  const fromCount = before.slots.filter(Boolean).length;
  const toCount = after.slots.filter(Boolean).length;
  byId('impact-basis').textContent = `${current.name} 원정대${entered.length ? ' + 직접 입력' : ''} 기준 · 동일 장착 조건`;
  renderMetric('impact-score', `${formatNumber(before.score)}점`, `${formatNumber(after.score)}점`, after.score - before.score, '점');
  renderMetric('impact-coverage', `${fromCount}/${SLOT_COUNT}`, `${toCount}/${SLOT_COUNT}`, toCount - fromCount, '칸');
  byId('impact-summary').textContent = summarizeChanges(changes);
  byId('impact-gems').textContent = summarizeRanks(addedRanks(before.counts, after.counts)) || '없음';
  const spareBefore = summarizeRanks(before.remaining) || '없음';
  const spareAfter = summarizeRanks(after.remaining) || '없음';
  byId('impact-spares').textContent = spareBefore === spareAfter ? `${spareAfter} · 변화 없음` : `${spareBefore} → ${spareAfter}`;
  const total = allocations.reduce((sum, { move }) => sum + quantity(move), 0);
  byId('transfer-total').textContent = `총 ${formatNumber(total)}개`;
  byId('impact-roster-list').replaceChildren(...allocations.map(({ move, keep }, index) => {
    const row = document.createElement('li');
    const label = document.createElement('b');
    const { name, server } = additionalRosters[index];
    label.textContent = `${name} · ${server}`;
    row.append(label);
    if (rosterImpacts.length) {
      const { score, changes } = rosterImpacts[index];
      const impact = document.createElement('p');
      impact.className = 'summary';
      impact.textContent = `추가 순서 기준 ${formatDelta(score, '점')} · ${summarizeChanges(changes)}`;
      row.append(impact);
    }
    const split = document.createElement('div');
    split.className = 'transfer-split';
    for (const [className, title, gems] of [
      ['transfer-move', '→ 옮길 보석', move],
      ['transfer-keep', '남겨둘 보석', keep],
    ]) {
      const section = document.createElement('div');
      section.className = className;
      const heading = document.createElement('h5');
      heading.textContent = `${title} ${formatNumber(quantity(gems))}개`;
      section.append(heading, renderTransferGems(gems, className === 'transfer-keep'));
      if (className === 'transfer-move' && allocations.length > 1) {
        const cost = document.createElement('p');
        cost.className = 'shipment-cost';
        section.append(cost);
      }
      split.append(section);
    }
    row.append(split);
    return row;
  }));
  const groups = new Map();
  for (const { from, to } of changes) {
    const key = `${from}:${to}`;
    const group = groups.get(key) ?? { count: 0, from, to };
    group.count++;
    groups.set(key, group);
  }
  byId('impact-changes').hidden = !groups.size;
  byId('impact-changes').replaceChildren(...[...groups.values()].map(({ from, to, count }) => {
    const item = document.createElement('li');
    if (to < from) item.className = 'lowered';
    const label = document.createElement('span');
    label.textContent = `${rankLabel(from)} → ${rankLabel(to)} ×${count}`;
    item.append(rankIcon(to), label);
    return item;
  }));
}

function renderCombinedRosters() {
  combine.hidden = !current || current === demo;
  const count = byId('combine-count');
  count.hidden = !additionalRosters.length;
  byId('combine-link').hidden = count.hidden;
  count.textContent = additionalRosters.length ? `${additionalRosters.length}개 추가됨` : '';
  const list = byId('combined-rosters');
  list.hidden = !additionalRosters.length;
  list.replaceChildren(...additionalRosters.map(roster => {
    const row = document.createElement('li');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-btn';
    remove.classList.add('remove-roster');
    remove.textContent = '제외';
    remove.setAttribute('aria-label', `${roster.name} 원정대 제외`);
    remove.addEventListener('click', () => {
      additionalRosters = additionalRosters.filter(item => item !== roster);
      render();
      combine.querySelector('summary').focus();
      showMessage(`${roster.name} 원정대를 합산에서 제외했습니다.`, false, byId('combine-status'));
    });
    const actions = document.createElement('span');
    actions.className = 'roster-actions';
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'text-btn favorite-button';
    updateFavoriteButton(star, roster.name);
    star.addEventListener('click', () => toggleFavorite(roster.name));
    actions.append(star, remove);
    row.append(document.createTextNode(`${roster.name} · ${roster.server}`), actions);
    return row;
  }));
}

function groupSlots(slots) {
  const ranks = new Map();
  for (const rank of slots.filter(Boolean)) ranks.set(rank, (ranks.get(rank) ?? 0) + 1);
  return [...ranks];
}

function summarizeSlots(slots) {
  return groupSlots(slots).map(([rank, count]) => `${rankLabel(rank)} ×${count}`).join(' · ');
}

function renderPlan(slots) {
  const plan = byId('plan');
  const groups = groupSlots(slots);
  plan.hidden = !groups.length;
  plan.replaceChildren(...groups.map(([rank, count]) => {
    const group = document.createElement('div');
    const name = document.createElement('span');
    name.textContent = rankLabel(rank);
    const amount = document.createElement('strong');
    amount.textContent = `×${count}`;
    group.append(name, amount);
    return group;
  }));
}

const rankIcon = rank => gemIcon(rank > 10 ? '성휘' : rank ? '광휘' : '', rank);
const formatGold = amount => `${amount.toLocaleString('ko-KR')} G`;

function purchaseRank(rank, caption) {
  const item = document.createElement('span');
  item.className = 'purchase-rank';
  const description = document.createElement('span');
  const label = document.createElement('small');
  label.textContent = caption;
  const name = document.createElement('strong');
  name.textContent = rankLabel(rank);
  description.append(label, name);
  item.append(rankIcon(rank), description);
  return item;
}

function purchaseGem(level, quantity) {
  const item = document.createElement('span');
  item.className = 'purchase-gem';
  const icons = document.createElement('span');
  icons.className = 'purchase-icons';
  icons.append(gemIcon('광휘', level));
  const label = document.createElement('strong');
  label.textContent = `${level}레벨 ×${formatNumber(quantity)}`;
  item.append(icons, label);
  return item;
}

function renderTargetPreview(target, ready, needsPurchase) {
  const preview = byId('target-preview');
  const state = `${target}/${ready}/${needsPurchase}`;
  if (preview.dataset.state === state) return;
  preview.dataset.state = state;

  const makeSlots = projected => Array.from({ length: SLOT_COUNT }, (_, index) => {
    const slot = document.createElement('span');
    slot.className = 'target-slot';
    if (index < ready) slot.classList.add('ready');
    else if (projected) {
      slot.classList.add('added');
      slot.style.setProperty('--slot-delay', `${(index - ready) * 24}ms`);
    }
    return slot;
  });

  byId('target-visual').replaceChildren(purchaseRank(target, '목표 등급'));
  byId('target-ready').textContent = `${ready}/${SLOT_COUNT}슬롯`;
  byId('target-after-count').textContent = `${SLOT_COUNT}/${SLOT_COUNT}슬롯`;
  byId('target-after-label').textContent = needsPurchase
    ? '구매·합성 후'
    : ready === SLOT_COUNT ? '이미 목표 달성' : '보유 보석 합성 후';
  byId('target-current-slots').replaceChildren(...makeSlots(false));
  byId('target-after-slots').replaceChildren(...makeSlots(true));
}

function renderTargetPurchase() {
  if (!scoreLoadout) return;
  const target = Number(byId('target-rank').value);
  const { slots, gems, fixedRank } = scoreLoadout;
  const exact = !!fixedRank;
  const ready = exact ? calculate(gems, true, false, 1, SLOT_COUNT, target).slots.filter(Boolean).length : slots.filter(rank => rank >= target).length;
  const prices = priceSnapshot?.prices;
  const plans = planTargetPurchase(gems, target, exact).map(plan => ({
    ...plan,
    cost: prices ? plan.quantity * prices[plan.level] : null,
  }));
  if (prices) plans.sort((a, b) => a.cost - b.cost || a.quantity - b.quantity);
  const cheapest = prices ? plans[0] : null;
  const fewest = plans.reduce((best, plan) => !best || plan.quantity < best.quantity ? plan : best, null);
  const ordered = fewest ? [fewest, ...plans.filter(plan => plan !== fewest)] : [];
  renderTargetPreview(target, ready, plans.length > 0);
  byId('target-status').textContent = plans.length
    ? '아래 구매안 중 하나만 골라 광휘를 구매하세요.'
    : '보유 보석만으로 달성 가능해요.';
  const rows = ordered.map(plan => {
    const { level, quantity, cost } = plan;
    const row = document.createElement('li');
    const purchase = document.createElement('span');
    purchase.className = 'target-quantity';
    purchase.append(purchaseGem(level, quantity));
    if (plan === fewest) {
      const tag = document.createElement('small');
      tag.className = 'target-quantity-tag';
      tag.textContent = '최소 구매 수량';
      purchase.append(tag);
    }
    row.append(purchase);
    if (cost !== null) {
      const gold = document.createElement('span');
      gold.className = 'target-cost';
      gold.textContent = `${plan === cheapest ? '예상 최저 ' : ''}${formatGold(cost)}`;
      gold.append(trustLine(cost));
      row.append(gold);
    }
    return row;
  });
  byId('target-options').replaceChildren(...rows.slice(0, 3));
  byId('target-extra').replaceChildren(...rows.slice(3));
  byId('target-more').hidden = rows.length <= 3;
  const pricing = byId('target-pricing');
  pricing.hidden = !plans.length;
  pricing.textContent = prices
    ? `${priceSnapshot.hellfire ? '이관 전 겁화·작열 가격' : priceSnapshot.stale ? '마지막 저장 시세' : '광휘 즉시구매 최저가'} 기준 · 신뢰도는 구매 금액을 우편으로 보낼 때의 예상치예요.`
    : priceRequest ? '예상 골드 확인 중…' : '현재 시세를 확인할 수 없어요.';
}

function renderShipmentCosts(allocations) {
  const total = byId('transfer-cost');
  total.hidden = !priceSnapshot || !allocations.length;
  if (total.hidden) return;
  const costs = allocations.map(({ move }) => shipmentGold(move, priceSnapshot.prices));
  const sum = costs.reduce((value, cost) => value + cost, 0);
  total.replaceChildren(`옮길 보석만 ${formatGold(sum)}`, trustLine(sum, '예상 우편 신뢰도'));
  document.querySelectorAll('.transfer-move .shipment-cost').forEach((line, index) => {
    line.replaceChildren(formatGold(costs[index]), trustLine(costs[index]));
  });
}

function renderGold() {
  const total = byId('gold-total');
  const trust = byId('gold-trust');
  trust.replaceChildren();
  renderShipmentCosts(scoreLoadout?.allocations ?? []);
  const breakdown = byId('gold-breakdown');
  const updated = byId('gold-updated');
  byId('legacy-price').hidden = !priceSnapshot?.hellfire;
  byId('impact-gold').hidden = true;
  breakdown.hidden = !priceSnapshot || !scoreLoadout;
  if (breakdown.hidden) {
    total.textContent = priceRequest ? '시세 확인 중' : '시세 확인 불가';
    updated.textContent = '';
    return;
  }
  const { slots, remaining, baseline } = scoreLoadout;
  const { equipped, spare, spareSlots } = valueLoadout(slots, remaining, priceSnapshot.prices);
  const value = equipped + spare;
  total.textContent = formatGold(value);
  trust.append(trustLine(value, '예상 우편 신뢰도'));
  if (baseline) {
    const original = valueLoadout(baseline.slots, baseline.remaining, priceSnapshot.prices);
    const baseValue = original.equipped + original.spare;
    renderMetric('impact-gold', formatNumber(baseValue), formatNumber(value), value - baseValue, '');
  }
  breakdown.textContent = `장착 ${formatGold(equipped)} · 잔여 ${spareSlots.length}개 ${formatGold(spare)}`;
  const time = new Date(priceSnapshot.checkedAt).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  updated.textContent = `${time}${priceSnapshot.stale ? ' · 저장 시세' : ''}`;
}

let lastPriceFetch = 0;
function refreshGoldPrices(force = false) {
  if (priceRequest || (!force && priceSnapshot && !priceSnapshot.stale && Date.now() - lastPriceFetch < 15 * 60000)) return;
  lastPriceFetch = Date.now();
  priceRequest = fetch(`${dataApiBase}/api/gem-prices`, { signal: AbortSignal.timeout(12000) })
    .then(async response => {
      if (!response.ok) throw new Error('Price source unavailable');
      const snapshot = await response.json();
      if (snapshot.prices?.length !== 11 || snapshot.prices.slice(1).some(price => !Number.isSafeInteger(price) || price <= 0)
        || !Number.isFinite(snapshot.checkedAt)) throw new Error('Invalid prices');
      priceSnapshot = snapshot;
    })
    .catch(() => {
      if (priceSnapshot) priceSnapshot.stale = true;
    })
    .finally(() => {
      priceRequest = null;
      renderGold();
      renderTargetPurchase();
      renderInventoryChart();
      renderComparison();
      market.draw();
    });
}

function renderLeftovers(remaining, filled) {
  byId('leftover-gems').hidden = !filled;
  byId('leftover-list').hidden = !remaining.length;
  const count = remaining.reduce((sum, item) => sum + item.count, 0);
  byId('leftover-count').textContent = `${count.toLocaleString('ko-KR')}개`;
  byId('leftover-list').replaceChildren(...remaining.map(({ rank, count }) => {
    const item = document.createElement('li');
    item.append(rankIcon(rank), `${rankLabel(rank)} ×${count.toLocaleString('ko-KR')}`);
    return item;
  }));
}

function renderScore(loadout, peak, minimum, priority, incomplete) {
  const panel = byId('primary-score');
  panel.hidden = current === demo || (!current && !entered.length);
  byId('purchase-tools').hidden = panel.hidden;
  if (panel.hidden) {
    scoreLoadout = null;
    return;
  }

  const { score, gems, baseline, fixedRank } = loadout;
  const { floor, nextRank, plans } = planPurchase(gems, peak, minimum, priority, fixedRank);
  if (!scoreLoadout || scoredRoster !== current || scoreLoadout.fixedRank !== fixedRank) {
    byId('target-rank').value = Math.min(MAX_RANK, nextRank);
    byId('target-more').open = false;
  }
  scoredRoster = current;
  scoreLoadout = loadout;
  renderGold();
  renderTargetPurchase();
  byId('score-title').textContent = baseline ? '합산 보석 점수' : '보석 점수';
  byId('gold-title').textContent = baseline ? '합산 골드 가치 · 최대 14칸' : '골드 가치 · 최대 14칸';
  const source = current ? `${current.name} 원정대${baseline ? ` 외 ${additionalRosters.length}개` : ''}${entered.length ? ' + 직접 입력' : ''}` : '직접 입력';
  const mode = fixedRank ? `${rankLabel(fixedRank)} 고정` : !peak ? '균등 배분' : priority === SLOT_COUNT ? '고점 우선' : `고점 ${priority}개 우선`;
  byId('score-scope').textContent = `${source} · ${mode}${incomplete ? ' · 확인된 보석 기준' : ''}`;
  byId('score-number').textContent = formatNumber(score);
  const upgrade = byId('purchase-upgrade');
  upgrade.hidden = !plans.length;
  if (plans.length) {
    const arrow = document.createElement('span');
    arrow.className = 'purchase-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    upgrade.replaceChildren(purchaseRank(floor, '현재 최저'), arrow, purchaseRank(nextRank, '한 슬롯 목표'));
  }
  byId('purchase-goal').textContent = plans.length
    ? '아래 구매안 중 하나만 골라 광휘를 구매하세요.'
    : fixedRank ? `11슬롯을 모두 ${rankLabel(fixedRank)}로 채웠어요.` : '11슬롯을 모두 성휘 12레벨로 채울 수 있어요.';
  byId('purchase-options').replaceChildren(...plans.map(plan => {
    const option = document.createElement('li');
    option.className = 'purchase-option';
    const gain = document.createElement('span');
    gain.className = 'purchase-score';
    gain.dataset.direction = Math.sign(plan.gain);
    gain.textContent = formatDelta(plan.gain, '점');
    const projected = document.createElement('p');
    projected.className = 'score-detail';
    projected.textContent = `구매 후 ${plan.score.toLocaleString('ko-KR')}점 · ${summarizeSlots(plan.slots)}`;
    option.append(purchaseGem(plan.level, plan.quantity), gain, projected);
    return option;
  }));
}

function render() {
  const favorite = byId('favorite-current');
  favorite.hidden = !current || current === demo;
  if (!favorite.hidden) updateFavoriteButton(favorite, current.name);
  const rosters = current ? [current, ...additionalRosters] : [];
  const characters = rosters.flatMap(roster => roster.characters);
  const primaryCharacters = current?.characters ?? [];
  const primaryGems = primaryCharacters.flatMap(character => character.gems);
  const otherGems = additionalRosters.map(roster => roster.characters.flatMap(character => character.gems));
  const selectedLevel = primaryCharacters.find(character => character.name === current.name)?.itemLevel;
  const fixedRank = Number(fixedRankSelect.value) || 0;
  const peak = peakMode.checked && !fixedRank;
  const minimum = Number(peakMinimum.value) || 1;
  const restricted = peak && peakMinimum.value !== '';
  const priority = Number(peakCount.value);
  byId('peak-options').hidden = !peak;
  const loadoutFor = inventory => calculate(inventory, true, peak, minimum, priority, fixedRank);
  const baseGems = [...primaryGems, ...entered];
  const gems = [...baseGems, ...otherGems.flat()];
  const { floor, slots, excluded } = loadoutFor(gems);
  const { counts, legacyUsed } = prepareInventory(gems);
  const remaining = remainingGems(gems, slots);
  const score = gemScore(slots);
  let baseline;
  if (otherGems.length) {
    const baseSlots = loadoutFor(baseGems).slots;
    baseline = { slots: baseSlots, score: gemScore(baseSlots), counts: prepareInventory(baseGems).counts, remaining: remainingGems(baseGems, baseSlots) };
  }
  const changes = baseline ? compareSlots(baseline.slots, slots) : [];
  const slotChanges = new Map(changes.map(change => [change.index, change]));
  const filled = slots.filter(Boolean).length;
  const unknown = characters.reduce((sum, character) => sum + character.unknown, 0);
  const missing = rosters.reduce((sum, roster) => sum + roster.unavailable.length, 0);
  const partialRosters = rosters.filter(roster => !roster.rosterKnown);
  const incomplete = unknown || missing || partialRosters.length;
  inventoryGems = gems;
  byId('inventory').hidden = !current && !entered.length;
  byId('save-calculator').hidden = byId('inventory').hidden;
  byId('inventory-owner').textContent = [
    current?.name, otherGems.length && `외 ${otherGems.length}개 원정대 합산`,
    entered.length && '직접 입력', incomplete && '일부 확인',
  ].filter(Boolean).join(' · ');
  byId('inventory-count').textContent = `10광휘 ×${formatTens(radiantUnits(counts))}`;
  renderInventoryChart();
  const hint = byId('peak-hint');
  hint.hidden = !peak && !fixedRank;
  const split = peak && priority < SLOT_COUNT;
  const available = filled || SLOT_COUNT;
  hint.textContent = fixedRank ? `${rankLabel(fixedRank)}만 장착 · ${filled === SLOT_COUNT ? '11슬롯 충족' : `${SLOT_COUNT - filled}슬롯 부족`} · 상위 보석은 남겨요.` : priority < available
    ? `앞 ${priority}개 고점 · 나머지 ${available - priority}개 균등 배분`
    : '장착 수 유지 · 높은 등급부터 합성';
  const scope = current ? `${current.name} · ${current.server}${selectedLevel ? ` · 아이템 Lv. ${selectedLevel}` : ''}`
    : entered.length ? '직접 입력' : '';
  byId('scope').textContent = scope
    + (current && entered.length ? ' + 직접 입력' : '')
    + (additionalRosters.length ? ` · ${rosters.length}개 원정대 합산` : '')
    + (incomplete ? ' · 일부 확인' : '');
  let title = '보석 장착판';
  if (fixedRank) title = `${rankLabel(fixedRank)} 고정`;
  else if (filled && peak) title = `최고 ${rankLabel(slots[0])}`;
  else if (floor) title = slots[0] === floor ? `전부 ${rankLabel(floor)}` : `${rankLabel(floor)} 이상`;
  else if (filled) title = '장착 가능 보석';
  else if (current || entered.length) title = restricted
    ? `${rankLabel(minimum)} 이상으로 채울 수 있는 슬롯이 없어요`
    : '집계된 보석으로 채울 수 있는 슬롯이 없어요';
  byId('result-title').textContent = title;
  byId('coverage').firstChild.textContent = `${filled} `;
  byId('slots').replaceChildren(...slots.map((rank, index) => {
    const li = document.createElement('li');
    li.className = `slot ${rank > 10 ? 'high' : rank ? '' : 'empty'}`;
    if (split && rank && index < priority) {
      li.classList.add('priority');
      li.setAttribute('aria-label', `고점 우선 · ${rankLabel(rank)}`);
    }
    const label = document.createElement('span');
    label.className = 'slot-name';
    if (rank) {
      const [type, level] = rankLabel(rank).split(' ');
      const tier = document.createElement('strong');
      tier.className = 'slot-rank';
      tier.textContent = level;
      label.append(type, ' ', tier);
    } else {
      label.textContent = String(index + 1).padStart(2, '0');
      li.setAttribute('aria-label', `${index + 1}번 빈 슬롯`);
    }
    li.append(rankIcon(rank), label);
    const change = slotChanges.get(index);
    if (change) {
      li.classList.add(change.to > change.from ? 'contributed' : 'lowered');
      li.title = `${rankLabel(change.from)} → ${rankLabel(change.to)}`;
      const badge = document.createElement('small');
      badge.className = 'slot-change';
      badge.textContent = !change.from ? '신규' : change.to > change.from ? '↑ 상승' : '↓ 하락';
      li.append(badge);
    }
    return li;
  }));
  renderPlan(slots);

  const notes = [];
  if (rosters.some(roster => roster.shared)) {
    notes.push('원정대 공용 슬롯만 1회 집계 · 보관함과 캐릭터 귀속 보석 제외');
    if (current?.shared && !primaryGems.length && !unknown) notes.push('공개된 공용 슬롯이 비어 있어요. 미장착 보석은 직접 입력해 주세요.');
  }
  if (gems.some(gem => gem.adjustment === 'bound8')) notes.push('귀속 광휘 8레벨 → 거래 가능 광휘 7레벨로 환산');
  if (partialRosters.length) notes.push(`${partialRosters.map(roster => roster.name).join(', ')} 원정대 조회 불가 · 검색 캐릭터만 반영`);
  if (missing) notes.push(`캐릭터 ${missing}명 조회 실패`);
  if (unknown) notes.push(`종류·거래 여부 불명 ${unknown}개 제외`);
  if (excluded) notes.push(`합성 불가 멸화·홍염 1~2레벨 ${excluded}개 제외`);
  if (restricted) notes.push(`${rankLabel(minimum)} 미만은 합성 재료로만 사용`);
  byId('summary').textContent = notes.join('\n');
  byId('summary').hidden = !notes.length;
  const allocations = baseline ? planRosterAllocation(baseGems, otherGems, slots, !!fixedRank) : [];
  const moved = allocations.flatMap(({ move }) => move);
  const primaryRemaining = baseline ? remainingGems([...baseGems, ...moved], slots) : remaining;
  byId('leftover-label').textContent = baseline ? '내 원정대 잔여 (이동 후)' : '남은 보석';
  renderLeftovers(primaryRemaining, filled || primaryRemaining.length);
  const rosterImpacts = [];
  if (otherGems.length > 1) {
    let previous = baseline.slots;
    const inventory = baseGems.slice();
    for (const [index, group] of otherGems.entries()) {
      inventory.push(...group);
      const next = index === otherGems.length - 1 ? slots : loadoutFor(inventory).slots;
      rosterImpacts.push({ score: gemScore(next) - gemScore(previous), changes: compareSlots(previous, next) });
      previous = next;
    }
  }
  renderContribution(baseline, { slots, score, counts, remaining }, changes, allocations, rosterImpacts);
  renderScore({ slots, score, remaining, gems, baseline, allocations, fixedRank }, peak, minimum, priority, incomplete);
  renderCombinedRosters();
  const displayed = contributingCharacters(primaryCharacters, legacyUsed);
  byId('breakdown').hidden = !displayed.length;
  byId('totals').textContent = `${current?.shared ? '공용 슬롯' : displayed.length + '명'} · 보석 ${quantity(displayed.flatMap(character => character.gems))}개`;
  const table = byId('roster-list');
  table.tHead.rows[0].cells[1].textContent = current?.shared ? '공용 보석' : '이관 전';
  table.replaceChildren(table.querySelector('colgroup'), table.tHead, ...displayed.map(renderCharacter));
}

function rosterGem(icon, label) {
  const gem = document.createElement('span');
  gem.className = 'roster-gem';
  if (icon.tagName === 'IMG') icon.loading = 'lazy';
  gem.append(icon, label);
  return gem;
}

function renderCharacter(character) {
  const body = document.createElement('tbody');
  const heading = document.createElement('th');
  heading.className = 'roster-character';
  heading.scope = 'rowgroup';
  heading.textContent = character.name;
  if (character.itemLevel) {
    const level = document.createElement('small');
    level.textContent = `아이템 Lv. ${character.itemLevel}`;
    heading.append(level);
  }
  if (character.excluded || character.unknown) {
    const status = document.createElement('small');
    status.textContent = [
      character.excluded ? `거래 불가 제외 ${character.excluded}개` : '',
      character.unknown ? `확인 불가 ${character.unknown}개` : '',
    ].filter(Boolean).join(' · ');
    heading.append(status);
  }

  const groups = new Map();
  for (const gem of character.gems) {
    const key = `${gem.type}/${gem.level}/${gem.adjustment ?? ''}`;
    const group = groups.get(key) ?? { ...gem, count: 0 };
    group.count += gem.quantity ?? 1;
    groups.set(key, group);
  }

  heading.rowSpan = groups.size;
  for (const gem of groups.values()) {
    const row = body.insertRow();
    if (body.rows.length === 1) row.append(heading);
    const rank = transferRank(gem);
    const conversion = conversionLabel(gem);
    const [before, after] = conversion ? conversion.split(' → ') : [`${gem.type} ${gem.level}레벨`];
    const originalLevel = gem.adjustment === 'bound8' ? 8 : gem.level;
    row.insertCell().append(rosterGem(gemIcon(gem.type, originalLevel), before));

    const result = row.insertCell();
    const flow = document.createElement('span');
    flow.className = 'roster-flow';
    const arrow = document.createElement('span');
    arrow.className = 'roster-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    flow.append(arrow);
    if (after) flow.append(rosterGem(rankIcon(rank), after));
    else flow.append(rank === 0 ? '이관 전 합성 재료' : '그대로 반영');
    result.append(flow);

    const count = row.insertCell();
    count.className = 'roster-quantity';
    count.textContent = `${formatNumber(gem.count)}개`;
  }
  return body;
}

const rosterScroll = byId('roster-scroll');
let rosterDrag;
new ResizeObserver(() => {
  const overflow = rosterScroll.scrollWidth > rosterScroll.clientWidth;
  rosterScroll.toggleAttribute('data-scrollable', overflow);
  rosterScroll.tabIndex = overflow ? 0 : -1;
  byId('roster-scroll-help').hidden = !overflow;
}).observe(rosterScroll);

rosterScroll.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || !rosterScroll.hasAttribute('data-scrollable')) return;
  event.preventDefault();
  rosterDrag = { pointerId: event.pointerId, startX: event.clientX, startScroll: rosterScroll.scrollLeft };
  rosterScroll.focus({ preventScroll: true });
  rosterScroll.setPointerCapture(event.pointerId);
  rosterScroll.classList.add('dragging');
});
rosterScroll.addEventListener('pointermove', event => {
  if (event.pointerId !== rosterDrag?.pointerId) return;
  rosterScroll.scrollLeft = rosterDrag.startScroll + rosterDrag.startX - event.clientX;
});
rosterScroll.addEventListener('lostpointercapture', () => {
  rosterDrag = undefined;
  rosterScroll.classList.remove('dragging');
});

function setBusy(busy) {
  results.setAttribute('aria-busy', String(busy));
  searchButton.disabled = busy;
  searchButton.textContent = busy ? '조회 중…' : '원정대 검색';
}

async function fetchRoster(name, request) {
  refreshGoldPrices();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(23000)]);
  const response = await fetch(`${endpoint}?${new URLSearchParams({ name, v: '2' })}`, { signal });
  if (!response.ok && !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('조회 서버가 일시적으로 과부하 상태입니다. 잠시 뒤 다시 시도해 주세요.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '검색에 실패했습니다.');
  return data;
}

function lookupError(error) {
  const generic = error instanceof TypeError || error instanceof SyntaxError || error.name === 'TimeoutError';
  return generic ? '조회 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' : error.message;
}

function renderInventoryChart() {
  if (!byId('inventory').open || byId('inventory').hidden) return;
  drawInventory(byId('inventory-charts'), inventoryGems, byId('inventory-mode').value, priceSnapshot, priceRequest);
}

function renderComparison() {
  byId('compare-result').hidden = !comparedRosters;
  if (comparedRosters) {
    drawComparison(byId('compare-charts'), comparedRosters, byId('compare-mode').value, priceSnapshot, priceRequest);
  }
}

function selectView() {
  if (location.hash === '#rules') return;
  const compare = location.hash === '#compare';
  const active = compare ? 'compare' : location.hash === '#market' ? 'market' : 'calculator';
  for (const view of ['calculator', 'compare', 'market']) {
    byId(view + '-view').hidden = view !== active;
    byId(view + '-link').setAttribute('aria-current', view === active ? 'page' : 'false');
  }
  market.activate(active === 'market');
  if (compare) {
    if (!byId('compare-a').value && current && current !== demo) byId('compare-a').value = current.name;
    if (!byId('compare-b').value && additionalRosters.length) byId('compare-b').value = additionalRosters[0].name;
    const names = new Set([...favoriteNames, ...recentNames, ...additionalRosters.map(roster => roster.name)]);
    byId('compare-names').replaceChildren(...Array.from(names, name => new Option(name, name)));
  }
  if (active !== 'calculator' || location.hash === '#calculator') window.scrollTo(0, 0);
}

const compareForm = byId('compare-form');
compareForm.addEventListener('submit', async event => {
  event.preventDefault();
  const names = ['compare-a', 'compare-b'].map(id => byId(id).value.trim().normalize('NFC'));
  const status = byId('compare-status');
  comparisonRequest?.abort();
  comparedRosters = null;
  renderComparison();
  if (names.some(name => !validNickname.test(name))) {
    showMessage('두 캐릭터의 닉네임을 확인해 주세요.', true, status);
    return;
  }
  if (names[0].toLowerCase() === names[1].toLowerCase()) {
    showMessage('서로 다른 원정대의 캐릭터를 입력해 주세요.', true, status);
    return;
  }
  const request = new AbortController();
  comparisonRequest = request;
  showMessage('두 원정대의 장착 보석을 조회하고 있어요.', false, status);
  try {
    const [a, b] = await Promise.all(names.map(async (name, index) => {
      try {
        return await fetchRoster(name, request);
      } catch (error) {
        throw new Error(`${index ? 'B' : 'A'} · ${name} — ${lookupError(error)}`);
      }
    }));
    if (request.signal.aborted) return;
    const members = rosterNames(a);
    if (a.server === b.server && [...rosterNames(b)].some(name => members.has(name))) {
      showMessage('같은 원정대에 속한 캐릭터입니다. 다른 원정대를 선택해 주세요.', true, status);
      return;
    }
    comparedRosters = [a, b];
    showMessage('', false, status);
    renderComparison();
  } catch (error) {
    if (!request.signal.aborted) showMessage(error.message, true, status);
  }
});

compareForm.addEventListener('input', () => {
  comparisonRequest?.abort();
  comparedRosters = null;
  renderComparison();
  showMessage('', false, byId('compare-status'));
});

function resetCombinedRosters() {
  activeCombine?.abort();
  activeCombine = undefined;
  additionalRosters = [];
  combine.open = false;
  byId('purchase-tools').open = false;
  combineForm.reset();
  combineButton.disabled = false;
  combineButton.textContent = '합산하기';
  showMessage('', false, byId('combine-status'));
}

search.addEventListener('submit', async event => {
  event.preventDefault();
  const name = nameInput.value.trim().normalize('NFC');
  if (!validNickname.test(name)) {
    showMessage('닉네임을 한글, 영문 또는 숫자로 입력해 주세요.', true);
    return;
  }
  activeLookup?.abort();
  const request = new AbortController();
  activeLookup = request;
  current = null;
  resetCombinedRosters();
  render();
  setBusy(true);
  showMessage(`${name}의 원정대와 장착 보석을 조회하는 중입니다.`);
  try {
    const data = await fetchRoster(name, request);
    if (request.signal.aborted) return;
    current = data;
    rememberSearch(data.name);
    render();
    showMessage();
    focusResult();
  } catch (error) {
    if (!request.signal.aborted) {
      showMessage(lookupError(error), true);
    }
  } finally {
    if (activeLookup === request) setBusy(false);
  }
});

combineForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!current || current === demo || activeCombine) return;
  const name = combineName.value.trim().normalize('NFC');
  const status = byId('combine-status');
  if (!validNickname.test(name)) {
    showMessage('닉네임을 한글, 영문 또는 숫자로 입력해 주세요.', true, status);
    return;
  }
  const selected = [current, ...additionalRosters];
  const duplicate = '이미 합산 중인 원정대입니다. 같은 원정대의 보석은 한 번만 집계합니다.';
  if (selected.some(roster => rosterNames(roster).has(name.toLowerCase()))) {
    showMessage(duplicate, true, status);
    return;
  }
  const request = new AbortController();
  activeCombine = request;
  combineButton.disabled = true;
  combineButton.textContent = '조회 중…';
  showMessage(`${name}의 원정대를 조회하는 중입니다.`, false, status);
  try {
    const roster = await fetchRoster(name, request);
    if (request.signal.aborted) return;
    const names = rosterNames(roster);
    const overlaps = [current, ...additionalRosters].some(item =>
      item.server === roster.server && [...rosterNames(item)].some(member => names.has(member)));
    if (overlaps) {
      showMessage(duplicate, true, status);
      return;
    }
    additionalRosters.push(roster);
    if (combineName.value.trim().normalize('NFC') === name) combineName.value = '';
    render();
    showMessage(`${roster.name} 합산 완료`, false, status);
  } catch (error) {
    if (!request.signal.aborted) showMessage(lookupError(error), true, status);
  } finally {
    if (activeCombine === request) {
      activeCombine = undefined;
      combineButton.disabled = false;
      combineButton.textContent = '합산하기';
    }
  }
});

byId('demo').addEventListener('click', () => {
  activeLookup?.abort();
  setBusy(false);
  resetCombinedRosters();
  current = demo;
  showMessage();
  render();
  focusResult();
});

function addRow(focus = false) {
  const row = document.createElement('div');
  row.className = 'manual-row';
  const type = document.createElement('select');
  type.setAttribute('aria-label', '보석 종류');
  const legacy = document.createElement('optgroup');
  legacy.label = '이관 전';
  for (const value of types) {
    const group = ['광휘', '성휘'].includes(value) ? type : legacy;
    group.append(new Option(value, value));
  }
  type.append(legacy);
  const level = document.createElement('select');
  level.setAttribute('aria-label', '보석 레벨');
  const preview = document.createElement('span');
  preview.className = 'manual-preview';
  const updatePreview = () => preview.replaceChildren(gemIcon(type.value, Number(level.value)));
  function setLevels(selected = 10) {
    const levels = type.value === '성휘' ? [11, 12] : Array.from({ length: 10 }, (_, index) => index + 1);
    level.replaceChildren(...levels.map(rank => new Option(`${rank}레벨`, rank)));
    level.value = Math.max(levels[0], Math.min(levels.at(-1), selected));
    updatePreview();
  }
  setLevels();
  type.addEventListener('change', () => setLevels(Number(level.value)));
  level.addEventListener('change', updatePreview);
  const count = document.createElement('input');
  Object.assign(count, { type: 'number', min: '1', max: '999999', placeholder: '수량', inputMode: 'numeric' });
  count.setAttribute('aria-label', '보석 수량');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '×';
  remove.setAttribute('aria-label', '이 보석 줄 삭제');
  remove.addEventListener('click', () => {
    row.remove();
    if (!rows.children.length) addRow();
    byId('add').focus();
  });
  row.append(preview, type, level, count, remove);
  rows.append(row);
  if (focus) type.focus();
}

byId('manual-link').addEventListener('click', () => {
  manual.open = true;
  manual.querySelector('input').focus();
});
byId('add').addEventListener('click', () => addRow(true));
byId('manual-form').addEventListener('submit', event => {
  event.preventDefault();
  if (current === demo) current = null;
  entered = [...rows.children].map(row => {
    const [type, level, count] = row.querySelectorAll('select, input');
    return { type: type.value, level: Number(level.value), quantity: Number(count.value) };
  }).filter(gem => gem.quantity > 0);
  byId('manual-controls').hidden = false;
  byId('manual-status').textContent = `직접 입력 ${quantity(entered).toLocaleString('ko-KR')}개 적용`;
  if (entered.length) refreshGoldPrices();
  render();
  if (entered.length) {
    if (message.classList.contains('problem')) showMessage();
    focusResult();
  }
});
byId('reset').addEventListener('click', () => {
  entered = [];
  rows.replaceChildren();
  addRow();
  byId('manual-controls').hidden = true;
  render();
});
peakMode.addEventListener('change', () => {
  if (peakMode.checked) fixedRankSelect.value = '';
  render();
});
for (let rank = 1; rank <= MAX_RANK; rank++) fixedRankSelect.add(new Option(rankLabel(rank), rank));
fixedRankSelect.addEventListener('change', () => {
  if (fixedRankSelect.value) peakMode.checked = false;
  render();
});
byId('favorite-current').addEventListener('click', () => {
  if (current && current !== demo) toggleFavorite(current.name);
});
byId('combine-favorite').addEventListener('change', event => {
  if (!event.target.value) return;
  combineName.value = event.target.value;
  event.target.value = '';
  combineName.focus();
});
peakCount.add(new Option('전체', SLOT_COUNT));
for (let count = 1; count < SLOT_COUNT; count++) peakCount.add(new Option(`${count}개`, count));
peakCount.addEventListener('change', render);
for (let rank = 1; rank <= MAX_RANK; rank++) peakMinimum.add(new Option(rankLabel(rank), rank));
peakMinimum.addEventListener('change', render);
byId('target-rank').addEventListener('change', renderTargetPurchase);
setupMode(byId('inventory-mode'), renderInventoryChart);
setupMode(byId('compare-mode'), renderComparison);
const market = setupMarket(refreshGoldPrices, () => ({ snapshot: priceSnapshot, pending: !!priceRequest }));
for (const view of ['calculator', 'compare', 'market']) {
  const button = byId(`save-${view}`);
  const status = byId(`${view}-save-status`);
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = '저장 중…';
    status.textContent = '';
    const calculator = view === 'calculator';
    const source = calculator ? inventoryGems : comparedRosters;
    try {
      const [{ saveResult }] = await Promise.all([import('./save-result.mjs?v=1.24.0'), priceRequest]);
      if (view === 'market') {
        await saveResult(byId('market-result'), '보석 시세', byId('market-kind').textContent);
        return;
      }
      if (source !== (calculator ? inventoryGems : comparedRosters)) {
        status.textContent = '결과가 바뀌었어요. 다시 저장해 주세요.';
        return;
      }
      const result = byId(calculator ? 'results' : 'compare-result');
      const names = calculator ? current?.name || '직접입력' : comparedRosters.map(r => r.name).join('_');
      await saveResult(result, calculator ? '보석 계산기' : '원정대 비교', names);
    } catch (error) {
      console.error(error);
      status.textContent = '이미지를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
    } finally {
      button.disabled = false;
      button.textContent = '이미지 저장';
    }
  });
}
byId('inventory').addEventListener('toggle', renderInventoryChart);
window.addEventListener('hashchange', selectView);
selectView();
renderRecent();
renderFavorites();
addRow();
render();
