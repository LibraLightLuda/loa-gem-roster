import { prepareInventory, rankLabel, transferRank } from './calculator.mjs?v=1.25.0';

export const gemTypes = ['광휘', '성휘', '겁화', '작열', '멸화', '홍염'];

// Work in whole level-one units so equivalent inventories compare exactly.
const unitsPerTen = 3 ** 9;
export function radiantUnits(counts) {
  let units = 0;
  for (let rank = 1; rank <= 10; rank++) units += counts[rank] * 3 ** (rank - 1);
  return units + (counts[11] * 3 + counts[12] * 6) * unitsPerTen;
}

export function formatTens(units, precise = false) {
  const value = units / unitsPerTen;
  const digits = precise || (value > 0 && value < 0.01) ? 5 : 2;
  return value.toLocaleString('ko-KR', { maximumFractionDigits: digits });
}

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
      const rank = transferRank(gem);
      if (rank === null) continue;
      const count = gem.quantity ?? 1;
      const level = gem.adjustment === 'bound8' ? 8 : gem.level;
      add(types, gem.type, count);
      add(levels, gem.type === '성휘' ? rank : level, count);
    }
  }
  const total = [...levels.values()].reduce((sum, count) => sum + count, 0);
  const units = radiantUnits(counts);
  const gold = prices ? Math.round(units / unitsPerTen * prices[10]) : null;
  return { levels, types, total, units, gold, excluded, bound: selected.some(gem => gem.adjustment === 'bound8') };
}

export function levelName(rank, mode) {
  return rank > 10 || mode === 'converted' ? rankLabel(rank) : `${rank}레벨`;
}
