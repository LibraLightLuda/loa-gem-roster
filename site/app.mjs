import { calculate, rankLabel, SLOT_COUNT } from './calculator.mjs?v=1.2.0';

const byId = id => document.getElementById(id);
const nameInput = byId('name');
const message = byId('message');
const search = byId('search');
const searchButton = search.querySelector('button');
const results = byId('results');
const peakMode = byId('peak-mode');
const manual = byId('manual');
const rows = byId('rows');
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
let entered = [];
let activeLookup;
const quantity = gems => gems.reduce((total, gem) => total + (gem.quantity ?? 1), 0);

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

function showMessage(text = '', problem = false) {
  message.textContent = text;
  message.hidden = !text;
  message.classList.toggle('problem', problem);
}

function render() {
  const characters = current?.characters ?? [];
  const equipped = characters.flatMap(character => character.gems);
  const peak = peakMode.checked;
  const { floor, slots, excluded } = calculate([...equipped, ...entered], true, peak);
  const filled = slots.filter(Boolean).length;
  const unknown = characters.reduce((sum, character) => sum + character.unknown, 0);
  const missing = current?.unavailable?.length ?? 0;
  const incomplete = unknown || missing || (current && !current.rosterKnown);
  byId('scope').textContent = current ? `${current.name} · ${current.server}${incomplete ? ' · 일부 확인' : ''}`
    : entered.length ? '직접 입력 · 11슬롯 결과' : '11슬롯 결과';
  let title = '검색하면 여기에 표시돼요';
  if (filled && peak) title = `최고 ${rankLabel(slots[0])}`;
  else if (floor) title = `11슬롯 모두 ${rankLabel(floor)} 이상`;
  else if (filled) title = `${filled}슬롯을 채울 수 있어요`;
  else if (current || entered.length) title = '집계된 보석으로 채울 수 있는 슬롯이 없어요';
  byId('result-title').textContent = title;
  byId('coverage').firstChild.textContent = `${filled} `;
  byId('slots').replaceChildren(...slots.map(rank => {
    const li = document.createElement('li');
    li.className = `slot ${rank > 10 ? 'high' : rank ? '' : 'empty'}`;
    const image = rank > 10 ? gemIcon('성휘', rank - 10) : gemIcon(rank ? '광휘' : '', rank);
    li.append(image, document.createTextNode(rankLabel(rank)));
    return li;
  }));
  const plan = byId('plan');
  const ranks = new Map();
  for (const rank of slots.filter(Boolean)) ranks.set(rank, (ranks.get(rank) ?? 0) + 1);
  plan.hidden = !filled;
  plan.textContent = [...ranks].map(([rank, count]) => `${rankLabel(rank)} ×${count}`).join(' · ');

  const notes = [];
  if (current && !current.rosterKnown) notes.push('공개 원정대 목록을 확인할 수 없어 검색한 캐릭터만 합산했습니다.');
  if (missing) notes.push(`캐릭터 ${missing}명의 정보를 가져오지 못했습니다.`);
  if (unknown) notes.push(`보석 ${unknown}개의 거래 가능 여부 또는 종류를 확인하지 못했습니다.`);
  if (excluded) notes.push(`3레벨까지 합성할 수 없는 1~2레벨 멸화·홍염 ${excluded}개를 제외했습니다.`);
  if (peak && floor) notes.push(`11슬롯을 채운 구성에서 가장 낮은 보석은 ${rankLabel(floor)}입니다.`);
  else if (peak && filled) notes.push(`보유 보석으로 채울 수 있는 ${filled}슬롯을 확보한 구성입니다.`);
  if (current !== demo) notes.push('자동 집계 범위는 같은 서버의 공개 장착 보석입니다. 미장착 보석은 직접 입력해 합산할 수 있어요.');
  byId('summary').textContent = notes.join(' ');
  byId('summary').hidden = !notes.length;
  byId('breakdown').hidden = !characters.length;
  byId('totals').textContent = `· ${characters.length}명 · 거래 가능 ${quantity(equipped)}개`;
  byId('roster-list').replaceChildren(...[...characters, ...(current?.unavailable ?? []).map(name => ({ name }))].map(character => {
    const row = document.createElement('div');
    row.className = 'roster-row';
    const heading = document.createElement('span');
    heading.textContent = character.name;
    const detail = document.createElement('div');
    detail.className = 'roster-gems';
    const groups = new Map();
    for (const gem of character.gems ?? []) {
      const key = `${gem.type} ${gem.level}레벨`;
      const group = groups.get(key) ?? { ...gem, count: 0 };
      group.count += gem.quantity ?? 1;
      groups.set(key, group);
    }
    for (const [key, gem] of groups) {
      const group = document.createElement('span');
      const image = gemIcon(gem.type, gem.level);
      if (image.tagName === 'IMG') image.loading = 'lazy';
      group.append(image, document.createTextNode(`${key} ×${gem.count}`));
      detail.append(group);
    }
    const status = character.gems ? [
      !groups.size ? '거래 가능 0개' : '',
      character.excluded ? `거래 불가 ${character.excluded}개` : '',
      character.unknown ? `확인 불가 ${character.unknown}개` : '',
    ].filter(Boolean).join(' · ') : '조회 실패';
    if (status) detail.append(document.createTextNode(status));
    row.append(heading, detail);
    return row;
  }));
}

function setBusy(busy) {
  results.setAttribute('aria-busy', String(busy));
  searchButton.disabled = busy;
  searchButton.textContent = busy ? '조회 중…' : '원정대 검색';
}

search.addEventListener('submit', async event => {
  event.preventDefault();
  const name = nameInput.value.trim().normalize('NFC');
  if (!/^[\p{L}\p{N}]{1,20}$/u.test(name)) {
    showMessage('닉네임을 한글, 영문 또는 숫자로 입력해 주세요.', true);
    return;
  }
  activeLookup?.abort();
  const request = new AbortController();
  activeLookup = request;
  current = null;
  render();
  setBusy(true);
  showMessage(`${name}의 원정대와 장착 보석을 조회하는 중입니다.`);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(23000)]);
  try {
    const response = await fetch(`${endpoint}?${new URLSearchParams({ name })}`, { signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '검색에 실패했습니다.');
    if (request.signal.aborted) return;
    current = data;
    render();
    showMessage();
  } catch (error) {
    if (!request.signal.aborted) {
      const generic = error instanceof TypeError || error instanceof SyntaxError || error.name === 'TimeoutError';
      showMessage(generic ? '조회 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' : error.message, true);
    }
  } finally {
    if (activeLookup === request) setBusy(false);
  }
});

byId('demo').addEventListener('click', () => {
  activeLookup?.abort();
  setBusy(false);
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
addRow();
render();
