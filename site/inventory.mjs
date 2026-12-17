import { prepareInventory, rankGold, rankLabel, transferRank } from './calculator.mjs?v=1.18.0';

export const gemTypes = ['겁화', '작열', '광휘', '멸화', '홍염', '성휘'];

// Chart the inventory before optimizing slots. Only the conversion view fuses low-tier materials.
export function inventoryStats(gems, mode, prices) {
  const converted = mode === 'converted';
  const selected = gemTypes.includes(mode) ? gems.filter(gem => gem.type === mode) : gems;
  const { counts, excluded } = prepareInventory(selected);
  const levels = new Map();
  const types = new Map();
  const add = (map, key, count) => map.set(key, (map.get(key) ?? 0) + count);
  if (converted) {
    counts.forEach((count, rank) => {
      if (count) add(levels, rank, count);
    });
  } else {
    for (const gem of selected) {
      if (transferRank(gem) === null) continue;
      const count = gem.quantity ?? 1;
      const level = gem.adjustment === 'bound8' ? 8 : gem.level;
      add(types, gem.type, count);
      add(levels, gem.type === '성휘' ? 10 + level : level, count);
    }
  }
  const total = [...levels.values()].reduce((sum, count) => sum + count, 0);
  const gold = prices ? counts.reduce((sum, count, rank) => sum + count * rankGold(rank, prices), 0) : null;
  return { levels, types, total, gold, excluded, bound: selected.some(gem => gem.adjustment === 'bound8') };
}

export function levelName(rank, mode) {
  return rank > 10 || mode === 'converted' ? rankLabel(rank) : `${rank}레벨`;
}
