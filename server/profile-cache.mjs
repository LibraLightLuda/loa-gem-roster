export const PROFILE_TTL = 15 * 60 * 1000;
const LEASE = 8000;
const ERROR_TTL = 60000;

export async function cachedProfile(db, name, load, { now = Date.now() } = {}) {
  const read = () => db.prepare('SELECT expires_at, status, profile FROM profile_cache WHERE name = ?').bind(name).first();
  let cached = await read();
  if (!cached || cached.expires_at <= now || (cached.status === 'pending' && cached.expires_at > now + LEASE)) {
    // Older releases could leave a 15-minute pending row after CPU termination.
    const expires = now + LEASE;
    const claim = await db.prepare(`INSERT INTO profile_cache (name, expires_at, status) VALUES (?, ?, 'pending')
      ON CONFLICT(name) DO UPDATE SET expires_at = excluded.expires_at, status = 'pending', profile = NULL
      WHERE profile_cache.expires_at <= ?
        OR (profile_cache.status = 'pending' AND profile_cache.expires_at > ?)
      RETURNING name`).bind(name, expires, now, now + LEASE).first();
    if (claim) {
      try {
        const profile = await load(name);
        await db.prepare("UPDATE profile_cache SET status = 'ready', profile = ?, expires_at = ? WHERE name = ? AND status = 'pending' AND expires_at = ?")
          .bind(JSON.stringify(profile), now + (profile?.awaitingUpdate ? ERROR_TTL : PROFILE_TTL), name, expires).run();
        return profile;
      } catch (error) {
        await db.prepare("UPDATE profile_cache SET status = 'error', expires_at = ? WHERE name = ? AND status = 'pending' AND expires_at = ?")
          .bind(now + ERROR_TTL, name, expires).run();
        throw error;
      }
    }
    cached = await read();
  }
  // A concurrent request may be collecting this profile. Reuse its result.
  const waitUntil = Date.now() + 5200;
  while (cached?.status === 'pending' && Date.now() < waitUntil) {
    await new Promise(resolve => setTimeout(resolve, 250));
    cached = await read();
  }
  if (cached?.status === 'ready') return JSON.parse(cached.profile);
  throw new Error('전투정보실 캐시 갱신 대기 또는 조회 실패');
}

export async function pruneProfileCache(db, now = Date.now()) {
  await db.prepare('DELETE FROM profile_cache WHERE expires_at <= ?').bind(now).run();
}
