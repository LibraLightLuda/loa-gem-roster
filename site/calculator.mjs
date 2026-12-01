export const SLOT_COUNT = 11;
const MAX_RANK = 12;
const rating = rank => rank > 10 ? `성휘 ${rank - 10}레벨` : `광휘 ${rank}레벨`;
export const rankLabel = rank => rank ? rating(rank) : '빈 슬롯';

export function transferInventory(gems, fuseLegacy = true) {
  const counts = Array(MAX_RANK + 1).fill(0);
  const legacy = Array(3).fill(0);
  for (const { type, level, quantity = 1 } of gems) {
    if (!Number.isInteger(level) || level < 1 || level > (type === '성휘' ? 2 : 10)
      || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999999) continue;
    if (type === '멸화' || type === '홍염') {
      if (level < 3) legacy[level] += quantity;
      else counts[level - 2] += quantity;
    } else if (type === '성휘') counts[10 + level] += quantity;
    else if (['겁화', '작열', '광휘'].includes(type)) counts[level] += quantity;
  }
  let excluded = legacy[1] + legacy[2];
  if (fuseLegacy) {
    const levelTwo = legacy[2] + Math.floor(legacy[1] / 3);
    counts[1] += Math.floor(levelTwo / 3);
    excluded = legacy[1] % 3 + levelTwo % 3;
  }

  return { counts, excluded };
}

export function calculate(gems, fuseLegacy = true, peak = false) {
  const { counts, excluded } = transferInventory(gems, fuseLegacy);
  function fits(target) {
    const needs = Array(MAX_RANK + 1).fill(0);
    for (const rank of target) needs[rank]++;
    let carry = 0;
    for (let rank = 1; rank <= MAX_RANK; rank++) {
      const available = counts[rank] + carry - needs[rank];
      // A deficit is filled by higher gems. Only surplus can be fused forward.
      carry = available < 0 ? available : Math.floor(available / (rank === 11 ? 2 : 3));
    }
    return carry >= 0;
  }

  const filled = Math.min(SLOT_COUNT, counts.reduce((total, count) => total + count, 0));
  const slots = Array(SLOT_COUNT).fill(0).fill(1, 0, filled);
  if (peak) {
    for (let index = 0; index < filled; index++) {
      for (let rank = index === 0 ? MAX_RANK : slots[index - 1]; rank >= 1; rank--) {
        slots[index] = rank;
        if (fits(slots)) break;
      }
    }
  } else {
    // Raise the lowest remaining rank without sacrificing any reserved slot.
    for (let index = filled - 1; index >= 0; index--) {
      for (let rank = MAX_RANK; rank >= slots[index]; rank--) {
        if (fits(slots.slice().fill(rank, 0, index + 1))) {
          slots.fill(rank, 0, index + 1);
          break;
        }
      }
    }
  }
  return { floor: slots[SLOT_COUNT - 1], slots, excluded };
}
