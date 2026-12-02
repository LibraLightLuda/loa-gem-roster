import { addedRanks, calculate, compareSlots, contributingCharacters, MAX_RANK, planPurchase, planTargetPurchase, prepareInventory, rankLabel, remainingGems, SLOT_COUNT, transferRank, valueLoadout } from './calculator.mjs?v=1.11.0';

const byId = id => document.getElementById(id);
const nameInput = byId('name');
const message = byId('message');
const search = byId('search');
const searchButton = search.querySelector('button');
const recent = byId('recent');
const recentList = byId('recent-list');
const recentKey = 'loa-gem-roster:recent-searches';
const validNickname = /^[\p{L}\p{N}]{1,20}$/u;
const results = byId('results');
const peakMode = byId('peak-mode');
const peakMinimum = byId('peak-minimum');
const manual = byId('manual');
const rows = byId('rows');
const combine = byId('combine');
const combineForm = byId('combine-form');
const combineName = byId('combine-name');
const combineButton = combineForm.querySelector('button');
const types = ['광휘', '겁화', '작열', '멸화', '홍염', '성휘'];
const endpoint = ['127.0.0.1', 'localhost'].includes(location.hostname)
  ? '/api/roster' : 'https://loa-gem-roster-kr.chrcra89.chatgpt.site/api/roster';
const iconType = { 광휘: 'radiant', 겁화: 'damage', 작열: 'cooldown', 멸화: 'legacy-damage', 홍염: 'legacy-cooldown' };
const demo = {
  name: '예시 원정대', server: '예시 데이터', rosterKnown: true, unavailable: [],
  characters: [
    { name: '본캐', gems: [{ type: '겁화', level: 10, quantity: 8 }, { type: '작열', level: 10, quantity: 3 }], excluded: 0, unknown: 0 },
    { name: '두 번째 캐릭터', gems: [{ type: '광휘', level: 10, quantity: 6 }, { type: '광휘', level: 9, quantity: 5 }], excluded: 0, unknown: 0 },
    { name: '세 번째 캐릭터', gems: [{ type: '멸화', level: 10, quantity: 7 }], excluded: 4, unknown: 0 },
  ],
};
let current = null;
let additionalRosters = [];
let entered = [];
let activeLookup;
let activeCombine;
let recentNames = [];
let scoredRoster;
let scoreLoadout;
let priceSnapshot;
let priceRequest;
const quantity = gems => gems.reduce((total, gem) => total + (gem.quantity ?? 1), 0);

try {
  const saved = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
  if (Array.isArray(saved)) {
    recentNames = [...new Set(saved.filter(name => typeof name === 'string' && validNickname.test(name)))].slice(0, 20);
  }
} catch { /* Recent searches still work in this tab. */ }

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

function gemIcon(type, level) {
  const image = document.createElement(iconType[type] ? 'img' : 'i');
  image.className = 'gem-icon';
  image.setAttribute('aria-hidden', 'true');
  if (iconType[type]) {
    image.src = `./assets/loa/${iconType[type]}-${level}.png`;
    image.alt = '';
    image.decoding = 'async';
  } else {
    image.classList.add(type === '성휘' ? 'star-icon' : 'empty-icon');
    image.textContent = type === '성휘' ? '✦' : '◇';
  }
  return image;
}

function showMessage(text = '', problem = false, target = message) {
  target.textContent = text;
  target.hidden = !text;
  target.classList.toggle('problem', problem);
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
  return new Set([roster.name, ...roster.characters.map(character => character.name), ...roster.unavailable]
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
const summarizeAdded = ranks => ranks.length
  ? `${ranks.reduce((sum, { count }) => sum + count, 0).toLocaleString('ko-KR')}개 · ${summarizeRanks(ranks)}`
  : '이관 후 늘어난 보석 없음';

function renderContribution(before, after, changes, contributions) {
  const section = byId('combine-impact');
  section.hidden = !before;
  if (!before) return;
  const fromCount = before.slots.filter(Boolean).length;
  const toCount = after.slots.filter(Boolean).length;
  byId('impact-rosters').textContent = `추가한 원정대 · ${additionalRosters.map(roster => roster.name).join(', ')}`;
  byId('impact-gems').textContent = summarizeAdded(addedRanks(before.counts, after.counts));
  byId('impact-summary').textContent = `${fromCount} → ${toCount}슬롯 장착 · ${summarizeChanges(changes)}`;
  const spareBefore = summarizeRanks(before.remaining) || '없음';
  const spareAfter = summarizeRanks(after.remaining) || '없음';
  byId('impact-spares').textContent = spareBefore === spareAfter ? `변화 없음 · ${spareAfter}`
    : `합산 전 ${spareBefore} → 합산 후 ${spareAfter}`;
  byId('impact-basis').textContent = `${current.name} 원정대${entered.length ? '와 직접 입력 보석' : ''}를 기준으로 비교합니다. 같은 등급의 슬롯은 유지한 것으로 봅니다.`;
  byId('impact-by-roster').hidden = contributions.length < 2;
  byId('impact-roster-list').replaceChildren(...contributions.map(({ ranks, changes }, index) => {
    const row = document.createElement('li');
    const label = document.createElement('b');
    label.textContent = additionalRosters[index].name;
    const stock = document.createElement('p');
    stock.textContent = summarizeAdded(ranks);
    const slots = document.createElement('p');
    slots.textContent = summarizeChanges(changes);
    row.append(label, stock, slots);
    return row;
  }));
  const groups = new Map();
  for (const { from, to } of changes) {
    const label = `${rankLabel(from)} → ${rankLabel(to)}`;
    const group = groups.get(label) ?? { count: 0, lowered: to < from };
    group.count++;
    groups.set(label, group);
  }
  byId('impact-changes').hidden = !groups.size;
  byId('impact-changes').replaceChildren(...[...groups].map(([label, { count, lowered }]) => {
    const item = document.createElement('li');
    if (lowered) item.className = 'lowered';
    item.textContent = `${label} ×${count}`;
    return item;
  }));
}

function renderCombinedRosters() {
  combine.hidden = !current || current === demo;
  const count = byId('combine-count');
  count.hidden = !additionalRosters.length;
  count.textContent = additionalRosters.length ? `${additionalRosters.length}개 추가됨` : '';
  const list = byId('combined-rosters');
  list.hidden = !additionalRosters.length;
  list.replaceChildren(...additionalRosters.map(roster => {
    const row = document.createElement('li');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-btn';
    remove.textContent = '제외';
    remove.setAttribute('aria-label', `${roster.name} 원정대 제외`);
    remove.addEventListener('click', () => {
      additionalRosters = additionalRosters.filter(item => item !== roster);
      render();
      combine.querySelector('summary').focus();
      showMessage(`${roster.name} 원정대를 합산에서 제외했습니다.`, false, byId('combine-status'));
    });
    row.append(document.createTextNode(`${roster.name} · ${roster.server}`), remove);
    return row;
  }));
}

function summarizeSlots(slots) {
  const ranks = new Map();
  for (const rank of slots.filter(Boolean)) ranks.set(rank, (ranks.get(rank) ?? 0) + 1);
  return [...ranks].map(([rank, count]) => `${rankLabel(rank)} ×${count}`).join(' · ');
}

const rankIcon = rank => rank > 10 ? gemIcon('성휘', rank - 10) : gemIcon(rank ? '광휘' : '', rank);
const formatGold = amount => `${amount.toLocaleString('ko-KR')} G`;

function renderTargetPurchase() {
  if (!scoreLoadout) return;
  const target = Number(byId('target-rank').value);
  const { slots, gems } = scoreLoadout;
  const ready = slots.filter(rank => rank >= target).length;
  const prices = priceSnapshot?.prices;
  const plans = planTargetPurchase(gems, target).map(plan => ({
    ...plan,
    cost: prices ? plan.quantity * prices[plan.level] : null,
  }));
  if (prices) plans.sort((a, b) => a.cost - b.cost || a.quantity - b.quantity);
  const cheapest = prices ? plans[0] : null;
  const fewest = plans.reduce((best, plan) => !best || plan.quantity < best.quantity ? plan : best, null);
  const ordered = fewest ? [fewest, ...plans.filter(plan => plan !== fewest)] : [];
  byId('target-status').textContent = plans.length
    ? `현재 목표 이상 ${ready}/${SLOT_COUNT}슬롯 · 아래 구매안 중 하나면 목표를 달성해요.`
    : `보유 보석으로 ${SLOT_COUNT}슬롯 모두 ${rankLabel(target)} 이상을 채울 수 있어요.`;
  const rows = ordered.map(plan => {
    const { level, quantity, cost } = plan;
    const row = document.createElement('li');
    const purchase = document.createElement('span');
    purchase.className = 'target-quantity';
    const buy = document.createElement('strong');
    buy.textContent = `${level}레벨 겁화·작열 ×${quantity.toLocaleString('ko-KR')}`;
    purchase.append(buy);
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
    ? `구매안별로 한 레벨씩 비교합니다. ${priceSnapshot.stale ? '마지막 저장 시세' : '레벨별 즉시구매 최저가'} 기준 추정치이며 실제 비용은 매물에 따라 달라질 수 있어요.`
    : priceRequest ? '예상 골드 확인 중…' : '현재 시세를 확인할 수 없어요.';
}

function renderGold() {
  const total = byId('gold-total');
  const breakdown = byId('gold-breakdown');
  const updated = byId('gold-updated');
  breakdown.hidden = !priceSnapshot || !scoreLoadout;
  if (breakdown.hidden) {
    total.textContent = priceRequest ? '시세 확인 중' : '시세 확인 불가';
    updated.textContent = '';
    return;
  }
  const { slots, remaining } = scoreLoadout;
  const { equipped, spare, spareSlots } = valueLoadout(slots, remaining, priceSnapshot.prices);
  total.textContent = formatGold(equipped + spare);
  breakdown.textContent = `장착 ${formatGold(equipped)} · 잔여 ${spareSlots.length}개 ${formatGold(spare)}`;
  const time = new Date(priceSnapshot.checkedAt).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  updated.textContent = ` · ${time} 확인${priceSnapshot.stale ? ' · 마지막 저장본' : ''}`;
}

function refreshGoldPrices() {
  if (priceRequest) return;
  priceRequest = fetch(endpoint.replace(/roster$/, 'gem-prices'), { signal: AbortSignal.timeout(12000) })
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
    });
}

function renderLeftovers(remaining, filled) {
  byId('leftover-gems').hidden = !filled;
  byId('leftover-empty').hidden = Boolean(remaining.length);
  const count = remaining.reduce((sum, item) => sum + item.count, 0);
  byId('leftover-count').textContent = `${count.toLocaleString('ko-KR')}개`;
  byId('leftover-list').replaceChildren(...remaining.map(({ rank, count }) => {
    const item = document.createElement('li');
    item.append(rankIcon(rank), `${rankLabel(rank)} ×${count.toLocaleString('ko-KR')}`);
    return item;
  }));
}

function renderPrimaryScore(roster) {
  if (scoredRoster === roster) return;
  scoredRoster = roster;
  const panel = byId('primary-score');
  panel.hidden = !roster;
  if (!roster) {
    scoreLoadout = null;
    return;
  }

  const gems = roster.characters.flatMap(character => character.gems);
  const { slots, score, floor, nextRank, plans } = planPurchase(gems);
  scoreLoadout = { slots, gems, remaining: remainingGems(gems, slots) };
  const target = byId('target-rank');
  target.selectedIndex = Math.min(target.options.length, nextRank) - 1;
  byId('target-more').open = false;
  renderGold();
  renderTargetPurchase();
  const partial = !roster.rosterKnown || roster.unavailable.length || roster.characters.some(character => character.unknown);
  byId('score-scope').textContent = `${roster.name} 원정대 · 균등 배분${partial ? ' · 확인된 보석 기준' : ''}`;
  byId('score-number').textContent = score.toLocaleString('ko-KR');
  byId('score-slots').textContent = summarizeSlots(slots) || '계산에 반영할 보석이 없습니다.';
  const goal = floor ? `최저 ${rankLabel(floor)} 슬롯 하나를 ${rankLabel(nextRank)}로 올리는 최소 구매량입니다.`
    : '다음 빈 슬롯을 채울 수 있는 구매 옵션입니다.';
  byId('purchase-goal').textContent = plans.length ? goal : '11슬롯을 모두 2성휘로 채울 수 있어요.';
  byId('purchase-options').replaceChildren(...plans.map(plan => {
    const option = document.createElement('li');
    option.className = 'purchase-option';
    const buy = document.createElement('strong');
    buy.textContent = `${plan.level}레벨 겁화·작열·광휘 ×${plan.quantity}`;
    const gain = document.createElement('span');
    gain.className = 'purchase-score';
    gain.textContent = `+${plan.gain}점`;
    const projected = document.createElement('p');
    projected.className = 'score-detail';
    projected.textContent = `구매 후 ${plan.score.toLocaleString('ko-KR')}점 · ${summarizeSlots(plan.slots)}`;
    option.append(buy, gain, projected);
    return option;
  }));
}

function render() {
  renderPrimaryScore(current === demo ? null : current);
  const rosters = current ? [current, ...additionalRosters] : [];
  const characters = rosters.flatMap(roster => roster.characters);
  const primaryCharacters = current?.characters ?? [];
  const primaryGems = primaryCharacters.flatMap(character => character.gems);
  const otherGems = additionalRosters.map(roster => roster.characters.flatMap(character => character.gems));
  const selectedLevel = primaryCharacters.find(character => character.name === current.name)?.itemLevel;
  const peak = peakMode.checked;
  const minimum = Number(peakMinimum.value) || 1;
  const restricted = peak && peakMinimum.value !== '';
  byId('peak-minimum-control').hidden = !peak;
  const baseGems = [...primaryGems, ...entered];
  const gems = [...baseGems, ...otherGems.flat()];
  const { floor, slots, excluded } = calculate(gems, true, peak, minimum);
  const { counts, legacyUsed } = prepareInventory(gems);
  const remaining = remainingGems(gems, slots);
  let baseline;
  if (otherGems.length) {
    const baseSlots = calculate(baseGems, true, peak, minimum).slots;
    baseline = { slots: baseSlots, counts: prepareInventory(baseGems).counts, remaining: remainingGems(baseGems, baseSlots) };
  }
  const changes = baseline ? compareSlots(baseline.slots, slots) : [];
  const slotChanges = new Map(changes.map(change => [change.index, change]));
  const filled = slots.filter(Boolean).length;
  const unknown = characters.reduce((sum, character) => sum + character.unknown, 0);
  const missing = rosters.reduce((sum, roster) => sum + roster.unavailable.length, 0);
  const partialRosters = rosters.filter(roster => !roster.rosterKnown);
  const incomplete = unknown || missing || partialRosters.length;
  const scope = current ? `${current.name} · ${current.server}${selectedLevel ? ` · 아이템 Lv. ${selectedLevel}` : ''}`
    : entered.length ? '직접 입력 · 11슬롯 결과' : '11슬롯 결과';
  byId('scope').textContent = scope
    + (additionalRosters.length ? ` · ${rosters.length}개 원정대 합산` : '')
    + (incomplete ? ' · 일부 확인' : '');
  let title = '검색하면 여기에 표시돼요';
  if (filled && peak) title = `최고 ${rankLabel(slots[0])}`;
  else if (floor) title = `11슬롯 모두 ${rankLabel(floor)} 이상`;
  else if (filled) title = `${filled}슬롯을 채울 수 있어요`;
  else if (current || entered.length) title = restricted
    ? `${rankLabel(minimum)} 이상으로 채울 수 있는 슬롯이 없어요`
    : '집계된 보석으로 채울 수 있는 슬롯이 없어요';
  byId('result-title').textContent = title;
  byId('coverage').firstChild.textContent = `${filled} `;
  byId('slots').replaceChildren(...slots.map((rank, index) => {
    const li = document.createElement('li');
    li.className = `slot ${rank > 10 ? 'high' : rank ? '' : 'empty'}`;
    li.append(rankIcon(rank), document.createTextNode(rankLabel(rank)));
    const change = slotChanges.get(index);
    if (change) {
      li.classList.add(change.to > change.from ? 'contributed' : 'lowered');
      li.title = `${rankLabel(change.from)} → ${rankLabel(change.to)}`;
    }
    return li;
  }));
  const plan = byId('plan');
  plan.hidden = !filled;
  plan.textContent = summarizeSlots(slots);

  const notes = [];
  if (partialRosters.length) notes.push(`${partialRosters.map(roster => roster.name).join(', ')}의 원정대 목록을 확인할 수 없어 각 검색 캐릭터만 반영했습니다.`);
  if (missing) notes.push(`캐릭터 ${missing}명의 정보를 가져오지 못했습니다.`);
  if (unknown) notes.push(`보석 ${unknown}개의 거래 가능 여부 또는 종류를 확인하지 못했습니다.`);
  if (excluded) notes.push(`3레벨까지 합성할 수 없는 1~2레벨 멸화·홍염 ${excluded}개를 제외했습니다.`);
  if (gems.some(gem => gem.adjustment === 'bound8')) notes.push('교환 대상 귀속 광휘 8레벨은 거래 가능 광휘 7레벨로 가정했습니다.');
  if (restricted) notes.push(`최저 장착 등급 ${rankLabel(minimum)} · 충족 ${filled}/${SLOT_COUNT}슬롯. 낮은 등급 보석은 합성 재료로 사용합니다.`);
  if (peak && floor) notes.push(`11슬롯을 채운 구성에서 가장 낮은 보석은 ${rankLabel(floor)}입니다.`);
  else if (peak && filled) notes.push(`보유 보석으로 채울 수 있는 ${filled}슬롯을 확보한 구성입니다.`);
  if (current !== demo) notes.push('각 닉네임의 서버에 있는 원정대 공개 장착 보석을 집계합니다. 미장착 보석은 직접 입력해 합산할 수 있어요.');
  byId('summary').textContent = notes.join(' ');
  byId('summary').hidden = !notes.length;
  renderLeftovers(remaining, filled);
  const contributions = [];
  let previous = baseline;
  let inventory = baseGems;
  otherGems.forEach((group, index) => {
    inventory = [...inventory, ...group];
    const next = index === otherGems.length - 1 ? { slots, counts }
      : { slots: calculate(inventory, true, peak, minimum).slots, counts: prepareInventory(inventory).counts };
    contributions.push({ ranks: addedRanks(previous.counts, next.counts), changes: compareSlots(previous.slots, next.slots) });
    previous = next;
  });
  renderContribution(baseline, { slots, counts, remaining }, changes, contributions);
  renderCombinedRosters();
  const displayed = contributingCharacters(primaryCharacters, legacyUsed);
  byId('breakdown').hidden = !displayed.length;
  byId('totals').textContent = `· ${displayed.length}명 · 반영 보석 ${quantity(displayed.flatMap(character => character.gems))}개`;
  byId('roster-list').replaceChildren(...displayed.map(renderCharacter));
}

function renderCharacter(character) {
  const row = document.createElement('div');
  row.className = 'roster-row';
  const heading = document.createElement('span');
  heading.className = 'roster-character';
  heading.append(document.createTextNode(character.name));
  if (character.itemLevel) {
    const level = document.createElement('small');
    level.textContent = `아이템 Lv. ${character.itemLevel}`;
    heading.append(level);
  }
  const detail = document.createElement('div');
  detail.className = 'roster-gems';
  const groups = new Map();
  for (const gem of character.gems) {
    const original = `${gem.type} ${gem.level}레벨`;
    const conversion = conversionLabel(gem);
    const key = conversion || (transferRank(gem) === 0 ? `${original} (이관 전 합성 재료)` : original);
    const group = groups.get(key) ?? { ...gem, count: 0 };
    group.count += gem.quantity ?? 1;
    groups.set(key, group);
  }
  for (const [key, gem] of groups) {
    const group = document.createElement('span');
    if (conversionLabel(gem)) group.className = 'converted-gem';
    const image = gemIcon(gem.type, gem.level);
    if (image.tagName === 'IMG') image.loading = 'lazy';
    group.append(image, document.createTextNode(`${key} ×${gem.count}`));
    detail.append(group);
  }
  const status = [
    character.excluded ? `거래 불가 제외 ${character.excluded}개` : '',
    character.unknown ? `확인 불가 ${character.unknown}개` : '',
  ].filter(Boolean).join(' · ');
  if (status) detail.append(document.createTextNode(status));
  row.append(heading, detail);
  return row;
}

function setBusy(busy) {
  results.setAttribute('aria-busy', String(busy));
  searchButton.disabled = busy;
  searchButton.textContent = busy ? '조회 중…' : '원정대 검색';
}

async function fetchRoster(name, request) {
  refreshGoldPrices();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(23000)]);
  const response = await fetch(`${endpoint}?${new URLSearchParams({ name, v: '2' })}`, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '검색에 실패했습니다.');
  return data;
}

function lookupError(error) {
  const generic = error instanceof TypeError || error instanceof SyntaxError || error.name === 'TimeoutError';
  return generic ? '조회 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' : error.message;
}

function resetCombinedRosters() {
  activeCombine?.abort();
  activeCombine = undefined;
  additionalRosters = [];
  combine.open = false;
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
    showMessage(`${roster.name} 원정대를 합산했습니다. 위 11슬롯 결과에 반영됐어요.`, false, status);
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
});

function addRow(focus = false) {
  const row = document.createElement('div');
  row.className = 'manual-row';
  const type = document.createElement('select');
  type.setAttribute('aria-label', '보석 종류');
  type.replaceChildren(...types.map(value => new Option(value, value)));
  const level = document.createElement('select');
  level.setAttribute('aria-label', '보석 레벨');
  const preview = document.createElement('span');
  preview.className = 'manual-preview';
  const updatePreview = () => preview.replaceChildren(gemIcon(type.value, Number(level.value)));
  function setLevels(selected = 10) {
    const max = type.value === '성휘' ? 2 : 10;
    level.replaceChildren(...Array.from({ length: max }, (_, index) => new Option(`${index + 1}레벨`, index + 1)));
    level.value = Math.min(max, selected);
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
  render();
});
byId('reset').addEventListener('click', () => {
  entered = [];
  rows.replaceChildren();
  addRow();
  byId('manual-controls').hidden = true;
  render();
});
peakMode.addEventListener('change', render);
for (let rank = 1; rank <= MAX_RANK; rank++) peakMinimum.add(new Option(rankLabel(rank), rank));
peakMinimum.addEventListener('change', render);
byId('target-rank').addEventListener('change', renderTargetPurchase);
renderRecent();
addRow();
render();
