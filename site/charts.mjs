import { formatTens, gemTypes, inventoryStats, levelName } from './inventory.mjs?v=1.25.0';
import { gemIcon } from './gem-icon.mjs?v=1.25.0';
import { trustLine } from './mail-trust.mjs?v=1.25.0';

const number = value => value.toLocaleString('ko-KR');
const palette = ['#b6a4ff', '#6cd3ff', '#ffbf75', '#f58dac', '#7b94ff', '#da95ff', '#96cdc5', '#aec2dc', '#dfda8a', '#e59777', '#ad90c6', '#a5abbf'];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function setupMode(select, render) {
  select.add(new Option('원본 전체', 'all'));
  select.add(new Option('광휘 환산', 'converted'));
  for (const type of gemTypes) select.add(new Option(`${type}만${['광휘', '성휘'].includes(type) ? '' : ' (이관 전)'}`, type));
  select.addEventListener('change', render);
}

function levelKeys(...stats) {
  return [...new Set(stats.flatMap(data => [...data.levels.keys()]))].sort((a, b) => b - a);
}

function note(stats, mode, snapshot, pending) {
  const parts = [];
  if (snapshot) {
    const time = new Date(snapshot.checkedAt).toLocaleString('ko-KR', {
      timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    parts.push(`10광휘 1개당 ${number(snapshot.prices[10])} G · ${time} ${snapshot.stale ? '저장 시세' : '시세'}`);
    parts.push('우편 신뢰도는 1 G당 1로 추정하며 실제 소모량은 시세에 따라 달라질 수 있어요.');
    if (snapshot.hellfire) parts.push('이관 전 겁화·작열 가격 기준 추정치');
  } else parts.push(pending ? '시세 확인 중' : '시세 확인 불가');
  if (stats.some(data => data.bound)) parts.push('귀속 광휘 8레벨은 이관·시세 계산 시 7레벨로 환산');
  if (stats.some(data => data.excluded)) parts.push('합성 후 남은 1~2레벨 멸화·홍염은 환산 수량과 골드에서 제외');
  if (mode === 'converted') parts.push('레벨 분포는 이관 직후 기준');
  return element('p', 'chart-note score-detail', parts.join(' · '));
}

function bar(value, max, side = '') {
  const track = element('span', 'bar-track ' + side);
  track.setAttribute('aria-hidden', 'true');
  const fill = element('i');
  fill.style.width = `${max ? value / max * 100 : 0}%`;
  track.append(fill);
  return track;
}

function composition(stats, mode) {
  const chart = element('div', 'composition');
  const ring = element('div', 'donut');
  const center = element('div');
  center.append(element('small', '', '보석 수'), element('strong', '', `${number(stats.total)}개`));
  ring.append(center);
  const parts = mode === 'all'
    ? gemTypes.filter(type => stats.types.has(type)).map(type => [type, stats.types.get(type)])
    : levelKeys(stats).map(rank => [levelName(rank, mode), stats.levels.get(rank)]);
  const legend = element('ul', 'chart-legend');
  let sum = 0;
  const stops = parts.map(([name, count], index) => {
    const color = palette[index];
    const start = sum / stats.total * 100;
    sum += count;
    const row = element('li');
    row.style.setProperty('--slice', color);
    const label = element('span', 'legend-label', name);
    if (mode === 'all') label.prepend(gemIcon(name, name === '성휘' ? 12 : 10));
    row.append(label, element('b', '', `${number(count)}개`),
      element('small', '', `${Number((100 * count / stats.total).toFixed(1))}%`));
    legend.append(row);
    return `${color} ${start}% ${sum / stats.total * 100}%`;
  });
  ring.style.background = `conic-gradient(${stops.join(', ')})`;
  chart.append(ring, legend);
  return chart;
}

export function drawInventory(target, gems, mode, snapshot, pending) {
  const stats = inventoryStats(gems, mode, snapshot?.prices);
  const value = element('div', 'inventory-value');
  const equivalent = element('div', 'ten-total');
  equivalent.append(gemIcon('광휘', 10), '10광휘 환산', element('strong', '', `${formatTens(stats.units)}개`));
  const prices = element('div', 'inventory-prices');
  prices.append(element('strong', 'ten-gold', stats.gold === null ? '—' : `${number(stats.gold)} G`));
  if (stats.gold !== null) prices.append(trustLine(stats.gold));
  value.append(equivalent, prices);
  target.replaceChildren(value, note([stats], mode, snapshot, pending));
  if (!stats.total) {
    target.append(element('p', 'score-detail', '선택한 기준에 해당하는 보석이 없어요.'));
    return;
  }
  const body = element('div', 'inventory-body');
  const overview = element('div');
  overview.append(element('h3', '', mode === 'all' ? '종류별 비중' : '레벨별 비중'), composition(stats, mode));
  const levels = element('div', 'inventory-levels');
  levels.append(element('h3', '', '레벨별 수량'));
  const max = Math.max(...stats.levels.values());
  for (const rank of levelKeys(stats)) {
    const row = element('div', 'single-bar');
    const count = stats.levels.get(rank);
    row.append(element('span', '', levelName(rank, mode)), bar(count, max), element('b', '', `${number(count)}개`));
    levels.append(row);
  }
  body.append(overview, levels);
  target.append(body);
}

function duelRow(label, a, b, max, unit = '개', format = number) {
  const row = element('div', 'duel-row');
  const known = a !== null && b !== null;
  const leader = a > b ? 'A' : 'B';
  const difference = known && a !== b ? `${leader} +${format(Math.abs(a - b))}${unit}` : known ? '동일' : '시세 미확인';
  const middle = element('div', 'duel-label');
  const title = element('b', '', label);
  if (gemTypes.includes(label)) title.prepend(gemIcon(label, label === '성휘' ? 12 : 10));
  middle.append(title, element('small', a === b ? '' : 'side-' + leader.toLowerCase(), difference));
  for (const [side, value] of [['a', a], ['b', b]]) {
    if (side === 'b') row.append(middle);
    const cell = element('div', 'duel-cell');
    const text = element('strong', '', known ? `${format(value)}${unit}` : '—');
    text.append(element('span', 'sr-only', ` (${side.toUpperCase()})`));
    cell.append(text, bar(value, max, 'side-' + side));
    row.append(cell);
  }
  return row;
}

function rosterCaption(roster, side) {
  const caption = element('div', 'roster-caption side-' + side);
  const info = [roster.server];
  if (roster.shared) info.push('원정대 공용');
  if (!roster.rosterKnown) info.push('검색 캐릭터만');
  if (roster.unavailable.length) info.push(`${roster.unavailable.length}명 조회 실패`);
  const unknown = roster.characters.reduce((sum, character) => sum + character.unknown, 0);
  if (unknown) info.push(`미확인 ${unknown}개 제외`);
  caption.append(element('strong', '', `${side.toUpperCase()}  ${roster.name}`), element('small', '', info.join(' · ')));
  return caption;
}

export function drawComparison(target, rosters, mode, snapshot, pending) {
  const [a, b] = rosters.map(roster => inventoryStats(roster.characters.flatMap(character => character.gems), mode, snapshot?.prices));
  const heading = element('div', 'duel-heading');
  heading.append(rosterCaption(rosters[0], 'a'), element('b', '', 'VS'), rosterCaption(rosters[1], 'b'));
  const close = a.units !== b.units && formatTens(a.units) === formatTens(b.units);
  const equivalent = duelRow('10광휘 환산', a.units, b.units, Math.max(a.units, b.units), '개',
    units => formatTens(units, close));
  equivalent.classList.add('ten-row');
  equivalent.querySelector('.duel-label').prepend(gemIcon('광휘', 10));
  const gold = duelRow('환산 골드', a.gold, b.gold, Math.max(a.gold, b.gold), ' G');
  gold.classList.add('gold-row');
  if (snapshot) {
    const cells = gold.querySelectorAll('.duel-cell');
    cells[0].append(trustLine(a.gold));
    cells[1].append(trustLine(b.gold));
  }
  target.replaceChildren(heading, equivalent, gold,
    note([a, b], mode, snapshot, pending));
  if (!a.total && !b.total) {
    target.append(element('p', 'score-detail', '두 원정대 모두 선택한 기준에 해당하는 보석이 없어요.'));
    return;
  }
  target.append(element('h3', '', '보석 분포'), duelRow('보석 수', a.total, b.total, Math.max(a.total, b.total)));
  if (mode === 'all') {
    const max = Math.max(...a.types.values(), ...b.types.values());
    for (const type of gemTypes) {
      if (a.types.has(type) || b.types.has(type)) target.append(duelRow(type, a.types.get(type) ?? 0, b.types.get(type) ?? 0, max));
    }
  }
  const max = Math.max(...a.levels.values(), ...b.levels.values());
  target.append(element('h3', '', '레벨별 수량'));
  for (const rank of levelKeys(a, b)) {
    target.append(duelRow(levelName(rank, mode), a.levels.get(rank) ?? 0, b.levels.get(rank) ?? 0, max));
  }
}
