import { gemIcon } from './gem-icon.mjs?v=1.25.0';

const byId = id => document.getElementById(id);
const kinds = { prices: '최저가', hellfire: '겁화', blaze: '작열' };
const marketLevels = [10, 9, 8, 7, 6];
const gold = value => value.toLocaleString('ko-KR') + ' G';
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function text(tag, content) {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
}

function priceRow(snapshot, kind, level, previous, closing) {
  const now = snapshot[kind][level];
  const prev = previous?.[kind]?.[level];
  const row = document.createElement('tr');
  const header = document.createElement('th');
  header.scope = 'row';
  const both = snapshot.hellfire && snapshot.blaze;
  const type = kind !== 'prices' ? kinds[kind] : !both || snapshot.hellfire[level] === snapshot.blaze[level]
    ? '광휘' : snapshot.hellfire[level] < snapshot.blaze[level] ? '겁화' : '작열';
  const label = text('span', level + '레벨');
  label.prepend(gemIcon(type, level));
  if (kind === 'prices' && both) label.append(text('small', type === '광휘' ? '동일가' : type));
  header.append(label);
  const price = text('td', gold(now));
  if (prev) price.append(text('small', (closing ? '마감 ' : '어제 ') + gold(prev)));
  const yesterday = text('td', prev ? gold(prev) : '—');
  yesterday.className = 'market-previous';
  const change = text('td', prev ? '보합' : '—');
  if (prev && now !== prev) {
    const delta = now - prev;
    const percent = Math.abs(delta / prev * 100);
    change.className = delta > 0 ? 'market-up' : 'market-down';
    change.textContent = (delta > 0 ? '▲ ' : '▼ ') + (percent < .01 ? '<0.01' : percent.toFixed(2)) + '%';
    change.append(text('small', (delta > 0 ? '+' : '−') + gold(Math.abs(delta))));
  }
  row.append(header, price, yesterday, change);
  return row;
}

function drawCraft(prices) {
  const cost = level => prices[level] * 3 ** (10 - level);
  let best = 10;
  for (const level of marketLevels) if (cost(level) < cost(best)) best = level;
  const saving = prices[10] - cost(best);
  const box = byId('market-craft');
  box.replaceChildren(text('h3', '10광휘 1개 기준 · 구매와 합성 비교'));
  const result = text('p', saving ? `${best}레벨 × ${(3 ** (10 - best)).toLocaleString('ko-KR')}개 합성` : '10레벨 1개 바로 구매');
  result.append(text('strong', gold(cost(best))));
  const advice = text('p', saving
    ? `10레벨 구매보다 ${gold(saving)} 절약`
    : '6~9레벨 합성 비용이 직접 구매가 이상이에요.');
  advice.className = 'craft-advice';
  box.append(result, advice);
  const table = document.createElement('table');
  table.className = 'market-table craft-table';
  const header = table.createTHead().insertRow();
  for (const label of ['구매 보석', '10레벨 1개 비용', '직구매 대비']) {
    const th = text('th', label);
    th.scope = 'col';
    header.append(th);
  }
  const body = table.createTBody();
  for (const level of marketLevels) {
    const row = body.insertRow();
    const label = text('th', `${level}레벨 × ${3 ** (10 - level)}개`);
    label.scope = 'row';
    const total = cost(level);
    const change = total - prices[10];
    const difference = text('td', level === 10 ? '기준가' : change === 0 ? '동일' : (change > 0 ? '+' : '−') + gold(Math.abs(change)));
    difference.className = change < 0 ? 'market-down' : change > 0 ? 'market-up' : '';
    if (change) difference.append(text('small', change < 0 ? '합성 이득' : '직접 구매 이득'));
    row.append(label, text('td', gold(total)), difference);
    if (level === best) {
      row.className = 'craft-best';
      label.append(text('small', '최저 비용'));
    }
  }
  box.append(table, text('small', '6~10레벨 같은 레벨 보석을 구매하는 기준이에요. 표시 최저가로 필요한 수량을 모두 살 수 있다고 가정합니다.'));
}

export function setupMarket(refresh, state) {
  let kind = 'prices';
  let ascending = false;
  let active = false;
  let timer;
  function draw() {
    if (!active) return;
    const { snapshot, pending } = state();
    const status = byId('market-status');
    byId('market-retry').hidden = pending || (!!snapshot && !snapshot.stale);
    byId('market-result').hidden = byId('save-market').hidden = !snapshot;
    if (!snapshot) {
      status.textContent = pending ? '시세를 불러오고 있어요.' : '시세를 불러오지 못했어요.';
      return;
    }
    const radiant = snapshot.kind === 'radiant';
    const legacy = !radiant && snapshot.hellfire && snapshot.blaze;
    status.textContent = legacy ? '광휘 시세 수집 대기 중 · 이관 전 겁화·작열 가격을 표시합니다.'
      : snapshot.stale ? '갱신이 지연되어 마지막 저장 시세를 표시해요.' : '';
    byId('market-basis').textContent = legacy ? '합성 비용은 이관 전 가격 기준 추정치입니다.' : '광휘 보석 레벨별 최저가';
    byId('market-types').hidden = radiant;
    const selected = snapshot[kind] ? kind : 'prices';
    for (const button of byId('market-types').children) {
      button.disabled = !snapshot[button.dataset.kind];
      button.setAttribute('aria-pressed', button.dataset.kind === selected);
    }
    byId('market-kind').textContent = radiant ? '광휘' : kinds[selected];
    byId('market-time').textContent = `${clock.format(snapshot.checkedAt)} 기준 (한국 시간) · 15분마다 갱신`;
    const levels = ascending ? [...marketLevels].reverse() : marketLevels;
    const closing = !snapshot.yesterday && marketLevels.some(level => snapshot.previousClose?.[selected]?.[level] > 0);
    const previous = snapshot.yesterday ?? snapshot.previousClose;
    byId('market-previous-title').textContent = closing ? '전일 마감가' : '전날 같은 시각';
    byId('market-rows').replaceChildren(...levels.map(level => priceRow(snapshot, selected, level, previous, closing)));
    const start = snapshot.firstAt + 86400000;
    byId('market-history').textContent = snapshot.yesterday
      ? `${clock.format(snapshot.yesterday.checkedAt)}에 저장한 가격과 비교했어요. (전날 동일 15분 구간)`
      : closing ? '전일 마감가(전날 마지막 수집 최저가) 기준 · 전날 동시간 기록이 쌓이면 자동 전환돼요.'
      : snapshot.firstAt && start > snapshot.checkedAt
        ? `전일 대비는 ${clock.format(start)}부터 같은 시각의 기록이 있을 때 표시돼요.`
        : '전날 같은 시각에 저장된 가격이 없어 등락을 표시할 수 없어요.';
    drawCraft(snapshot[selected]);
  }
  function update() {
    clearTimeout(timer);
    if (!active || document.hidden) return;
    refresh();
    draw();
    schedule();
  }
  function schedule() {
    const interval = 15 * 60000;
    const next = Math.floor((Date.now() - 90000) / interval + 1) * interval + 90000;
    timer = setTimeout(() => {
      refresh(true);
      schedule();
    }, Math.max(1000, next - Date.now()));
  }
  byId('market-types').addEventListener('click', event => {
    if (!event.target.dataset.kind) return;
    kind = event.target.dataset.kind;
    draw();
  });
  byId('market-sort').addEventListener('click', event => {
    ascending = !ascending;
    event.currentTarget.textContent = ascending ? '낮은 순 ↑' : '높은 순 ↓';
    draw();
  });
  byId('market-retry').addEventListener('click', update);
  document.addEventListener('visibilitychange', update);
  return { draw, activate(show) { active = show; update(); } };
}
