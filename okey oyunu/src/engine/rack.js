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
 * Moves or swaps a tile from `fromIndex` to `toIndex`.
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
  const tmp = slots[fromIndex];
  slots[fromIndex] = slots[toIndex];
  slots[toIndex] = tmp;
  return { ...rack, slots };
}

/**
 * Adds a tile to the rack at `preferredIndex` (if empty) or the first empty slot.
 * @param {import('./types.js').Rack} rack
 * @param {import('./types.js').Tile} tile
 * @param {number | null} [preferredIndex=null]
 * @returns {import('./types.js').Rack}
 */
export function addTileToRack(rack, tile, preferredIndex = null) {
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
  const emptyIdx = slots.indexOf(null);
  if (emptyIdx === -1) {
    throw new Error('Rack is full.');
  }
  slots[emptyIdx] = tile;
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
 * Automatically arranges rack tiles into runs (seri) and groups (per),
 * placing unmatched tiles afterwards sorted by color and number.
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

  const allowWrap = rack.mode !== GAME_MODES.OKEY_101;
  const usedIds = new Set();
  const sets = [];

  // 1. Find runs per color (length >= 3)
  for (const color of TILE_COLORS) {
    const colorTiles = regulars
      .filter((r) => !usedIds.has(r.tile.id) && r.color === color)
      .sort((a, b) => a.number - b.number);

    // Build runs greedily by picking unique numbers in ascending order
    let madeProgress = true;
    while (madeProgress) {
      madeProgress = false;
      const available = colorTiles.filter((r) => !usedIds.has(r.tile.id));
      if (available.length < 3) break;

      const byNum = new Map();
      for (const r of available) {
        if (!byNum.has(r.number)) byNum.set(r.number, r);
      }

      let bestRun = [];
      for (let start = 1; start <= 13; start++) {
        if (!byNum.has(start)) continue;
        const run = [byNum.get(start)];
        let next = start + 1;
        while (next <= 13 && byNum.has(next)) {
          run.push(byNum.get(next));
          next++;
        }
        // Check 12-13-1 wrap only in Classic mode (invalid in 101 Okey)
        if (allowWrap && next === 14 && byNum.has(1) && !run.some((r) => r.number === 1)) {
          run.push(byNum.get(1));
        }
        if (run.length >= 3 && run.length > bestRun.length) {
          bestRun = run;
        }
      }

      if (bestRun.length >= 3) {
        sets.push(bestRun.map((r) => r.tile));
        for (const r of bestRun) usedIds.add(r.tile.id);
        madeProgress = true;
      }
    }
  }

  // 2. Find groups (same number, 3 or 4 distinct colors) from remaining
  for (let num = 1; num <= 13; num++) {
    let madeProgress = true;
    while (madeProgress) {
      madeProgress = false;
      const byColor = new Map();
      for (const r of regulars) {
        if (!usedIds.has(r.tile.id) && r.number === num && !byColor.has(r.color)) {
          byColor.set(r.color, r);
        }
      }
      if (byColor.size >= 3) {
        const group = Array.from(byColor.values());
        sets.push(group.map((r) => r.tile));
        for (const r of group) usedIds.add(r.tile.id);
        madeProgress = true;
      }
    }
  }

  // 3. Remaining tiles sorted by color then number, plus okeys at the end
  const colorOrder = new Map(TILE_COLORS.map((c, i) => [c, i]));
  const leftovers = regulars
    .filter((r) => !usedIds.has(r.tile.id))
    .sort((a, b) => {
      const ca = colorOrder.get(a.color) ?? 99;
      const cb = colorOrder.get(b.color) ?? 99;
      if (ca !== cb) return ca - cb;
      return a.number - b.number;
    })
    .map((r) => r.tile)
    .concat(okeys);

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
