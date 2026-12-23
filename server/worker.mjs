import { lookup, validName } from './profile.mjs';
import { visits } from './visits.mjs';
import { gemPrices } from './gem-prices.mjs';

const pagesOrigin = 'https://libralightluda.github.io';

export default {
  async fetch(request, env, context, allowedOrigin = pagesOrigin) {
    const url = new URL(request.url);
    const headers = { 'Access-Control-Allow-Origin': allowedOrigin, 'X-Content-Type-Options': 'nosniff' };
    const error = (message, status) => Response.json({ error: message }, { status, headers });
    if (url.pathname === '/') return Response.redirect(`${pagesOrigin}/loa-gem-roster/`, 302);
    if (url.pathname === '/api/visits') return visits(request, env?.DB, allowedOrigin, headers);
    if (url.pathname === '/api/gem-prices') {
      if (request.method !== 'GET') return error('GET으로 조회해 주세요.', 405);
      try {
        const prices = await gemPrices(env.DB, { scheduled: true });
        if (prices) return Response.json(prices, { headers: { ...headers, 'Cache-Control': 'no-store' } });
      } catch (cause) {
        console.error('Gem price cache unavailable', cause instanceof Error ? cause.message : 'unknown');
      }
      return error('보석 시세를 불러오지 못했습니다.', 503);
    }
    if (url.pathname !== '/api/roster') return error('요청 경로를 찾을 수 없습니다.', 404);
    if (request.method !== 'GET') return error('GET으로 조회해 주세요.', 405);
    const name = (url.searchParams.get('name') ?? '').trim().normalize('NFC');
    if (!validName.test(name)) return error('한글, 영문 또는 숫자로 닉네임을 입력해 주세요.', 400);
    try {
      const loadProfile = env.PROFILE_SERVICE ? async character => {
        const profileUrl = new URL('https://profile.internal/');
        profileUrl.searchParams.set('name', character);
        const result = await env.PROFILE_SERVICE.fetch(profileUrl.href);
        if (!result.ok) throw new Error(`Character service HTTP ${result.status}`);
        return result.json();
      } : undefined;
      const roster = await lookup(name, { db: env.DB, loadProfile });
      if (!roster) return error('캐릭터를 찾을 수 없습니다. 닉네임을 확인해 주세요.', 404);
      if (roster.awaitingUpdate) return error('공식 전투정보실에 아직 최신 캐릭터 정보가 없습니다. 같은 원정대에서 정보가 갱신된 다른 캐릭터로 검색하거나 잠시 후 다시 시도해 주세요.', 409);
      if (roster.unsupported) return error('전투정보실의 보석 슬롯을 확인할 수 없습니다. 보석 직접 입력으로 계산해 주세요.', 503);
      return Response.json(roster, {
        headers: { ...headers, 'Cache-Control': 'no-store' },
      });
    } catch (cause) {
      console.error('Lost Ark public profile request failed', cause instanceof Error ? cause.message : 'unknown');
      return error('공식 전투정보실에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.', 502);
    }
  },
};
