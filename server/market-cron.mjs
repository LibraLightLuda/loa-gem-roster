import { refreshMarket } from './gem-prices.mjs';

export default {
  async scheduled(controller, env) {
    await refreshMarket(env.DB);
  },
};
