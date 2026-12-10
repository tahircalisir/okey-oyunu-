/**
 * Classic Turkish Okey (Klasik Okey) rule engine.
 * Pure ES6+ module — no Node or bundler dependencies.
 */

import {
  GAME_MODES,
  MIN_NUMBER,
  MAX_NUMBER,
  SET_TYPES,
  TILE_COLORS,
} from './types.js';
import {
  isOkeyTile,
  resolveTileValue,
} from './deck.js';
import { getRackTiles } from './rack.js';

/**
 * Scoring constants for Classic Turkish Okey (20-point countdown).
 */
export const CLASSIC_SCORES = Object.freeze({
  INITIAL_SCORE: 20,
  NORMAL_FINISH_PENALTY: 2,
  PAIRS_FINISH_PENALTY: 4,
  OKEY_DISCARD_PENALTY: 4,
  GOSTERGE_PENALTY: 1,
});

/**
 * Checks whether a tile matches the indicator (gosterge) tile.
 * Fake jokers cannot be gosterge.
 * @param {import('./types.js').Tile | null | undefined} tile
 * @param {import('./types.js').Tile | null | undefined} indicator
 * @returns {boolean}
 */
export function isGostergeTile(tile, indicator) {
  if (!tile || !indicator || tile.isFakeJoker || indicator.isFakeJoker) {
    return false;
  }
  return tile.color === indicator.color && tile.number === indicator.number;
}

/**
 * Checks whether a hand or rack contains the indicator (gosterge) tile.
 * @param {import('./types.js').Tile[] | import('./types.js').Rack} handOrRack
 * @param {import('./types.js').Tile | null | undefined} indicator
 * @returns {import('./types.js').Tile | null}
 */
export function findGostergeInHand(handOrRack, indicator) {
  if (!indicator) return null;
  const tiles = Array.isArray(handOrRack) ? handOrRack : getRackTiles(handOrRack);
  return tiles.find((t) => isGostergeTile(t, indicator)) || null;
}

/**
 * Applies the gosterge (-1 to all other players) penalty at round start
 * if `holderIndex` holds the indicator tile.
 * @param {Object} state
 * @param {number} holderIndex
 * @returns {{ ok: boolean, scores?: number[], error?: string }}
 */
export function applyGostergePenalty(state, holderIndex) {
  const player = state.players?.[holderIndex];
  if (!player) {
    return { ok: false, error: 'Invalid player index.' };
  }
  const gostergeTile = findGostergeInHand(player.rack, state.indicator);
  if (!gostergeTile) {
    return { ok: false, error: 'Player does not hold the indicator tile.' };
  }
  const scores = state.players.map((p, idx) =>
    idx === holderIndex ? p.score : p.score - CLASSIC_SCORES.GOSTERGE_PENALTY
  );
  return { ok: true, scores, tile: gostergeTile };
}

/**
 * Separates tiles into real Okeys (wildcards) and resolved fixed tiles
 * (normal tiles + fake jokers resolved to okeySpec's color/number).
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 */
function partitionOkeysAndFixed(tiles, okeySpec) {
  const okeys = [];
  const fixed = [];
  for (const tile of tiles) {
    const resolved = resolveTileValue(tile, okeySpec);
    if (resolved.isOkey) {
      okeys.push(resolved);
    } else {
      fixed.push(resolved);
    }
  }
  return { okeys, fixed };
}

/**
 * Validates whether `tiles` form a valid Run (Seri):
 * - At least 3 tiles, at most 13 tiles
 * - Same color
 * - Consecutive numbers, where 12-13-1 wrap-around is valid (e.g. [12, 13, 1]),
 *   but 13-1-2 is NOT valid.
 * - Real Okeys act as wildcards; Fake Jokers represent okeySpec's exact color & number.
 *
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, type: 'run', orderedTiles?: import('./types.js').Tile[], start?: number }}
 */
export function validateRun(tiles, okeySpec) {
  if (!Array.isArray(tiles) || tiles.length < 3 || tiles.length > MAX_NUMBER) {
    return { valid: false, type: SET_TYPES.RUN };
  }

  const { okeys, fixed } = partitionOkeysAndFixed(tiles, okeySpec);
  if (fixed.length === 0) {
    return { valid: false, type: SET_TYPES.RUN };
  }

  const color = fixed[0].color;
  const seenNumbers = new Set();
  for (const f of fixed) {
    if (f.color !== color) {
      return { valid: false, type: SET_TYPES.RUN };
    }
    if (seenNumbers.has(f.number)) {
      return { valid: false, type: SET_TYPES.RUN };
    }
    seenNumbers.add(f.number);
  }

  const len = tiles.length;
  // Sequence is [1, 2, ..., 13, 1].
  // A slice of length `len` starting at `start` (1..13) is valid if:
  // - If start === 1, end <= 13 (so 1 is not repeated)
  // - If start > 1, end <= 14 (14 represents trailing 1 after 13)
  const fixedByNum = new Map(fixed.map((f) => [f.number, f.tile]));

  for (let start = MIN_NUMBER; start <= MAX_NUMBER; start++) {
    const end = start + len - 1;
    if (start === 1 && end > MAX_NUMBER) continue;
    if (end > MAX_NUMBER + 1) continue;

    const slotNumbers = [];
    for (let pos = start; pos <= end; pos++) {
      slotNumbers.push(pos === MAX_NUMBER + 1 ? 1 : pos);
    }

    const slotSet = new Set(slotNumbers);
    let allFixedFit = true;
    for (const num of seenNumbers) {
      if (!slotSet.has(num)) {
        allFixedFit = false;
        break;
      }
    }
    if (!allFixedFit) continue;

    // Build ordered tiles
    let okeyIdx = 0;
    const orderedTiles = slotNumbers.map((num) => {
      if (fixedByNum.has(num)) {
        return fixedByNum.get(num);
      }
      return okeys[okeyIdx++].tile;
    });

    return { valid: true, type: SET_TYPES.RUN, orderedTiles, start };
  }

  return { valid: false, type: SET_TYPES.RUN };
}

/**
 * Validates whether `tiles` form a valid Group (Per):
 * - 3 or 4 tiles
 * - Same number, distinct colors
 * - Real Okeys act as wildcards; Fake Jokers represent okeySpec's exact color & number.
 *
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, type: 'group', orderedTiles?: import('./types.js').Tile[], number?: number }}
 */
export function validateGroup(tiles, okeySpec) {
  if (!Array.isArray(tiles) || (tiles.length !== 3 && tiles.length !== 4)) {
    return { valid: false, type: SET_TYPES.GROUP };
  }

  const { okeys, fixed } = partitionOkeysAndFixed(tiles, okeySpec);
  if (fixed.length === 0) {
    return { valid: false, type: SET_TYPES.GROUP };
  }

  const targetNum = fixed[0].number;
  const seenColors = new Set();
  for (const f of fixed) {
    if (f.number !== targetNum) {
      return { valid: false, type: SET_TYPES.GROUP };
    }
    if (seenColors.has(f.color)) {
      return { valid: false, type: SET_TYPES.GROUP };
    }
    seenColors.add(f.color);
  }

  const fixedByColor = new Map(fixed.map((f) => [f.color, f.tile]));
  const orderedTiles = [];
  let okeyIdx = 0;
  for (const color of TILE_COLORS) {
    if (fixedByColor.has(color)) {
      orderedTiles.push(fixedByColor.get(color));
    } else if (okeyIdx < okeys.length) {
      orderedTiles.push(okeys[okeyIdx++].tile);
    }
  }

  return { valid: true, type: SET_TYPES.GROUP, orderedTiles, number: targetNum };
}

/**
 * Validates whether `tiles` form a valid Pair (Cift):
 * - Exactly 2 tiles
 * - Same resolved color and number, or at least one real Okey.
 *
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, type: 'pair' }}
 */
export function validatePair(tiles, okeySpec) {
  if (!Array.isArray(tiles) || tiles.length !== 2) {
    return { valid: false, type: SET_TYPES.PAIR };
  }

  const a = resolveTileValue(tiles[0], okeySpec);
  const b = resolveTileValue(tiles[1], okeySpec);

  if (a.isOkey || b.isOkey) {
    return { valid: true, type: SET_TYPES.PAIR };
  }

  const valid = a.color === b.color && a.number === b.number;
  return { valid, type: SET_TYPES.PAIR };
}

/**
 * Validates a single set as either a Run or a Group.
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, type: 'run' | 'group' | null, orderedTiles?: import('./types.js').Tile[] }}
 */
export function validateSet(tiles, okeySpec) {
  const runCheck = validateRun(tiles, okeySpec);
  if (runCheck.valid) return runCheck;
  const groupCheck = validateGroup(tiles, okeySpec);
  if (groupCheck.valid) return groupCheck;
  return { valid: false, type: null };
}

/**
 * Checks whether 14 tiles can form 7 valid pairs (Cifte).
 * @param {import('./types.js').Tile[]} tiles14
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, sets?: { type: 'pair', tiles: import('./types.js').Tile[] }[] }}
 */
export function findPairsPartition(tiles14, okeySpec) {
  if (!Array.isArray(tiles14) || tiles14.length !== 14) {
    return { valid: false };
  }

  const { okeys, fixed } = partitionOkeysAndFixed(tiles14, okeySpec);
  const byKey = new Map();
  for (const f of fixed) {
    const key = `${f.color}-${f.number}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(f.tile);
  }

  const sets = [];
  const leftovers = [];

  for (const group of byKey.values()) {
    for (let i = 0; i + 1 < group.length; i += 2) {
      sets.push({ type: SET_TYPES.PAIR, tiles: [group[i], group[i + 1]] });
    }
    if (group.length % 2 === 1) {
      leftovers.push(group[group.length - 1]);
    }
  }

  if (leftovers.length > okeys.length) {
    return { valid: false };
  }

  let okeyIdx = 0;
  for (const tile of leftovers) {
    sets.push({ type: SET_TYPES.PAIR, tiles: [tile, okeys[okeyIdx++].tile] });
  }

  const remainingOkeys = okeys.length - okeyIdx;
  if (remainingOkeys % 2 !== 0) {
    return { valid: false };
  }
  while (okeyIdx + 1 < okeys.length) {
    sets.push({
      type: SET_TYPES.PAIR,
      tiles: [okeys[okeyIdx].tile, okeys[okeyIdx + 1].tile],
    });
    okeyIdx += 2;
  }

  return sets.length === 7 ? { valid: true, sets } : { valid: false };
}

/**
 * Generates all valid Run and Group subsets from `fixedPool` + up to `okeyCount` Okeys
 * that MUST include `anchorFixed` (the first remaining fixed tile).
 * @param {import('./types.js').ResolvedTile} anchorFixed
 * @param {import('./types.js').ResolvedTile[]} fixedPool - remaining fixed tiles (excluding anchor)
 * @param {import('./types.js').ResolvedTile[]} okeyPool - available real Okeys
 * @returns {{ type: 'run' | 'group', fixedUsed: number[], okeysUsed: number, orderedTiles: import('./types.js').Tile[] }[]}
 */
function getCandidateSetsForAnchor(anchorFixed, fixedPool, okeyPool) {
  const candidates = [];
  const maxOkeys = okeyPool.length;

  // 1. Group candidates (same number, distinct colors, size 3 or 4)
  const sameNumByColor = new Map();
  for (let i = 0; i < fixedPool.length; i++) {
    const f = fixedPool[i];
    if (f.number === anchorFixed.number && f.color !== anchorFixed.color) {
      if (!sameNumByColor.has(f.color)) {
        sameNumByColor.set(f.color, { idx: i, resolved: f });
      }
    }
  }
  const otherColors = Array.from(sameNumByColor.values());
  // Choose 1, 2, or 3 from otherColors and fill up to 3 or 4 with Okeys
  const subsets = [[]];
  for (const item of otherColors) {
    const len = subsets.length;
    for (let s = 0; s < len; s++) {
      subsets.push([...subsets[s], item]);
    }
  }
  for (const sub of subsets) {
    const fixedCount = 1 + sub.length;
    for (const targetSize of [3, 4]) {
      const neededOkeys = targetSize - fixedCount;
      if (neededOkeys >= 0 && neededOkeys <= maxOkeys) {
        const rawTiles = [
          anchorFixed.tile,
          ...sub.map((x) => x.resolved.tile),
          ...okeyPool.slice(0, neededOkeys).map((o) => o.tile),
        ];
        candidates.push({
          type: SET_TYPES.GROUP,
          fixedUsed: sub.map((x) => x.idx),
          okeysUsed: neededOkeys,
          orderedTiles: rawTiles,
        });
      }
    }
  }

  // 2. Run candidates (same color, consecutive numbers, 12-13-1 allowed)
  const sameColorByNum = new Map();
  for (let i = 0; i < fixedPool.length; i++) {
    const f = fixedPool[i];
    if (f.color === anchorFixed.color) {
      if (!sameColorByNum.has(f.number)) {
        sameColorByNum.set(f.number, { idx: i, resolved: f });
      }
    }
  }

  const anchorNum = anchorFixed.number;
  for (let len = 3; len <= MAX_NUMBER; len++) {
    for (let start = MIN_NUMBER; start <= MAX_NUMBER; start++) {
      const end = start + len - 1;
      if (start === 1 && end > MAX_NUMBER) continue;
      if (end > MAX_NUMBER + 1) continue;

      const slotNumbers = [];
      let includesAnchor = false;
      for (let pos = start; pos <= end; pos++) {
        const n = pos === MAX_NUMBER + 1 ? 1 : pos;
        slotNumbers.push(n);
        if (n === anchorNum) includesAnchor = true;
      }
      if (!includesAnchor) continue;

      // Check if we can fill all other slots using fixedPool + okeys
      const fixedUsed = [];
      const orderedTiles = [];
      let okeysNeeded = 0;
      let possible = true;

      for (const n of slotNumbers) {
        if (n === anchorNum) {
          orderedTiles.push(anchorFixed.tile);
        } else if (sameColorByNum.has(n)) {
          const entry = sameColorByNum.get(n);
          fixedUsed.push(entry.idx);
          orderedTiles.push(entry.resolved.tile);
        } else if (okeysNeeded < maxOkeys) {
          orderedTiles.push(okeyPool[okeysNeeded].tile);
          okeysNeeded++;
        } else {
          possible = false;
          break;
        }
      }

      if (possible) {
        candidates.push({
          type: SET_TYPES.RUN,
          fixedUsed,
          okeysUsed: okeysNeeded,
          orderedTiles,
        });
      }
    }
  }

  // Prefer candidates using fewer okeys and larger/cleaner sets first
  candidates.sort((a, b) => a.okeysUsed - b.okeysUsed || b.orderedTiles.length - a.orderedTiles.length);
  return candidates;
}

/**
 * Exact backtracking solver to partition 14 tiles into valid Runs and Groups.
 * @param {import('./types.js').Tile[]} tiles14
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, sets?: { type: 'run' | 'group', tiles: import('./types.js').Tile[] }[] }}
 */
export function findRunsAndGroupsPartition(tiles14, okeySpec) {
  if (!Array.isArray(tiles14) || tiles14.length !== 14) {
    return { valid: false };
  }

  const { okeys, fixed } = partitionOkeysAndFixed(tiles14, okeySpec);
  // Sort fixed tiles deterministically for clean branching
  fixed.sort((a, b) => a.color.localeCompare(b.color) || a.number - b.number);

  function solve(remFixed, remOkeys) {
    if (remFixed.length === 0) {
      return remOkeys.length === 0 ? [] : null;
    }

    const [anchor, ...restFixed] = remFixed;
    const candidates = getCandidateSetsForAnchor(anchor, restFixed, remOkeys);

    for (const cand of candidates) {
      const usedSet = new Set(cand.fixedUsed);
      const nextFixed = restFixed.filter((_, idx) => !usedSet.has(idx));
      const nextOkeys = remOkeys.slice(cand.okeysUsed);

      const subResult = solve(nextFixed, nextOkeys);
      if (subResult !== null) {
        return [{ type: cand.type, tiles: cand.orderedTiles }, ...subResult];
      }
    }

    return null;
  }

  const sets = solve(fixed, okeys);
  return sets ? { valid: true, sets } : { valid: false };
}

/**
 * Checks whether 14 tiles form a winning Classic Okey hand (either Runs/Groups or 7 Pairs).
 * @param {import('./types.js').Tile[]} tiles14
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, finishType: 'normal' | 'pairs' | null, sets?: { type: string, tiles: import('./types.js').Tile[] }[] }}
 */
export function findWinningPartition(tiles14, okeySpec) {
  if (!Array.isArray(tiles14) || tiles14.length !== 14) {
    return { valid: false, finishType: null };
  }

  // Prefer 7 pairs (-4 penalty) over runs/groups (-2 penalty) when a hand qualifies for both
  const pairs = findPairsPartition(tiles14, okeySpec);
  if (pairs.valid) {
    return { valid: true, finishType: 'pairs', sets: pairs.sets };
  }

  const runsGroups = findRunsAndGroupsPartition(tiles14, okeySpec);
  if (runsGroups.valid) {
    return { valid: true, finishType: 'normal', sets: runsGroups.sets };
  }

  return { valid: false, finishType: null };
}

/**
 * Validates an explicit arrangement of sets provided by a player.
 * @param {import('./types.js').Tile[]} remaining14
 * @param {Array} arrangement
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {{ valid: boolean, finishType: 'normal' | 'pairs' | null, sets?: { type: string, tiles: import('./types.js').Tile[] }[] }}
 */
function validateExplicitArrangement(remaining14, arrangement, okeySpec) {
  if (!Array.isArray(arrangement) || arrangement.length === 0) {
    return { valid: false, finishType: null };
  }

  const normalized = arrangement.map((entry) =>
    Array.isArray(entry) ? entry : entry?.tiles || []
  );

  // Verify exact 1-to-1 tile match with remaining14
  const expectedIds = new Set(remaining14.map((t) => t.id));
  const seenIds = new Set();
  for (const group of normalized) {
    for (const tile of group) {
      if (!tile || !expectedIds.has(tile.id) || seenIds.has(tile.id)) {
        return { valid: false, finishType: null };
      }
      seenIds.add(tile.id);
    }
  }
  if (seenIds.size !== 14) {
    return { valid: false, finishType: null };
  }

  // Check if 7 pairs
  if (normalized.length === 7 && normalized.every((g) => g.length === 2)) {
    const allPairsValid = normalized.every((g) => validatePair(g, okeySpec).valid);
    if (allPairsValid) {
      return {
        valid: true,
        finishType: 'pairs',
        sets: normalized.map((tiles) => ({ type: SET_TYPES.PAIR, tiles })),
      };
    }
    return { valid: false, finishType: null };
  }

  // Check if all sets are valid Runs or Groups
  const sets = [];
  for (const group of normalized) {
    const check = validateSet(group, okeySpec);
    if (!check.valid) {
      return { valid: false, finishType: null };
    }
    sets.push({ type: check.type, tiles: check.orderedTiles || group });
  }
  return { valid: true, finishType: 'normal', sets };
}

/**
 * GameBus-compatible rule engine for Classic Turkish Okey.
 */
export const classicRuleEngine = {
  mode: GAME_MODES.CLASSIC,

  applyGostergePenalty(state, holderIndex) {
    return applyGostergePenalty(state, holderIndex);
  },

  /**
   * Validates finishing a hand in Classic Okey.
   * Player must have 15 tiles, discard 1 tile, and partition the remaining 14 tiles
   * into valid Runs/Groups or 7 Pairs.
   */
  validateFinish(state, playerIndex, discardTileId = null, arrangement = null) {
    const player = state.players[playerIndex];
    if (!player) {
      return { ok: false, error: 'Geçersiz oyuncu.' };
    }

    const rackTiles = getRackTiles(player.rack);
    if (rackTiles.length !== 15) {
      return {
        ok: false,
        error: `Bitmek için ıstakada 15 taş olmalı (mevcut: ${rackTiles.length}).`,
      };
    }

    if (!discardTileId) {
      return { ok: false, error: 'Bitmek için atılacak taşı seçmelisiniz.' };
    }

    const discardTile = rackTiles.find((t) => t.id === discardTileId);
    if (!discardTile) {
      return { ok: false, error: 'Atılacak taş ıstakada bulunamadı.' };
    }

    const remaining14 = rackTiles.filter((t) => t.id !== discardTileId);
    let partition;

    if (arrangement) {
      partition = validateExplicitArrangement(remaining14, arrangement, state.okeySpec);
      // Fallback to automatic partition if explicit rack groups weren't separated cleanly
      if (!partition.valid) {
        partition = findWinningPartition(remaining14, state.okeySpec);
      }
    } else {
      partition = findWinningPartition(remaining14, state.okeySpec);
    }

    if (!partition.valid) {
      return {
        ok: false,
        error: 'Eldeki 14 taş geçerli seri, per veya 7 çift oluşturmuyor.',
      };
    }

    const discardedOkey = isOkeyTile(discardTile, state.okeySpec);

    return {
      ok: true,
      finishType: partition.finishType,
      discardedOkey,
      discardTile,
      sets: partition.sets,
    };
  },

  /**
   * Calculates Classic Okey scores after a round ends.
   * - Normal finish: -2 to all other players
   * - Pairs (cift) finish: -4 to all other players
   * - Okey discard finish: -4 to all other players (stacks with pairs -> -8)
   * - Deck empty: no score change
   */
  calculateRoundScores(state, winnerIndex, finishInfo = {}) {
    const currentScores = state.players.map((p) => p.score);
    if (winnerIndex === null || winnerIndex === undefined || finishInfo?.reason === 'deck_empty') {
      return { scores: currentScores, deltas: currentScores.map(() => 0), penaltyApplied: 0 };
    }

    let penalty = CLASSIC_SCORES.NORMAL_FINISH_PENALTY;
    if (finishInfo.finishType === 'pairs') {
      penalty *= 2;
    }
    if (finishInfo.discardedOkey) {
      penalty *= 2;
    }

    const scores = currentScores.map((score, idx) =>
      idx === winnerIndex ? score : score - penalty
    );
    const deltas = scores.map((score, idx) => score - currentScores[idx]);

    return {
      scores,
      deltas,
      penaltyApplied: penalty,
      finishType: finishInfo.finishType || 'normal',
      discardedOkey: Boolean(finishInfo.discardedOkey),
    };
  },
};

export default classicRuleEngine;
