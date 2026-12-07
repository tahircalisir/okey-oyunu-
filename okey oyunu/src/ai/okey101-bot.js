import {
  MAX_NUMBER,
  MIN_NUMBER,
  SET_TYPES,
  TILE_COLORS,
  TURN_PHASES,
} from '../engine/types.js';
import {
  getTilePointValue,
  isOkeyTile,
  resolveTileValue,
} from '../engine/deck.js';
import { getRackTiles } from '../engine/rack.js';
import {
  OKEY101_MIN_PAIRS,
  canMeldTileOnSet,
  canStealOkeyFromSet,
  getRequiredOpeningScore,
  validateGroup,
  validatePair,
  validateRun,
} from '../engine/okey101-rules.js';

/**
 * Generates candidate valid runs and groups from `tiles` (0 or 1 Okey per set).
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 */
function generateCandidateSets(tiles, okeySpec) {
  const candidates = [];
  const seenKeys = new Set();
  const okeys = tiles.filter((t) => isOkeyTile(t, okeySpec));
  const normals = tiles.filter((t) => !isOkeyTile(t, okeySpec));

  const addCandidate = (type, setTiles, points) => {
    const key =
      type +
      ':' +
      setTiles
        .map((t) => t.id)
        .sort()
        .join(',');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ type, tiles: setTiles, points });
  };

  // 1. Candidate Runs by color
  for (const color of TILE_COLORS) {
    const byNum = new Map();
    for (const t of normals) {
      const r = resolveTileValue(t, okeySpec);
      if (r.color !== color) continue;
      if (!byNum.has(r.number)) byNum.set(r.number, []);
      byNum.get(r.number).push(t);
    }

    for (let len = 3; len <= 7; len++) {
      for (let start = MIN_NUMBER; start <= MAX_NUMBER - len + 1; start++) {
        const seq = [];
        for (let i = 0; i < len; i++) {
          seq.push(start + i);
        }

        const present = [];
        const missing = [];
        for (const n of seq) {
          const list = byNum.get(n);
          if (list && list.length > 0) {
            present.push(list[0]);
          } else {
            missing.push(n);
          }
        }

        if (missing.length === 0) {
          const res = validateRun(present, okeySpec);
          if (res.ok) addCandidate(SET_TYPES.RUN, res.orderedTiles, res.points);
        } else if (missing.length === 1 && okeys.length > 0) {
          const withOkey = [...present, okeys[0]];
          const res = validateRun(withOkey, okeySpec);
          if (res.ok) addCandidate(SET_TYPES.RUN, res.orderedTiles, res.points);
        }
      }
    }
  }

  // 2. Candidate Groups by number
  for (let num = MIN_NUMBER; num <= MAX_NUMBER; num++) {
    const byColor = new Map();
    for (const t of normals) {
      const r = resolveTileValue(t, okeySpec);
      if (r.number !== num) continue;
      if (!byColor.has(r.color)) byColor.set(r.color, t);
    }

    const avail = Array.from(byColor.values());
    if (avail.length >= 3) {
      if (avail.length === 3) {
        const res = validateGroup(avail, okeySpec);
        if (res.ok) addCandidate(SET_TYPES.GROUP, avail, res.points);
      } else if (avail.length === 4) {
        const res4 = validateGroup(avail, okeySpec);
        if (res4.ok) addCandidate(SET_TYPES.GROUP, avail, res4.points);
        for (let skip = 0; skip < 4; skip++) {
          const sub = avail.filter((_, idx) => idx !== skip);
          const res3 = validateGroup(sub, okeySpec);
          if (res3.ok) addCandidate(SET_TYPES.GROUP, sub, res3.points);
        }
      }
    }

    if (avail.length === 2 && okeys.length > 0) {
      const withOkey = [...avail, okeys[0]];
      const res = validateGroup(withOkey, okeySpec);
      if (res.ok) addCandidate(SET_TYPES.GROUP, withOkey, res.points);
    }
  }

  // Sort highest points first for better branch-and-bound pruning
  candidates.sort((a, b) => b.points - a.points);
  return candidates;
}

/**
 * Finds all disjoint pairs in `tiles`.
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 */
function findDisjointPairs(tiles, okeySpec) {
  const pairs = [];
  const used = new Set();
  const normals = tiles.filter((t) => !isOkeyTile(t, okeySpec));
  const okeys = tiles.filter((t) => isOkeyTile(t, okeySpec));

  const byKey = new Map();
  for (const t of normals) {
    const r = resolveTileValue(t, okeySpec);
    const key = `${r.color}-${r.number}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(t);
  }

  for (const list of byKey.values()) {
    if (list.length >= 2) {
      pairs.push({ type: SET_TYPES.PAIR, tiles: [list[0], list[1]] });
      used.add(list[0].id);
      used.add(list[1].id);
    }
  }

  // Pair remaining high-value singles with Okeys if available
  if (okeys.length > 0) {
    const singles = normals
      .filter((t) => !used.has(t.id))
      .sort((a, b) => getTilePointValue(b, okeySpec) - getTilePointValue(a, okeySpec));
    for (const okey of okeys) {
      if (singles.length === 0) break;
      const partner = singles.shift();
      const pairTiles = [partner, okey];
      if (validatePair(pairTiles, okeySpec).ok) {
        pairs.push({ type: SET_TYPES.PAIR, tiles: pairTiles });
      }
    }
  }

  return pairs;
}

/**
 * Finds the best valid opening combination (sets or >=5 pairs) for `tiles`.
 * Leaves at least 1 tile in hand to discard unless `allowUseAll` is true.
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 * @param {number} [minScore=101]
 * @param {boolean} [allowUseAll=false]
 * @returns {{ openType: 'sets' | 'pairs', sets: Array<{ type: string, tiles: import('../engine/types.js').Tile[] }>, score: number } | null}
 */
export function findBestOpening101(tiles, okeySpec, minScore = 101, allowUseAll = false) {
  const candidates = generateCandidateSets(tiles, okeySpec);
  const maxUsableTiles = allowUseAll ? tiles.length : tiles.length - 1;

  let bestScore = 0;
  let bestSets = [];
  let iterations = 0;
  const MAX_ITERATIONS = 2500;

  function search(idx, usedIds, currentSets, currentScore) {
    if (iterations++ > MAX_ITERATIONS) return;

    if (currentScore > bestScore && usedIds.size <= maxUsableTiles) {
      bestScore = currentScore;
      bestSets = currentSets.slice();
    }

    // Upper bound pruning
    let optimistic = currentScore;
    for (let i = idx; i < candidates.length; i++) {
      optimistic += candidates[i].points;
    }
    if (optimistic <= bestScore) return;

    for (let i = idx; i < candidates.length; i++) {
      const c = candidates[i];
      if (usedIds.size + c.tiles.length > maxUsableTiles) continue;

      let conflict = false;
      for (const t of c.tiles) {
        if (usedIds.has(t.id)) {
          conflict = true;
          break;
        }
      }
      if (conflict) continue;

      for (const t of c.tiles) usedIds.add(t.id);
      currentSets.push({ type: c.type, tiles: c.tiles });

      search(i + 1, usedIds, currentSets, currentScore + c.points);

      currentSets.pop();
      for (const t of c.tiles) usedIds.delete(t.id);
    }
  }

  search(0, new Set(), [], 0);

  if (bestScore >= minScore && bestSets.length > 0) {
    return { openType: 'sets', sets: bestSets, score: bestScore };
  }

  // Fallback: check pairs opening (at least 5 pairs)
  const pairs = findDisjointPairs(tiles, okeySpec);
  if (pairs.length >= OKEY101_MIN_PAIRS) {
    const usablePairs = allowUseAll
      ? pairs
      : pairs.slice(0, Math.floor(maxUsableTiles / 2));
    if (usablePairs.length >= OKEY101_MIN_PAIRS) {
      const pairScore = usablePairs.reduce(
        (sum, p) => sum + validatePair(p.tiles, okeySpec).points,
        0
      );
      return { openType: 'pairs', sets: usablePairs, score: pairScore };
    }
  }

  return null;
}

/**
 * Finds Okey steals and tile melds available for an already-opened player.
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').TableSet[]} tableSets
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 * @param {'sets' | 'pairs' | null} openedType
 */
export function findMeldableActions101(tiles, tableSets, okeySpec, openedType) {
  const steals = [];
  const melds = [];

  for (const ts of tableSets) {
    for (const tile of tiles) {
      const stealCheck = canStealOkeyFromSet(tile, ts, okeySpec);
      if (stealCheck.ok) {
        steals.push({ tileId: tile.id, targetSetId: ts.id });
      }
    }
  }

  if (openedType !== 'pairs') {
    for (const tile of tiles) {
      if (isOkeyTile(tile, okeySpec)) continue;
      for (const ts of tableSets) {
        if (ts.type === SET_TYPES.PAIR) continue;
        const meldCheck = canMeldTileOnSet(tile, ts, okeySpec, 'auto');
        if (meldCheck.ok) {
          melds.push({ tileId: tile.id, targetSetId: ts.id, position: meldCheck.position });
          break;
        }
      }
    }
  }

  return { steals, melds };
}

/**
 * Scores how useful a tile is in the current hand (higher = more worth keeping).
 * @param {import('../engine/types.js').Tile} tile
 * @param {import('../engine/types.js').Tile[]} hand
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 */
function evaluateTileUsefulness(tile, hand, okeySpec) {
  if (isOkeyTile(tile, okeySpec)) return 1000;

  const r = resolveTileValue(tile, okeySpec);
  let score = 0;

  for (const other of hand) {
    if (other.id === tile.id || isOkeyTile(other, okeySpec)) continue;
    const ro = resolveTileValue(other, okeySpec);

    if (ro.color === r.color) {
      const diff = Math.abs(ro.number - r.number);
      if (diff === 0) score += 12; // pair
      else if (diff === 1) score += 18; // adjacent
      else if (diff === 2) score += 7; // 1-gap
    } else if (ro.number === r.number) {
      score += 14; // group partner
    }
  }

  // Prefer shedding high-point useless tiles
  score -= r.number * 0.25;
  return score;
}

/**
 * Chooses the safest tile to discard, avoiding +101 penalties (işler taş & Okey).
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {Object} state
 * @param {number} playerIndex
 * @returns {import('../engine/types.js').Tile}
 */
export function chooseSafeDiscard101(tiles, state, playerIndex) {
  const okeySpec = state.okeySpec;
  const tableSets = state.tableSets || [];

  const isPlayableOnTable = (tile) => {
    if (isOkeyTile(tile, okeySpec)) return true;
    return tableSets.some(
      (ts) => ts.type !== SET_TYPES.PAIR && canMeldTileOnSet(tile, ts, okeySpec, 'auto').ok
    );
  };

  const safeTiles = tiles.filter((t) => !isPlayableOnTable(t));
  const pool = safeTiles.length > 0 ? safeTiles : tiles;

  let bestTile = pool[0];
  let lowestScore = Infinity;

  for (const tile of pool) {
    const usefulness = evaluateTileUsefulness(tile, tiles, okeySpec);
    if (usefulness < lowestScore) {
      lowestScore = usefulness;
      bestTile = tile;
    }
  }

  return bestTile;
}

/**
 * Decides whether the bot should draw from discard or deck.
 * @param {Object} state
 * @param {number} playerIndex
 * @returns {{ action: 'drawFromDiscard' | 'drawFromDeck', reason: string }}
 */
export function decideDraw101(state, playerIndex) {
  const prevIndex = (playerIndex + 3) % 4;
  const prevPlayer = state.players[prevIndex];
  const topDiscard =
    prevPlayer && prevPlayer.discards.length > 0
      ? prevPlayer.discards[prevPlayer.discards.length - 1]
      : null;

  if (!topDiscard) {
    return { action: 'drawFromDeck', reason: 'no_discard' };
  }

  const player = state.players[playerIndex];
  const rackTiles = getRackTiles(player.rack);
  const okeySpec = state.okeySpec;

  if (!player.hasOpened) {
    const required = getRequiredOpeningScore(state);
    const withoutDiscard = findBestOpening101(rackTiles, okeySpec, required, false);
    const withDiscard = findBestOpening101([...rackTiles, topDiscard], okeySpec, required, false);

    if (withDiscard && (!withoutDiscard || withDiscard.score > withoutDiscard.score)) {
      return { action: 'drawFromDiscard', reason: 'enables_opening' };
    }
    return { action: 'drawFromDeck', reason: 'keep_hidden' };
  }

  // Already opened: take discard if it can be melded immediately or steals an Okey
  if (player.openedType !== 'pairs') {
    for (const ts of state.tableSets) {
      if (ts.type !== SET_TYPES.PAIR && canMeldTileOnSet(topDiscard, ts, okeySpec, 'auto').ok) {
        return { action: 'drawFromDiscard', reason: 'immediate_meld' };
      }
      if (canStealOkeyFromSet(topDiscard, ts, okeySpec).ok) {
        return { action: 'drawFromDiscard', reason: 'steal_okey' };
      }
    }
  }

  return { action: 'drawFromDeck', reason: 'default_deck' };
}

/**
 * Returns the next single play-phase action for the bot (useful for step-by-step UI animations).
 * @param {Object} state
 * @param {number} playerIndex
 */
export function decidePlay101(state, playerIndex) {
  const player = state.players[playerIndex];
  const rackTiles = getRackTiles(player.rack);
  const okeySpec = state.okeySpec;

  if (rackTiles.length === 0) {
    return { type: 'finishHand', discardTileId: null };
  }

  if (rackTiles.length === 1 && player.hasOpened) {
    return { type: 'finishHand', discardTileId: rackTiles[0].id };
  }

  // 1. Try opening if not opened yet
  if (!player.hasOpened) {
    const required = getRequiredOpeningScore(state);
    const opening = findBestOpening101(rackTiles, okeySpec, required, false);
    if (opening) {
      return { type: 'openSets', sets: opening.sets, openType: opening.openType };
    }
  } else {
    // 2. Steal Okey if possible
    for (const ts of state.tableSets) {
      for (const tile of rackTiles) {
        if (canStealOkeyFromSet(tile, ts, okeySpec).ok) {
          return { type: 'stealOkey', targetSetId: ts.id, replacementTileId: tile.id };
        }
      }
    }

    // 3. Open additional sets/pairs if available (leaving at least 1 tile)
    if (rackTiles.length >= 4 && player.openedType !== 'pairs') {
      const extra = findBestOpening101(rackTiles, okeySpec, 1, false);
      if (extra && extra.openType === 'sets') {
        return { type: 'openSets', sets: extra.sets, openType: 'sets' };
      }
    } else if (rackTiles.length >= 3 && player.openedType === 'pairs') {
      const extraPairs = findDisjointPairs(rackTiles, okeySpec);
      if (extraPairs.length > 0 && extraPairs[0].tiles.length < rackTiles.length) {
        return { type: 'openSets', sets: [extraPairs[0]], openType: 'pairs' };
      }
    }

    // 4. Meld single tiles onto table sets (leaving at least 1 tile to discard/finish)
    if (rackTiles.length >= 2 && player.openedType !== 'pairs') {
      for (const tile of rackTiles) {
        if (isOkeyTile(tile, okeySpec)) continue;
        for (const ts of state.tableSets) {
          if (ts.type === SET_TYPES.PAIR) continue;
          const meld = canMeldTileOnSet(tile, ts, okeySpec, 'auto');
          if (meld.ok) {
            return {
              type: 'meldTile',
              tileId: tile.id,
              targetSetId: ts.id,
              position: meld.position,
            };
          }
        }
      }
    }
  }

  // 5. Discard safest tile
  const discard = chooseSafeDiscard101(rackTiles, state, playerIndex);
  return { type: 'discardTile', tileId: discard.id };
}

/**
 * Executes a complete 101 Okey bot turn on `bus`.
 * @param {import('../engine/game-bus.js').GameBus} bus
 * @param {number} playerIndex
 * @returns {{ ok: boolean, actionsTaken: string[], finished: boolean }}
 */
export function playBotTurn101(bus, playerIndex) {
  const actionsTaken = [];
  let state = bus.getState();

  if (state.currentTurn !== playerIndex) {
    return { ok: false, actionsTaken, finished: false };
  }

  if (state.phase === TURN_PHASES.DRAW) {
    const drawDecision = decideDraw101(state, playerIndex);
    const drawRes =
      drawDecision.action === 'drawFromDiscard'
        ? bus.drawFromDiscard(playerIndex)
        : bus.drawFromDeck(playerIndex);

    actionsTaken.push(drawDecision.action);
    if (!drawRes.ok || drawRes.deckEmpty) {
      return { ok: drawRes.ok, actionsTaken, finished: Boolean(drawRes.deckEmpty) };
    }
    state = bus.getState();
  }

  if (state.phase !== TURN_PHASES.PLAY) {
    return { ok: false, actionsTaken, finished: false };
  }

  // Execute play-phase actions up to a safe cap
  for (let step = 0; step < 25; step++) {
    state = bus.getState();
    if (state.phase !== TURN_PHASES.PLAY || state.currentTurn !== playerIndex) {
      break;
    }

    const decision = decidePlay101(state, playerIndex);
    let res;

    if (decision.type === 'openSets') {
      res = bus.openSets(playerIndex, decision.sets, decision.openType);
    } else if (decision.type === 'stealOkey') {
      res = bus.stealOkey(playerIndex, decision.targetSetId, decision.replacementTileId);
    } else if (decision.type === 'meldTile') {
      res = bus.meldTile(playerIndex, decision.tileId, decision.targetSetId, decision.position);
    } else if (decision.type === 'finishHand') {
      res = bus.finishHand(playerIndex, decision.discardTileId);
      actionsTaken.push('finishHand');
      return { ok: res.ok, actionsTaken, finished: res.ok };
    } else {
      res = bus.discardTile(playerIndex, decision.tileId);
      actionsTaken.push('discardTile');
      return { ok: res.ok, actionsTaken, finished: false };
    }

    actionsTaken.push(decision.type);
    if (!res.ok) {
      // Safety fallback: discard safest tile if an action unexpectedly failed
      const rackTiles = getRackTiles(bus.getState().players[playerIndex].rack);
      if (rackTiles.length > 0) {
        const fallback = chooseSafeDiscard101(rackTiles, bus.getState(), playerIndex);
        bus.discardTile(playerIndex, fallback.id);
        actionsTaken.push('discardTile');
      }
      break;
    }
  }

  return { ok: true, actionsTaken, finished: false };
}
