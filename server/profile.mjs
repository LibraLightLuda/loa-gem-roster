import { cachedProfile } from './profile-cache.mjs';

const base = 'https://lostark.game.onstove.com/Profile/Character/';
export const validName = /^[\p{L}\p{N}]{1,20}$/u;
const clean = value => value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

export function parseProfile(html) {
  if (/캐릭터 정보가 없습니다\./.test(html)) return null;
  const server = html.match(/class="profile-character-info__server"[^>]*>\s*@([^<]+)/)?.[1].trim();
  const name = html.match(/class="profile-character-info__name"[^>]*>([^<]+)/)?.[1].trim();
  if (!name || !server || !html.includes('id="profile-jewel"')) throw new Error('프로필 형식 변경');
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
  return { name, server, itemLevel: /^\d[\d,]*(?:\.\d+)?$/.test(itemLevel) ? itemLevel : null,
    roster: roster && characters.length ? [...new Set(characters)] : [name],
    rosterKnown: Boolean(roster && characters.length), gems, excluded, unknown, unsupported };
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
  const pending = selected.roster.filter(character => character !== selected.name);
  const unavailable = [];
  const all = [selected];
  await Promise.all(Array.from({ length: Math.min(pending.length, 5) }, async () => {
    while (pending.length && Date.now() < deadline) {
      const character = pending.shift();
      try {
        const profile = await get(character);
        if (!profile || profile.server !== selected.server) unavailable.push(character);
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
