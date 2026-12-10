import {
  GAME_MODES,
  RACK_CONFIG,
  TILE_COLORS,
} from './types.js';
import {
  isOkeyTile,
  resolveTileValue,
} from './deck.js';

/**
 * Creates an empty rack for the given game mode.
 * Classic: 2x14 = 28 slots.
 * 101 Okey: 2x15 = 30 slots (or 2x14 = 28 if customSlots === 28).
 * @param {import('./types.js').GameMode} [mode='classic']
 * @param {number | null} [customSlots=null]
 * @returns {import('./types.js').Rack}
 */
export function createRack(mode = GAME_MODES.CLASSIC, customSlots = null) {
  const base = RACK_CONFIG[mode] || RACK_CONFIG[GAME_MODES.CLASSIC];
  let rows = base.rows;
  let cols = base.cols;
  let totalSlots = base.totalSlots;

  if (customSlots === 28 && mode === GAME_MODES.OKEY_101) {
    rows = 2;
    cols = 14;
    totalSlots = 28;
  } else if (customSlots === 30) {
    rows = 2;
    cols = 15;
    totalSlots = 30;
  }

  return {
    mode,
    rows,
    cols,
    totalSlots,
    slots: Array(totalSlots).fill(null),
  };
}

/**
 * Returns a new rack populated from slot 0 with the given tiles.
 * @param {import('./types.js').Rack} rack
 * @param {import('./types.js').Tile[]} tiles
 * @returns {import('./types.js').Rack}
 */
export function populateRack(rack, tiles) {
  if (tiles.length > rack.totalSlots) {
    throw new Error(`Cannot place ${tiles.length} tiles into rack of ${rack.totalSlots} slots.`);
  }
  const slots = Array(rack.totalSlots).fill(null);
  for (let i = 0; i < tiles.length; i++) {
    slots[i] = tiles[i];
  }
  return { ...rack, slots };
}

/**
 * Returns all non-null tiles currently in the rack, in slot order.
 * @param {import('./types.js').Rack} rack
 * @returns {import('./types.js').Tile[]}
 */
export function getRackTiles(rack) {
  return rack.slots.filter((t) => t !== null);
}

/**
 * Finds the slot index of a tile by its id, or -1 if not found.
 * @param {import('./types.js').Rack} rack
 * @param {string} tileId
 * @returns {number}
 */
export function findTileSlot(rack, tileId) {
  return rack.slots.findIndex((t) => t !== null && t.id === tileId);
}

/**
 * Moves a tile from `fromIndex` to `toIndex`.
 * If `toIndex` is occupied and the target row has an empty slot, shifts tiles within that
 * row toward the nearest empty slot so the moved tile inserts cleanly without spilling rows.
 * Falls back to swapping when the target row is full.
 * @param {import('./types.js').Rack} rack
 * @param {number} fromIndex
 * @param {number} toIndex
 * @returns {import('./types.js').Rack}
 */
export function moveTile(rack, fromIndex, toIndex) {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= rack.totalSlots ||
    toIndex >= rack.totalSlots
  ) {
    return rack;
  }
  const slots = rack.slots.slice();
  const moving = slots[fromIndex];
  if (!moving) {
    return rack;
  }

  if (slots[toIndex] === null) {
    slots[toIndex] = moving;
    slots[fromIndex] = null;
    return { ...rack, slots };
  }

  const cols = rack.cols;
  const fromRow = Math.floor(fromIndex / cols);
  const targetRow = Math.floor(toIndex / cols);
  const rowStart = targetRow * cols;
  const rowEnd = Math.min(rack.totalSlots - 1, rowStart + cols - 1);

  if (fromRow === targetRow) {
    slots[fromIndex] = null;
  }

  let nearestEmpty = -1;
  let bestDist = Infinity;
  for (let i = rowStart; i <= rowEnd; i++) {
    if (slots[i] === null) {
      const dist = Math.abs(i - toIndex);
      if (dist < bestDist) {
        bestDist = dist;
        nearestEmpty = i;
      }
    }
  }

  if (nearestEmpty !== -1) {
    if (fromRow !== targetRow) {
      slots[fromIndex] = null;
    }
    if (nearestEmpty < toIndex) {
      for (let i = nearestEmpty; i < toIndex; i++) {
        slots[i] = slots[i + 1];
      }
    } else {
      for (let i = nearestEmpty; i > toIndex; i--) {
        slots[i] = slots[i - 1];
      }
    }
    slots[toIndex] = moving;
    return { ...rack, slots };
  }

  // Target row is full: swap
  slots[fromIndex] = slots[toIndex];
  slots[toIndex] = moving;
  return { ...rack, slots };
}

function resolveRackTile(tile, okeySpec) {
  if (!okeySpec) {
    return {
      tile,
      color: tile.color || 'red',
      number: tile.number || 1,
      isOkey: false,
      isFakeJoker: tile.isFakeJoker,
    };
  }
  return resolveTileValue(tile, okeySpec);
}

function getNeighborAffinity(tileRes, neighbor, side, allowWrap, okeySpec) {
  if (!neighbor || tileRes.isOkey) return 0;
  const nRes = resolveRackTile(neighbor, okeySpec);
  if (nRes.isOkey) return 5;

  if (nRes.color === tileRes.color) {
    if (side === 'left') {
      if (nRes.number === tileRes.number - 1 || (allowWrap && tileRes.number === 1 && nRes.number === 13)) {
        return 60;
      }
    } else if (
      nRes.number === tileRes.number + 1 ||
      (allowWrap && tileRes.number === 13 && nRes.number === 1)
    ) {
      return 60;
    }
    if (nRes.number === tileRes.number) {
      return 30;
    }
    return 0;
  }

  if (nRes.number === tileRes.number) {
    return 45;
  }

  return 0;
}

/**
 * Adds a tile to the rack at `preferredIndex` (if empty) or selects the best empty slot
 * next to matching tiles while avoiding filling 1-slot gaps between unrelated groups.
 * @param {import('./types.js').Rack} rack
 * @param {import('./types.js').Tile} tile
 * @param {number | null} [preferredIndex=null]
 * @param {import('./types.js').OkeySpec | null} [okeySpec=null]
 * @returns {import('./types.js').Rack}
 */
export function addTileToRack(rack, tile, preferredIndex = null, okeySpec = null) {
  const slots = rack.slots.slice();
  if (
    preferredIndex !== null &&
    preferredIndex >= 0 &&
    preferredIndex < rack.totalSlots &&
    slots[preferredIndex] === null
  ) {
    slots[preferredIndex] = tile;
    return { ...rack, slots };
  }

  const cols = rack.cols;
  const allowWrap = rack.mode !== GAME_MODES.OKEY_101;
  const tileRes = resolveRackTile(tile, okeySpec);

  let bestIdx = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < rack.totalSlots; i++) {
    if (slots[i] !== null) continue;

    const col = i % cols;
    const left = col > 0 ? slots[i - 1] : null;
    const right = col < cols - 1 ? slots[i + 1] : null;

    const leftAffinity = getNeighborAffinity(tileRes, left, 'left', allowWrap, okeySpec);
    const rightAffinity = getNeighborAffinity(tileRes, right, 'right', allowWrap, okeySpec);
    const matchScore = leftAffinity + rightAffinity;

    const coherentBoth = left !== null && right !== null && leftAffinity > 0 && rightAffinity > 0;
    const bridgePenalty =
      left !== null && right !== null && !coherentBoth ? (matchScore === 0 ? -100 : -25) : 0;

    const openBonus =
      matchScore > 0
        ? left === null || right === null
          ? 20
          : 0
        : left === null && right === null
          ? 12
          : 2;

    const score = matchScore + bridgePenalty + openBonus;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx === -1) {
    throw new Error('Rack is full.');
  }
  slots[bestIdx] = tile;
  return { ...rack, slots };
}

/**
 * Removes a tile by id from the rack.
 * @param {import('./types.js').Rack} rack
 * @param {string} tileId
 * @returns {{ rack: import('./types.js').Rack, tile: import('./types.js').Tile | null }}
 */
export function removeTileFromRack(rack, tileId) {
  const idx = findTileSlot(rack, tileId);
  if (idx === -1) {
    return { rack, tile: null };
  }
  const slots = rack.slots.slice();
  const tile = slots[idx];
  slots[idx] = null;
  return { rack: { ...rack, slots }, tile };
}

/**
 * Extracts contiguous non-null tile groups from the rack (splitting on empty slots and row boundaries).
 * @param {import('./types.js').Rack} rack
 * @returns {import('./types.js').Tile[][]}
 */
export function extractRackGroups(rack) {
  const groups = [];
  for (let r = 0; r < rack.rows; r++) {
    let current = [];
    for (let c = 0; c < rack.cols; c++) {
      const tile = rack.slots[r * rack.cols + c];
      if (tile) {
        current.push(tile);
      } else if (current.length > 0) {
        groups.push(current);
        current = [];
      }
    }
    if (current.length > 0) {
      groups.push(current);
    }
  }
  return groups;
}

/**
 * Places grouped sets + leftover tiles into rack slots, adding 1-slot gaps where space permits
 * and avoiding splitting a set across rows when possible.
 * @param {import('./types.js').Rack} rack
 * @param {import('./types.js').Tile[][]} sets
 * @param {import('./types.js').Tile[]} leftovers
 * @returns {import('./types.js').Rack}
 */
function layoutGroupsInRack(rack, sets, leftovers) {
  const slots = Array(rack.totalSlots).fill(null);
  const cols = rack.cols;

  const allGroups = sets.filter((g) => g.length > 0);
  const totalTiles =
    allGroups.reduce((acc, g) => acc + g.length, 0) + leftovers.length;

  // Try placing with 1-slot gaps between sets and keeping sets intact on a single row.
  let cursor = 0;
  let overflowed = false;

  for (const group of allGroups) {
    const row = Math.floor(cursor / cols);
    const col = cursor % cols;
    if (col + group.length > cols) {
      // Move to start of next row
      cursor = (row + 1) * cols;
    }
    if (cursor + group.length > rack.totalSlots) {
      overflowed = true;
      break;
    }
    for (const tile of group) {
      slots[cursor++] = tile;
    }
    // Add 1-slot gap if not at row end
    if (cursor % cols !== 0 && cursor < rack.totalSlots) {
      cursor++;
    }
  }

  if (!overflowed && cursor + leftovers.length <= rack.totalSlots) {
    for (const tile of leftovers) {
      slots[cursor++] = tile;
    }
    return { ...rack, slots };
  }

  // Fallback: pack tightly without gaps so no tile is ever lost.
  const tightSlots = Array(rack.totalSlots).fill(null);
  let idx = 0;
  for (const group of allGroups) {
    for (const tile of group) {
      tightSlots[idx++] = tile;
    }
  }
  for (const tile of leftovers) {
    tightSlots[idx++] = tile;
  }
  if (idx !== totalTiles) {
    throw new Error('Rack layout tile count mismatch.');
  }
  return { ...rack, slots: tightSlots };
}

/**
 * Generates candidate valid 3+ tile runs and groups from resolved non-Okey tiles.
 * @param {Array} regulars
 * @param {boolean} allowWrap
 * @param {boolean} is101
 */
function generateSortCandidates(regulars, allowWrap, is101) {
  const candidates = [];
  const seenKeys = new Set();

  const addCandidate = (kind, items) => {
    const key =
      kind +
      ':' +
      items
        .map((r) => r.tile.id)
        .sort()
        .join(',');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const tileCount = items.length;
    const points = items.reduce((s, r) => s + r.number, 0);
    const score = is101 ? points * 100 + tileCount : tileCount * 100 + 1;
    candidates.push({ kind, items, tileCount, points, score });
  };

  // 1. Runs per color (length 3..13)
  for (const color of TILE_COLORS) {
    const byNum = new Map();
    for (const r of regulars) {
      if (r.color !== color) continue;
      if (!byNum.has(r.number)) byNum.set(r.number, []);
      byNum.get(r.number).push(r);
    }

    const maxCopy = Math.max(
      0,
      ...Array.from(byNum.values()).map((arr) => arr.length)
    );
    for (let copyPass = 0; copyPass < Math.min(maxCopy, 2); copyPass++) {
      const pick = (n) => {
        const arr = byNum.get(n);
        if (!arr || arr.length === 0) return null;
        return arr[Math.min(copyPass, arr.length - 1)];
      };

      for (let start = 1; start <= 13; start++) {
        const first = pick(start);
        if (!first) continue;
        const run = [first];
        let next = start + 1;
        while (next <= 13) {
          const nxt = pick(next);
          if (!nxt) break;
          run.push(nxt);
          if (run.length >= 3) {
            addCandidate('run', run.slice());
          }
          next++;
        }
        // Check 12-13-1 wrap only in Classic mode (invalid in 101 Okey)
        if (allowWrap && next === 14 && start > 1) {
          const one = pick(1);
          if (one) {
            run.push(one);
            if (run.length >= 3) {
              addCandidate('run', run.slice());
            }
          }
        }
      }
    }
  }

  // 2. Groups per number (3 or 4 distinct colors)
  for (let num = 1; num <= 13; num++) {
    const byColor = new Map();
    for (const r of regulars) {
      if (r.number !== num) continue;
      if (!byColor.has(r.color)) byColor.set(r.color, []);
      byColor.get(r.color).push(r);
    }
    if (byColor.size < 3) continue;

    const maxCopy = Math.max(
      0,
      ...Array.from(byColor.values()).map((arr) => arr.length)
    );
    for (let copyPass = 0; copyPass < Math.min(maxCopy, 2); copyPass++) {
      const avail = [];
      for (const arr of byColor.values()) {
        avail.push(arr[Math.min(copyPass, arr.length - 1)]);
      }
      if (avail.length === 3) {
        addCandidate('group', avail);
      } else if (avail.length === 4) {
        addCandidate('group', avail);
        for (let skip = 0; skip < 4; skip++) {
          addCandidate(
            'group',
            avail.filter((_, idx) => idx !== skip)
          );
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || b.tileCount - a.tileCount);
  return candidates;
}

/**
 * Automatically arranges rack tiles into runs (seri) and groups (per),
 * splitting 4+ tile runs when an edge tile completes another group (or a 2-tile
 * waiting group in Classic Okey), and placing unmatched tiles sorted cleanly.
 * @param {import('./types.js').Rack} rack
 * @param {import('./types.js').OkeySpec | null} [okeySpec=null]
 * @returns {import('./types.js').Rack}
 */
export function autoSortRuns(rack, okeySpec = null) {
  const tiles = getRackTiles(rack);
  if (tiles.length === 0) return rack;

  const okeys = [];
  const regulars = [];

  for (const tile of tiles) {
    if (okeySpec && isOkeyTile(tile, okeySpec)) {
      okeys.push(tile);
    } else {
      const resolved = okeySpec
        ? resolveTileValue(tile, okeySpec)
        : { tile, color: tile.color || 'red', number: tile.number || 1, isOkey: false, isFakeJoker: tile.isFakeJoker };
      regulars.push(resolved);
    }
  }

  const is101 = rack.mode === GAME_MODES.OKEY_101;
  const allowWrap = !is101;
  const candidates = generateSortCandidates(regulars, allowWrap, is101);

  // Suffix optimistic sums for fast branch-and-bound
  const suffixScores = new Array(candidates.length + 1).fill(0);
  for (let i = candidates.length - 1; i >= 0; i--) {
    suffixScores[i] = suffixScores[i + 1] + candidates[i].score;
  }

  let bestScore = 0;
  let bestChosen = [];
  let iterations = 0;
  const MAX_ITERATIONS = 2000;

  function search(idx, usedIds, currentChosen, currentScore) {
    if (iterations++ > MAX_ITERATIONS) return;

    if (currentScore > bestScore) {
      bestScore = currentScore;
      bestChosen = currentChosen.slice();
    }
    if (idx >= candidates.length) return;
    if (currentScore + suffixScores[idx] <= bestScore) return;

    for (let i = idx; i < candidates.length; i++) {
      if (currentScore + suffixScores[i] <= bestScore) break;
      const c = candidates[i];
      let conflict = false;
      for (const r of c.items) {
        if (usedIds.has(r.tile.id)) {
          conflict = true;
          break;
        }
      }
      if (conflict) continue;

      for (const r of c.items) usedIds.add(r.tile.id);
      currentChosen.push(c);

      search(i + 1, usedIds, currentChosen, currentScore + c.score);

      currentChosen.pop();
      for (const r of c.items) usedIds.delete(r.tile.id);
    }
  }

  search(0, new Set(), [], 0);

  const usedIds = new Set();
  const chosenMutable = bestChosen.map((c) => ({
    kind: c.kind,
    items: c.items.slice(),
  }));
  for (const c of chosenMutable) {
    for (const r of c.items) usedIds.add(r.tile.id);
  }

  const waitingGroups = [];

  // In Classic Okey, trim an edge tile off a 4+ tile run if it pairs with a leftover tile of another color
  if (!is101) {
    const findMatchIndex = (edgeItem, pool) =>
      pool.findIndex(
        (l) => !usedIds.has(l.tile.id) && l.number === edgeItem.number && l.color !== edgeItem.color
      );

    const leftoverPool = regulars.filter((r) => !usedIds.has(r.tile.id));
    for (const c of chosenMutable) {
      if (c.kind !== 'run') continue;

      // Prefer trimming the high end first (e.g. 4-5-6-7 -> 4-5-6 + [7, 7])
      if (c.items.length >= 4) {
        const last = c.items[c.items.length - 1];
        const matchIdx = findMatchIndex(last, leftoverPool);
        if (matchIdx !== -1) {
          c.items.pop();
          const partner = leftoverPool[matchIdx];
          usedIds.add(partner.tile.id);
          waitingGroups.push([last.tile, partner.tile]);
        }
      }

      if (c.items.length >= 4) {
        const first = c.items[0];
        const matchIdx = findMatchIndex(first, leftoverPool);
        if (matchIdx !== -1) {
          c.items.shift();
          const partner = leftoverPool[matchIdx];
          usedIds.add(partner.tile.id);
          waitingGroups.push([first.tile, partner.tile]);
        }
      }
    }
  }

  const sets = [
    ...chosenMutable.map((c) => c.items.map((r) => r.tile)),
    ...waitingGroups,
  ];

  // Group remaining near-sets (2-tile adjacent runs or same-number pairs) cleanly, then singles + okeys
  const colorOrder = new Map(TILE_COLORS.map((c, i) => [c, i]));
  const remaining = regulars
    .filter((r) => !usedIds.has(r.tile.id))
    .sort((a, b) => {
      const ca = colorOrder.get(a.color) ?? 99;
      const cb = colorOrder.get(b.color) ?? 99;
      if (ca !== cb) return ca - cb;
      return a.number - b.number;
    });

  const nearUsed = new Set();
  const nearPairs = [];

  // 2-tile same-number pairs among leftovers
  for (let i = 0; i < remaining.length; i++) {
    const a = remaining[i];
    if (nearUsed.has(a.tile.id)) continue;
    for (let j = i + 1; j < remaining.length; j++) {
      const b = remaining[j];
      if (nearUsed.has(b.tile.id)) continue;
      if (a.number === b.number && a.color !== b.color) {
        nearUsed.add(a.tile.id);
        nearUsed.add(b.tile.id);
        nearPairs.push(a.tile, b.tile);
        break;
      }
    }
  }

  // 2-tile adjacent same-color pairs among leftovers
  for (let i = 0; i < remaining.length; i++) {
    const a = remaining[i];
    if (nearUsed.has(a.tile.id)) continue;
    for (let j = i + 1; j < remaining.length; j++) {
      const b = remaining[j];
      if (nearUsed.has(b.tile.id)) continue;
      if (
        a.color === b.color &&
        (b.number - a.number === 1 || (allowWrap && a.number === 1 && b.number === 13))
      ) {
        nearUsed.add(a.tile.id);
        nearUsed.add(b.tile.id);
        nearPairs.push(a.tile, b.tile);
        break;
      }
    }
  }

  const singles = remaining
    .filter((r) => !nearUsed.has(r.tile.id))
    .map((r) => r.tile);

  const leftovers = [...nearPairs, ...singles, ...okeys];
  return layoutGroupsInRack(rack, sets, leftovers);
}

/**
 * Automatically arranges rack tiles into pairs (cift),
 * placing unmatched tiles afterwards sorted by number and color.
 * @param {import('./types.js').Rack} rack
 * @param {import('./types.js').OkeySpec | null} [okeySpec=null]
 * @returns {import('./types.js').Rack}
 */
export function autoSortPairs(rack, okeySpec = null) {
  const tiles = getRackTiles(rack);
  if (tiles.length === 0) return rack;

  const okeys = [];
  const regulars = [];

  for (const tile of tiles) {
    if (okeySpec && isOkeyTile(tile, okeySpec)) {
      okeys.push(tile);
    } else {
      const resolved = okeySpec
        ? resolveTileValue(tile, okeySpec)
        : { tile, color: tile.color || 'red', number: tile.number || 1, isOkey: false, isFakeJoker: tile.isFakeJoker };
      regulars.push(resolved);
    }
  }

  const buckets = new Map();
  for (const r of regulars) {
    const key = `${r.color}-${r.number}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }

  const pairs = [];
  const singles = [];

  for (const group of buckets.values()) {
    while (group.length >= 2) {
      const a = group.shift();
      const b = group.shift();
      pairs.push([a.tile, b.tile]);
    }
    if (group.length === 1) {
      singles.push(group[0]);
    }
  }

  // Sort pairs by number then color
  const colorOrder = new Map(TILE_COLORS.map((c, i) => [c, i]));
  singles.sort((a, b) => {
    if (a.number !== b.number) return a.number - b.number;
    return (colorOrder.get(a.color) ?? 99) - (colorOrder.get(b.color) ?? 99);
  });

  // Pair two okeys together if we have 2
  while (okeys.length >= 2) {
    pairs.push([okeys.shift(), okeys.shift()]);
  }

  const leftovers = singles.map((r) => r.tile).concat(okeys);
  return layoutGroupsInRack(rack, pairs, leftovers);
}
