import { gemIcon } from './gem-icon.mjs?v=1.18.0';

const byId = id => document.getElementById(id);
const kinds = { prices: '최저가', hellfire: '겁화', blaze: '작열' };
const gold = value => value.toLocaleString('ko-KR') + ' G';
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function text(tag, content) {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
}

function priceRow(snapshot, kind, level) {
  const now = snapshot[kind][level];
  const prev = snapshot.yesterday?.[kind]?.[level];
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
  if (prev) price.append(text('small', '어제 ' + gold(prev)));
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
  for (let level = 9; level >= 1; level--) if (cost(level) < cost(best)) best = level;
  const saving = prices[10] - cost(best);
  const box = byId('market-craft');
  box.replaceChildren(text('h3', '10광휘 1개 기준 · 구매와 합성 비교'));
  const result = text('p', saving ? `${best}레벨 × ${(3 ** (10 - best)).toLocaleString('ko-KR')}개 합성` : '10레벨 1개 바로 구매');
  result.append(text('strong', gold(cost(best))));
  box.append(result, text('small', saving
    ? `10레벨 구매보다 ${gold(saving)} 절약 · 같은 레벨로만 합성한 예상가로 매물 수량에 따라 달라져요.`
    : '현재 최저가 기준으로 하위 보석을 합성해도 더 저렴해지지 않아요.'));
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
    status.textContent = snapshot.stale ? '갱신이 지연되어 마지막 저장 시세를 표시해요.' : '';
    const selected = snapshot[kind] ? kind : 'prices';
    for (const button of byId('market-types').children) {
      button.disabled = !snapshot[button.dataset.kind];
      button.setAttribute('aria-pressed', button.dataset.kind === selected);
    }
    byId('market-kind').textContent = kinds[selected];
    byId('market-time').textContent = `${clock.format(snapshot.checkedAt)} 기준 (한국 시간) · 1분마다 갱신`;
    const levels = Array.from({ length: 10 }, (_, index) => ascending ? index + 1 : 10 - index);
    byId('market-rows').replaceChildren(...levels.map(level => priceRow(snapshot, selected, level)));
    const start = snapshot.firstAt + 86400000;
    byId('market-history').textContent = snapshot.yesterday
      ? `${clock.format(snapshot.yesterday.checkedAt)}에 저장한 가격과 비교했어요.`
      : snapshot.firstAt && start > snapshot.checkedAt
        ? `전일 대비는 ${clock.format(start)}부터 같은 시각의 기록이 있을 때 표시돼요.`
        : '전날 같은 시각에 저장된 가격이 없어 등락을 표시할 수 없어요.';
    drawCraft(snapshot[selected]);
  }
  function update() {
    clearInterval(timer);
    if (!active || document.hidden) return;
    refresh();
    draw();
    timer = setInterval(refresh, 60000);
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
