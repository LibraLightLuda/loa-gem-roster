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
    const cache = globalThis.caches?.default;
    url.search = new URLSearchParams({ name, v: '2' }).toString();
    const hit = await cache?.match(url.href).catch(() => undefined);
    if (hit) return hit;

    try {
      const roster = await lookup(name);
      if (!roster) return error('캐릭터를 찾을 수 없습니다. 닉네임을 확인해 주세요.', 404);
      if (roster.unsupported) return error('전투정보실 보석 형식이 바뀌었거나 보석 공유가 감지되었습니다. 중복 합산을 막기 위해 자동 계산을 잠시 멈췄습니다. 직접 입력으로 계산할 수 있습니다.', 503);
      const complete = roster.rosterKnown && roster.unavailable.length === 0;
      const response = Response.json(roster, {
        headers: { ...headers, 'Cache-Control': complete ? 'public, max-age=120' : 'no-store' },
      });
      if (cache && complete) context.waitUntil(cache.put(url.href, response.clone()).catch(() => {}));
      return response;
    } catch (cause) {
      console.error('Lost Ark public profile request failed', cause instanceof Error ? cause.message : 'unknown');
      return error('공식 전투정보실에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.', 502);
    }
  },
};
