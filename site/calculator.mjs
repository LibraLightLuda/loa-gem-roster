export const SLOT_COUNT = 11;
export const MAX_RANK = 12;
const rating = rank => `${rank > 10 ? '성휘' : '광휘'} ${rank}레벨`;
export const rankLabel = rank => rank ? rating(rank) : '빈 슬롯';

export function transferRank({ type, level, quantity = 1 }) {
  if (!Number.isInteger(level) || level < 1
    || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999999) return null;
  // Accept pre-release 1/2 values from older clients, but use official 11/12 everywhere else.
  if (type === '성휘') return level <= 2 ? 10 + level : [11, 12].includes(level) ? level : null;
  if (level > 10) return null;
  if (type === '멸화' || type === '홍염') return Math.max(0, level - 2);
  if (['겁화', '작열', '광휘'].includes(type)) return level;
  return null;
}

export function prepareInventory(gems, fuseLegacy = true) {
  const counts = Array(MAX_RANK + 1).fill(0);
  const legacy = Array(3).fill(0);
  for (const gem of gems) {
    const rank = transferRank(gem);
    if (rank === null) continue;
    const count = gem.quantity ?? 1;
    if (rank === 0) legacy[gem.level] += count;
    else counts[rank] += count;
  }
  let excluded = legacy[1] + legacy[2];
  let legacyTransferred = 0;
  const legacyUsed = [0, 0, 0];
  if (fuseLegacy) {
    const levelTwo = legacy[2] + Math.floor(legacy[1] / 3);
    legacyTransferred = Math.floor(levelTwo / 3);
    legacyUsed[2] = Math.min(legacy[2], legacyTransferred * 3);
    legacyUsed[1] = (legacyTransferred * 3 - legacyUsed[2]) * 3;
    counts[1] += legacyTransferred;
    excluded = legacy[1] % 3 + levelTwo % 3;
  }

  return { counts, excluded, legacyTransferred, legacyUsed };
}

export function contributingCharacters(characters, legacyUsed) {
  const budget = legacyUsed.slice();
  return characters.flatMap(character => {
    const gems = character.gems.flatMap(gem => {
      const rank = transferRank(gem);
      if (rank === null) return [];
      if (rank > 0) return [gem];
      const quantity = Math.min(gem.quantity ?? 1, budget[gem.level]);
      budget[gem.level] -= quantity;
      return quantity ? [{ ...gem, quantity }] : [];
    });
    return gems.length ? [{ ...character, gems }] : [];
  });
}

export function addedRanks(before, after) {
  return after.flatMap((count, rank) => {
    const added = count - before[rank];
    return added > 0 ? [{ rank, count: added }] : [];
  }).reverse();
}

function fits(counts, target, exact = false) {
  const needs = Array(MAX_RANK + 1).fill(0);
  for (const rank of target) needs[rank]++;
  let carry = 0;
  for (let rank = 1; rank <= MAX_RANK; rank++) {
    const available = counts[rank] + carry - needs[rank];
    if (exact && available < 0) return false;
    // A deficit is filled by higher gems. Only surplus can be fused forward.
    carry = available < 0 ? available : Math.floor(available / (rank === 11 ? 2 : 3));
  }
  return carry >= 0;
}

export function calculate(gems, fuseLegacy = true, peak = false, minimumRank = 1, peakCount = SLOT_COUNT, fixedRank = 0) {
  const { counts, excluded } = prepareInventory(gems, fuseLegacy);
  if (fixedRank) {
    if (!Number.isInteger(fixedRank) || fixedRank < 1 || fixedRank > MAX_RANK) throw new RangeError('Invalid fixed rank');
    let filled = SLOT_COUNT;
    while (filled && !fits(counts, Array(filled).fill(fixedRank), true)) filled--;
    const slots = Array(SLOT_COUNT).fill(0).fill(fixedRank, 0, filled);
    return { floor: slots[SLOT_COUNT - 1], slots, excluded };
  }
  const minimum = peak ? minimumRank : 1;
  if (!Number.isInteger(minimum) || minimum < 1 || minimum > MAX_RANK) throw new RangeError('Invalid minimum rank');
  if (peak && (!Number.isInteger(peakCount) || peakCount < 1 || peakCount > SLOT_COUNT)) throw new RangeError('Invalid peak count');

  let filled = Math.min(SLOT_COUNT, counts.reduce((total, count) => total + count, 0));
  while (minimum > 1 && filled > 0 && !fits(counts, Array(filled).fill(minimum))) filled--;
  const slots = Array(SLOT_COUNT).fill(0).fill(minimum, 0, filled);
  // Reserve every fillable slot before spending surplus on the priority gems.
  const priority = peak ? Math.min(peakCount, filled) : 0;
  for (let index = 0; index < priority; index++) {
    for (let rank = index === 0 ? MAX_RANK : slots[index - 1]; rank >= minimum; rank--) {
      slots[index] = rank;
      if (fits(counts, slots)) break;
    }
  }
  // Maximize the weakest remaining slot first, keeping the priority prefix fixed.
  for (let index = filled - 1; index >= priority; index--) {
    for (let rank = MAX_RANK; rank >= slots[index]; rank--) {
      if (fits(counts, slots.slice().fill(rank, priority, index + 1))) {
        slots.fill(rank, priority, index + 1);
        break;
      }
    }
  }
  return { floor: slots[SLOT_COUNT - 1], slots, excluded };
}

const rankScores = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 115];
export const gemScore = slots => slots.reduce((total, rank) => total + rankScores[rank], 0);

export function planRosterAllocation(baseGems, rosterGems, slots, exact = false) {
  const sources = rosterGems.map(gems => gems.map(gem => ({ ...gem, quantity: gem.quantity ?? 1 })));
  const stock = sources.flat();
  // Prefer using what is already owned, then larger gems and earlier added rosters.
  const priority = gem => transferRank(gem) || gem.level - 3;
  const candidates = stock.slice().reverse().sort((a, b) => priority(a) - priority(b));
  for (const gem of candidates) {
    let low = 0;
    let high = gem.quantity;
    while (low < high) {
      gem.quantity = Math.floor((low + high) / 2);
      if (fits(prepareInventory([...baseGems, ...stock]).counts, slots, exact)) high = gem.quantity;
      else low = gem.quantity + 1;
    }
    gem.quantity = low;
  }
  return sources.map((gems, rosterIndex) => ({
    move: gems.filter(gem => gem.quantity > 0),
    keep: rosterGems[rosterIndex].flatMap((gem, index) => {
      const quantity = (gem.quantity ?? 1) - gems[index].quantity;
      return quantity > 0 ? [{ ...gem, quantity }] : [];
    }),
  }));
}

export function planRosterTransfer(baseGems, rosterGems, slots) {
  return planRosterAllocation(baseGems, rosterGems, slots).map(({ move }) => move);
}

export function compareSlots(before, after) {
  const unmatched = before.slice();
  const changes = [];
  for (const [index, rank] of after.entries()) {
    const match = unmatched.indexOf(rank);
    if (match >= 0) unmatched.splice(match, 1);
    else changes.push({ index, to: rank });
  }
  // Preserve identical ranks first, then compare the remaining ranks high to low.
  return changes.map((change, index) => ({ ...change, from: unmatched[index] }));
}

export function remainingGems(gems, slots) {
  const { counts } = prepareInventory(gems);
  for (const rank of slots) if (rank) counts[rank]--;
  // Reserve the selected loadout and synthesize only what each deficit needs.
  for (let rank = MAX_RANK; rank > 1; rank--) {
    if (counts[rank] >= 0) continue;
    counts[rank - 1] += counts[rank] * (rank === MAX_RANK ? 2 : 3);
    counts[rank] = 0;
  }
  return counts.flatMap((count, rank) => count > 0 ? [{ rank, count }] : []).reverse();
}

export function rankGold(rank, prices) {
  if (!rank) return 0;
  const materials = rank === 12 ? 6 : rank === 11 ? 3 : 1;
  return prices[Math.min(rank, 10)] * materials;
}

export function valueLoadout(slots, remaining, prices) {
  const spareSlots = [];
  for (const { rank, count } of remaining) {
    const included = Math.min(3 - spareSlots.length, count);
    spareSlots.push(...Array(included).fill(rank));
    if (spareSlots.length === 3) break;
  }
  const gold = ranks => ranks.reduce((total, rank) => total + rankGold(rank, prices), 0);
  return { equipped: gold(slots), spare: gold(spareSlots), spareSlots };
}

export function planTargetPurchase(gems, rank, exact = false) {
  if (!Number.isInteger(rank) || rank < 1 || rank > MAX_RANK) throw new RangeError('Invalid target rank');
  const { counts } = prepareInventory(gems);
  const target = Array(SLOT_COUNT).fill(rank);
  if (fits(counts, target, exact)) return [];

  const plans = [];
  for (let level = Math.min(10, rank); level >= 1; level--) {
    // The materials for eleven target gems give a feasible upper bound even with no stock.
    let high = SLOT_COUNT;
    for (let upgrade = level; upgrade < rank; upgrade++) high *= upgrade === 11 ? 2 : 3;
    let low = 1;
    const stock = counts.slice();
    while (low < high) {
      const quantity = Math.floor((low + high) / 2);
      stock[level] = counts[level] + quantity;
      if (fits(stock, target, exact)) high = quantity;
      else low = quantity + 1;
    }
    plans.push({ level, quantity: low });
  }
  return plans;
}

export function planPurchase(gems, peak = false, minimumRank = 1, peakCount = SLOT_COUNT, fixedRank = 0) {
  const { slots, floor } = calculate(gems, true, peak, minimumRank, peakCount, fixedRank);
  const score = gemScore(slots);
  const plans = [];
  const nextRank = fixedRank || (floor ? floor + 1 : peak ? minimumRank : 1);
  if (floor === MAX_RANK || (fixedRank && floor)) return { slots, score, floor, nextRank, plans };

  const counts = prepareInventory(gems).counts;
  // Lift one weakest slot at a time while reserving the other slots.
  const target = slots.slice();
  target[target.indexOf(floor)] = nextRank;
  const directLevel = Math.min(10, nextRank);
  const preferredLevel = Math.min(10, slots.findLast(Boolean) ?? 10);
  const levels = nextRank > 1 ? [directLevel - 1, directLevel] : fixedRank ? [1] : [...new Set([1, preferredLevel])];
  for (const level of levels) {
    let quantity = 1;
    const stock = counts.slice();
    stock[level]++;
    while (!fits(stock, target, !!fixedRank)) {
      stock[level]++;
      quantity++;
    }
    const projected = calculate([...gems, { type: '광휘', level, quantity }], true, peak, minimumRank, peakCount, fixedRank).slots;
    const projectedScore = gemScore(projected);
    plans.push({ level, quantity, slots: projected, score: projectedScore, gain: projectedScore - score });
  }
  return { slots, score, floor, nextRank, plans };
}
