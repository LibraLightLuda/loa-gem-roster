import { cachedProfile } from './profile-cache.mjs';

const base = 'https://lostark.game.onstove.com/Profile/Character/';
export const validName = /^[\p{L}\p{N}]{1,20}$/u;
const clean = value => value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

// GrowthGem is the roster's shared board. Skill tooltips repeat its gems and
// can also contain character-bound gems that aren't available for synthesis.
function sharedBoard(html) {
  const field = /"GrowthGem"\s*:\s*\[/.exec(html);
  if (!field) return null;
  const start = field.index + field[0].length - 1;
  const tokens = /"(?:[^"\\]|\\.)*"|\[|\]/g;
  tokens.lastIndex = start;
  let depth = 0;
  let token;
  while ((token = tokens.exec(html))) {
    if (token[0] === '[') depth++;
    if (token[0] === ']' && --depth === 0) {
      return JSON.parse(html.slice(start, tokens.lastIndex));
    }
  }
  throw new Error('Incomplete GrowthGem');
}

function parseBoard(slots) {
  const gems = [];
  const seen = new Set();
  let excluded = 0;
  let unknown = 0;
  for (const slot of slots) {
    const index = slot?.SlotIndex;
    if (!Number.isInteger(index) || index < 0 || index >= 11 || seen.has(index)) return { unsupported: true };
    seen.add(index);
    if (slot.IsEmpty === true) continue;
    const fields = Object.values(slot.Tooltip ?? {});
    const text = type => fields.filter(field => field?.type === type && typeof field.value === 'string')
      .map(field => clean(field.value)).join(' ');
    const title = text('NameTagBox');
    const trade = text('MultiTextBox');
    const match = title.match(/^(\d+)레벨\s*(광휘|성휘|겁화|작열)의\s*보석(?=\s|\(|$)/);
    const level = slot.Level;
    const type = match?.[2] === '성휘' ? '성휘' : '광휘';
    if (/귀속/.test(title) || /거래\s*불가|귀속/.test(trade) || /(?:캐릭터|원정대)\s*귀속/.test(text('SingleTextBox'))) {
      excluded++;
    } else if (!match || level !== Number(match[1]) || level < 1 || level > 12
      || (level > 10) !== (type === '성휘') || !/거래\s*가능/.test(trade)) {
      unknown++;
    } else {
      gems.push({ type, level });
    }
  }
  return { gems, excluded, unknown, unsupported: false };
}

export function parseProfile(html) {
  if (/최신화된 캐릭터 정보가 존재하지 않습니다/.test(html)) return { awaitingUpdate: true };
  if (/캐릭터 정보가 없습니다\./.test(html)) return null;
  const server = html.match(/class="profile-character-info__server"[^>]*>\s*@([^<]+)/)?.[1].trim();
  const name = html.match(/class="profile-character-info__name"[^>]*>([^<]+)/)?.[1].trim();
  if (!name || !server) throw new Error('프로필 형식 변경');
  const levelText = html.match(/<span>\s*장착 아이템 레벨\s*<\/span>\s*<span>([^]*?)<\/span>/)?.[1] ?? '';
  const itemLevel = clean(levelText).replace(/^Lv\.\s*/, '');

  const roster = html.match(/id="expand-character-list"[\s\S]*?레이어 닫기<\/button>/)?.[0];
  const characters = [];
  for (const group of (roster ?? '').matchAll(/class="profile-character-list__server">@([^<]+)<\/strong>\s*<ul[^>]*>([\s\S]*?)<\/ul>/g)) {
    if (group[1].trim() !== server) continue;
    for (const match of group[2].matchAll(/location\.href='\/Profile\/Character\/([^']+)'/g)) {
      if (validName.test(match[1])) characters.push(match[1]);
    }
  }

  const identity = { name, server, itemLevel: /^\d[\d,]*(?:\.\d+)?$/.test(itemLevel) ? itemLevel : null,
    roster: roster && characters.length ? [...new Set(characters)] : [name],
    rosterKnown: Boolean(roster && characters.length) };
  const board = sharedBoard(html);
  if (board) return { ...identity, shared: true, ...parseBoard(board) };
  if (!html.includes('id="profile-jewel"')) return { ...identity, unsupported: true };

  const tooltips = new Map();
  for (const match of html.matchAll(/^ {4}"([\w]+Gem_\d+)":\s*(\{[\s\S]*?^ {4}\})/gm)) {
    try { tooltips.set(match[1], Object.values(JSON.parse(match[2]))); } catch { /* counted as unverified */ }
  }

  const gems = [];
  let excluded = 0;
  let unknown = 0;
  const slots = [...html.matchAll(/<span id="gem\d+" class="jewel_btn"[^>]*\bdata-item="([\w]+Gem_\d+)"/g)];
  for (const [, id] of slots) {
    const tooltip = tooltips.get(id) ?? [];
    const title = clean(tooltip.find(field => field?.type === 'NameTagBox')?.value ?? '');
    const textByType = type => tooltip.filter(field => field?.type === type && typeof field.value === 'string')
      .map(field => clean(field.value)).join(' ');
    const trade = textByType('MultiTextBox');
    const details = textByType('SingleTextBox');
    const match = title.match(/^(\d+)레벨\s+(겁화|작열|광휘|성휘|멸화|홍염)의 보석(?=\s|\(|$)/);
    const type = match?.[2];
    const level = Number(match?.[1]);
    const markedBound = /귀속/.test(title);
    const bound = markedBound || /(?:캐릭터|원정대)\s*귀속/.test(details);
    const untradable = /거래\s*불가/.test(trade);
    const restorable = type === '광휘' && !markedBound
      && /보석 전문가에게 복원할 수 있|조율 이전의 상태로 되돌립니다/.test(details)
      && !/복원\s*(?:이\s*)?불가/.test(details);
    if (restorable && (bound || untradable)) gems.push({ type, level, adjustment: 'restorable' });
    else if (type === '광휘' && level === 8 && bound) gems.push({ type, level: 7, adjustment: 'bound8' });
    else if (bound || untradable) excluded++;
    else if (match && /거래\s*가능/.test(trade)) gems.push({ type, level });
    else unknown++;
  }

  const unsupported = (slots.length === 0 && /id="gem\d+"/.test(html))
    || !html.includes('class="jewel-effect__wrap"')
    || gems.some(gem => gem.type === '성휘')
    || (gems.length > 0 && gems.every(gem => gem.type === '광휘') && !html.includes('조율된 보석은 보석 프리셋'));
  return { ...identity, gems, excluded, unknown, unsupported };
}

export async function getProfile(name, fetchPage = fetch) {
  const response = await fetchPage(base + encodeURIComponent(name), {
    headers: { Accept: 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(4800),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`전투정보실 HTTP ${response.status}`);
  return parseProfile(await response.text());
}

export async function lookup(name, { db, fetchPage = fetch, loadProfile, deadline = Date.now() + 16000 } = {}) {
  const load = character => getProfile(character, fetchPage);
  const get = loadProfile ?? (db ? character => cachedProfile(db, character, load) : load);
  const selected = await get(name);
  if (!selected) return null;
  if (selected.awaitingUpdate || selected.unsupported) return selected;
  if (selected.shared) {
    const { name, server, itemLevel, gems, excluded, unknown, rosterKnown, roster } = selected;
    return { name, server, rosterKnown, shared: true, members: roster,
      characters: [{ name, itemLevel, gems, excluded, unknown }],
      unavailable: [], updated: new Date().toISOString() };
  }
  const pending = selected.roster.filter(character => character !== selected.name);
  const unavailable = [];
  const all = [selected];
  await Promise.all(Array.from({ length: Math.min(pending.length, 5) }, async () => {
    while (pending.length && Date.now() < deadline) {
      const character = pending.shift();
      try {
        const profile = await get(character);
        if (!profile || profile.server !== selected.server || profile.shared) unavailable.push(character);
        else all.push(profile);
      } catch {
        unavailable.push(character);
      }
    }
  }));
  unavailable.push(...pending);
  if (all.some(profile => profile.unsupported)) return { unsupported: true, name: selected.name };
  return {
    name: selected.name, server: selected.server, rosterKnown: selected.rosterKnown,
    characters: all.map(({ name, itemLevel, gems, excluded, unknown }) => ({ name, itemLevel, gems, excluded, unknown }))
      .sort((first, second) => selected.roster.indexOf(first.name) - selected.roster.indexOf(second.name)),
    unavailable, updated: new Date().toISOString(),
  };
}
