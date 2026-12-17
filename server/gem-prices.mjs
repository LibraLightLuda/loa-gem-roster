const source = 'https://loawidget.com/market';
const minute = 60000;

export function parseGemPrices(html) {
  const levels = Array.from({ length: 11 }, () => new Map());
  // The market now embeds the visible gem quotes in the page's serialized data.
  const quotes = html.replaceAll('\\"', '"').match(/"gemPrices":\{"quotes":(\[[^\]]*\])/);
  if (quotes) {
    for (const { key, buyPrice } of JSON.parse(quotes[1])) {
      const match = /^gem:(hellfire|blaze)-(10|[1-9])$/.exec(key);
      if (!match || !Number.isSafeInteger(buyPrice) || buyPrice <= 0) continue;
      const [, type, level] = match;
      levels[Number(level)].set(type, buyPrice);
    }
    return minimumPrices(levels);
  }
  const rows = html.matchAll(/<button\b[^>]*\btitle="(10|[1-9])레벨 (겁화|작열)의 보석 일별 시세 차트 펼치기"[^>]*>([\s\S]*?)<\/button>/g);
  for (const [, level, type, row] of rows) {
    const match = row.match(/title="현재 즉시구매 최저가">([\d,]+)/);
    const price = Number(match?.[1].replaceAll(',', ''));
    if (Number.isSafeInteger(price) && price > 0) {
      const prices = levels[Number(level)];
      prices.set(type, Math.min(price, prices.get(type) ?? Infinity));
    }
  }
  return minimumPrices(levels);
}

function minimumPrices(levels) {
  if (levels.slice(1).some(prices => prices.size !== 2)) throw new Error('Incomplete 4-tier gem prices');
  return levels.map((prices, index) => index ? Math.min(...prices.values()) : 0);
}

export async function gemPrices(db, { fetchPage = fetch, now = Date.now() } = {}) {
  const read = () => db.prepare('SELECT refresh_after, checked_at, prices FROM gem_price_cache WHERE id = 1').first();
  let cached = await read();
  if (!cached || cached.refresh_after <= now) {
    // Claim this minute across worker instances before making the upstream request.
    const claim = await db.prepare(`INSERT INTO gem_price_cache (id, refresh_after) VALUES (1, ?)
      ON CONFLICT(id) DO UPDATE SET refresh_after = excluded.refresh_after
      WHERE gem_price_cache.refresh_after <= ? RETURNING id`).bind(now + minute, now).first();
    if (claim) {
      try {
        const response = await fetchPage(source, { signal: AbortSignal.timeout(7000), redirect: 'manual' });
        if (!response.ok) throw new Error(`Price source returned ${response.status}`);
        const prices = parseGemPrices(await response.text());
        await db.prepare('UPDATE gem_price_cache SET checked_at = ?, prices = ? WHERE id = 1')
          .bind(now, JSON.stringify(prices)).run();
      } catch (error) {
        console.error('Gem price refresh failed', error instanceof Error ? error.message : 'unknown');
      }
    }
    cached = await read();
  }
  if (!cached?.prices) return null;
  return { prices: JSON.parse(cached.prices), checkedAt: cached.checked_at, stale: now - cached.checked_at >= minute };
}
