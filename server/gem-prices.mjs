const source = 'https://loawidget.com/market';
const minute = 60000;
const intervalMinutes = 15;
const interval = intervalMinutes * minute;

export function parseGemPrices(html) {
  return parseQuotes(html).prices;
}

function parseQuotes(html) {
  const levels = Array.from({ length: 11 }, () => new Map());
  const closing = Array.from({ length: 11 }, () => new Map());
  // The market now embeds the visible gem quotes in the page's serialized data.
  const quotes = html.replaceAll('\\"', '"').match(/"gemPrices":\{"quotes":(\[[^\]]*\])/);
  if (quotes) {
    for (const { key, icon, buyPrice, previousPrice } of JSON.parse(quotes[1])) {
      const iconNumber = Number(icon?.match(/\/use_13_(4[6-9]|5[0-5])\.png(?:\?|$)/)?.[1]);
      const match = iconNumber ? [key, 'radiant', iconNumber - 45] : /^gem:(radiant|hellfire|blaze)-(10|[1-9])$/.exec(key);
      if (!match || !Number.isSafeInteger(buyPrice) || buyPrice <= 0) continue;
      const [, type, level] = match;
      levels[Number(level)].set(type, buyPrice);
      // The public market defines previousPrice as the previous day's last collected quote.
      if (Number.isSafeInteger(previousPrice) && previousPrice > 0) {
        closing[Number(level)].set(type, previousPrice);
      }
    }
    if (levels.some(level => level.has('radiant'))) return radiantQuotes(levels, closing);
    const result = quoteSet(levels);
    result.previousClose = {
      prices: closing.map((prices, index) => index && prices.size === 2 ? Math.min(...prices.values()) : null),
      hellfire: closing.map(prices => prices.get('hellfire') ?? null),
      blaze: closing.map(prices => prices.get('blaze') ?? null),
    };
    return result;
  }
  const rows = html.matchAll(/<button\b[^>]*\btitle="(10|[1-9])레벨 (광휘|겁화|작열)의 보석 일별 시세 차트 펼치기"[^>]*>([\s\S]*?)<\/button>/g);
  for (const [, level, name, row] of rows) {
    const type = name === '광휘' ? 'radiant' : name === '겁화' ? 'hellfire' : 'blaze';
    const match = row.match(/title="현재 즉시구매 최저가">([\d,]+)/);
    const price = Number(match?.[1].replaceAll(',', ''));
    if (Number.isSafeInteger(price) && price > 0) {
      const prices = levels[Number(level)];
      prices.set(type, Math.min(price, prices.get(type) ?? Infinity));
    }
  }
  return levels.some(level => level.has('radiant')) ? radiantQuotes(levels, closing) : quoteSet(levels);
}

function radiantQuotes(levels, closing) {
  if (levels.slice(1).some(prices => !prices.has('radiant'))) throw new Error('Incomplete radiant prices');
  return { kind: 'radiant', prices: levels.map(prices => prices.get('radiant') ?? 0),
    previousClose: { prices: closing.map(prices => prices.get('radiant') ?? null) } };
}

function quoteSet(levels) {
  if (levels.slice(1).some(prices => prices.size !== 2)) throw new Error('Incomplete 4-tier gem prices');
  return {
    prices: levels.map((prices, index) => index ? Math.min(...prices.values()) : 0),
    hellfire: levels.map(prices => prices.get('hellfire') ?? 0),
    blaze: levels.map(prices => prices.get('blaze') ?? 0),
  };
}

const day = 1440;
const bucket = time => Math.floor(time / minute);
const quarter = time => Math.floor(time / interval) * intervalMinutes;

export async function refreshMarket(db, { now = Date.now(), fetchPage = fetch } = {}) {
  const key = bucket(now);
  // Share one refresh lease for each scheduled quarter-hour across all callers.
  const claim = await db.prepare(`INSERT INTO gem_price_cache (id, refresh_after) VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET refresh_after = excluded.refresh_after
    WHERE gem_price_cache.refresh_after <= ? RETURNING id`).bind((quarter(now) + intervalMinutes) * minute, now).first();
  if (!claim) return;
  const response = await fetchPage(source, { signal: AbortSignal.timeout(7000), redirect: 'manual' });
  if (!response.ok) throw new Error(`Price source returned ${response.status}`);
  const quotes = parseQuotes(await response.text());
  await db.batch([
    db.prepare('INSERT INTO gem_price_history (minute, checked_at, quotes) VALUES (?, ?, ?)')
      .bind(key, now, JSON.stringify(quotes)),
    db.prepare('UPDATE gem_price_cache SET checked_at = ?, prices = ? WHERE id = 1 AND (checked_at IS NULL OR checked_at < ?)')
      .bind(now, JSON.stringify(quotes.prices), now),
    db.prepare('DELETE FROM gem_price_history WHERE minute < ?').bind(key - 7 * day),
  ]);
}

export async function gemPrices(db, { fetchPage = fetch, now = Date.now(), scheduled = false } = {}) {
  const read = () => db.prepare(`SELECT c.refresh_after, c.checked_at, c.prices, h.quotes,
    y.quotes AS yesterday, y.checked_at AS yesterday_at,
    (SELECT checked_at FROM gem_price_history ORDER BY minute LIMIT 1) AS first_at
    FROM gem_price_cache c
    LEFT JOIN gem_price_history h ON h.minute = CAST(c.checked_at / 60000 AS INTEGER)
    LEFT JOIN gem_price_history y ON y.minute >= (h.minute / 15) * 15 - 1440
      AND y.minute < (h.minute / 15) * 15 - 1440 + 15
    WHERE c.id = 1
    ORDER BY ABS(y.minute - (h.minute - 1440)) LIMIT 1`).first();
  let cached = await read();
  const expired = !cached?.quotes || now - cached.checked_at >= interval + (scheduled ? 2 * minute : 0);
  if (expired && (!cached || cached.refresh_after <= now)) {
    try {
      await refreshMarket(db, { now, fetchPage });
    } catch (error) {
      console.error('Gem price refresh failed', error instanceof Error ? error.message : 'unknown');
    }
    cached = await read();
  }
  if (!cached?.prices) return null;
  const current = JSON.parse(cached.quotes);
  const yesterday = cached.yesterday && JSON.parse(cached.yesterday);
  return {
    ...current, prices: JSON.parse(cached.prices), checkedAt: cached.checked_at,
    stale: now - cached.checked_at >= interval + (scheduled ? 2 * minute : 0),
    yesterday: yesterday && yesterday.kind === current?.kind ? { ...yesterday, checkedAt: cached.yesterday_at } : null,
    firstAt: cached.first_at,
  };
}
