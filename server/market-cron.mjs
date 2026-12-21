import { refreshMarket } from './gem-prices.mjs';
import { pruneProfileCache } from './profile-cache.mjs';

export default {
  async scheduled(controller, env) {
    await Promise.all([refreshMarket(env.DB), pruneProfileCache(env.DB)]);
  },
};
