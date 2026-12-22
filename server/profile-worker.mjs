import { getProfile, validName } from './profile.mjs';
import { cachedProfile } from './profile-cache.mjs';

// Invoked only via the Pages service binding. Parse one character per invocation.
export default {
  async fetch(request, env) {
    const name = new URL(request.url).searchParams.get('name') ?? '';
    if (request.method !== 'GET' || !validName.test(name)) return Response.json({ error: 'Invalid character' }, { status: 400 });
    try {
      return Response.json(await cachedProfile(env.DB, name, getProfile));
    } catch (error) {
      console.error('Character lookup failed:', error instanceof Error ? error.message : 'unknown');
      return Response.json({ error: '전투정보실 캐릭터 조회 실패' }, { status: 502 });
    }
  },
};
