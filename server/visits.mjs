const hour = 60 * 60 * 1000;
const koreaDay = time => new Date(time + 9 * hour).toISOString().slice(0, 10);
const visitToken = /^(\d{4}-\d{2}-\d{2}):([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;
const browserToken = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function uniqueCounts(db, day, token) {
  const totals = db.prepare(`SELECT
    (SELECT COUNT(*) FROM visit_browsers WHERE last_day = ?) AS today,
    COUNT(*) AS total FROM visit_browsers`).bind(day);
  if (!token) return totals.first();

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const write = db.prepare(`INSERT INTO visit_browsers (token_hash, last_day) VALUES (?, ?)
    ON CONFLICT(token_hash) DO UPDATE SET last_day = excluded.last_day
    WHERE visit_browsers.last_day < excluded.last_day`).bind(hash, day);
  const [, result] = await db.batch([write, totals]);
  return result.results[0];
}

export async function visits(request, db, pagesOrigin, headers, now = Date.now()) {
  const respond = (body, status = 200) => Response.json(body, {
    status, headers: { ...headers, 'Cache-Control': 'no-store' },
  });
  if (request.method !== 'GET' && request.method !== 'POST') return respond({ error: '지원하지 않는 요청입니다.' }, 405);

  const day = koreaDay(now);
  const url = new URL(request.url);
  const unique = url.searchParams.get('v') === '2';
  let token;
  if (request.method === 'POST') {
    const origin = request.headers.get('Origin');
    if (origin !== pagesOrigin && origin !== url.origin) return respond({ error: '허용하지 않는 출처입니다.' }, 403);
    // The previous front end prefixes the UUID with the date.
    const reader = request.body?.getReader();
    const bytes = new Uint8Array(unique ? 36 : 47);
    let length = 0;
    while (reader) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        return respond({ error: '잘못된 방문 정보입니다.' }, 400);
      }
      bytes.set(value, length);
      length += value.length;
    }
    const match = (unique ? browserToken : visitToken).exec(new TextDecoder().decode(bytes.subarray(0, length)));
    if (length !== bytes.length || !match) return respond({ error: '잘못된 방문 정보입니다.' }, 400);
    if (!unique && match[1] !== day) return respond({ day }, 409);
    token = unique ? match[0] : match[2];
  }

  try {
    if (unique) return respond({ day, ...await uniqueCounts(db, day, token) });
    const totals = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN day = ? THEN visits ELSE 0 END), 0) AS today,
      COALESCE(SUM(visits), 0) AS total FROM visit_days`).bind(day);
    if (!token) return respond({ day, ...await totals.first() });

    // D1 batch transactions keep the count and the duplicate check atomic.
    const statements = [
      db.prepare(`INSERT INTO visit_days (day, visits)
        SELECT ?, 1 WHERE NOT EXISTS (SELECT 1 FROM visit_keys WHERE day = ? AND token = ?)
        ON CONFLICT(day) DO UPDATE SET visits = visits + 1`).bind(day, day, token),
      db.prepare('INSERT OR IGNORE INTO visit_keys (day, token) VALUES (?, ?)').bind(day, token),
      db.prepare('DELETE FROM visit_keys WHERE day < ?').bind(koreaDay(now - 24 * hour)),
      totals,
    ];
    const results = await db.batch(statements);
    return respond({ day, ...results[3].results[0] });
  } catch (cause) {
    console.error('Visitor counter data unavailable', cause instanceof Error ? cause.message : 'unknown');
    return respond({ error: '방문자 통계를 불러오지 못했습니다.' }, 503);
  }
}
