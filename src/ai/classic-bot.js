/**
 * Classic Turkish Okey AI Bot decision engine.
 * Pure ES6+ module — no Node or bundler dependencies.
 */

import {
  TURN_PHASES,
} from '../engine/types.js';
import {
  isOkeyTile,
  resolveTileValue,
} from '../engine/deck.js';
import { getRackTiles } from '../engine/rack.js';
import {
  findGostergeInHand,
  findWinningPartition,
  validateGroup,
  validateRun,
} from '../engine/classic-rules.js';

/**
 * Checks if a 15-tile hand can finish immediately by discarding 1 tile.
 * Prefers discarding a real Okey if that also yields a valid finish (-4 bonus).
 * @param {import('../engine/types.js').Tile[]} tiles15
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 * @returns {{ discardTile: import('../engine/types.js').Tile, finishType: 'normal' | 'pairs', sets: Array, discardedOkey: boolean } | null}
 */
export function findBestFinishMove(tiles15, okeySpec) {
  if (!Array.isArray(tiles15) || tiles15.length !== 15) {
    return null;
  }

  // Try Okey discard candidates first for the -4 bonus
  const orderedCandidates = [...tiles15].sort((a, b) => {
    const aOkey = isOkeyTile(a, okeySpec) ? 1 : 0;
    const bOkey = isOkeyTile(b, okeySpec) ? 1 : 0;
    return bOkey - aOkey;
  });

  for (const candidate of orderedCandidates) {
    const remaining14 = tiles15.filter((t) => t.id !== candidate.id);
    const result = findWinningPartition(remaining14, okeySpec);
    if (result.valid) {
      return {
        discardTile: candidate,
        finishType: result.finishType,
        sets: result.sets,
        discardedOkey: isOkeyTile(candidate, okeySpec),
      };
    }
  }

  return null;
}

/**
 * Counts how many valid pairs exist in a hand (including Okey wildcards).
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 * @returns {number}
 */
function countPairs(tiles, okeySpec) {
  const counts = new Map();
  let okeys = 0;

  for (const tile of tiles) {
    const r = resolveTileValue(tile, okeySpec);
    if (r.isOkey) {
      okeys++;
    } else {
      const key = `${r.color}-${r.number}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  let pairs = 0;
  let singletons = 0;
  for (const c of counts.values()) {
    pairs += Math.floor(c / 2);
    if (c % 2 === 1) singletons++;
  }

  const okeyPairs = Math.min(okeys, singletons);
  pairs += okeyPairs;
  const remOkeys = okeys - okeyPairs;
  pairs += Math.floor(remOkeys / 2);

  return pairs;
}

/**
 * Greedily extracts maximal disjoint valid sets (Runs and Groups) from `tiles`
 * to estimate hand strength quickly during AI search.
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 */
function extractGreedySetsAndLeftovers(tiles, okeySpec) {
  const okeys = [];
  const fixed = [];
  for (const tile of tiles) {
    const r = resolveTileValue(tile, okeySpec);
    if (r.isOkey) okeys.push(r);
    else fixed.push(r);
  }

  // Build candidate 3+ tile sets (without okeys first, then with 1 okey)
  const candidates = [];

  // Same-color runs (without okeys) — supports both copies of identical tiles
  const byColor = new Map();
  for (const f of fixed) {
    if (!byColor.has(f.color)) byColor.set(f.color, new Map());
    const numMap = byColor.get(f.color);
    if (!numMap.has(f.number)) numMap.set(f.number, []);
    numMap.get(f.number).push(f.tile);
  }

  for (const numMap of byColor.values()) {
    const nums = Array.from(numMap.keys()).sort((a, b) => a - b);
    for (let copy = 0; copy < 2; copy++) {
      const availNums = nums.filter((n) => numMap.get(n).length > copy);
      let i = 0;
      while (i < availNums.length) {
        let j = i;
        while (j + 1 < availNums.length && availNums[j + 1] === availNums[j] + 1) {
          j++;
        }
        const runLen = j - i + 1;
        if (runLen >= 3) {
          const setTiles = [];
          for (let k = i; k <= j; k++) setTiles.push(numMap.get(availNums[k])[copy]);
          candidates.push({ tiles: setTiles, okeysUsed: 0, score: setTiles.length * 25 });
        }
        i = j + 1;
      }
      if (
        (numMap.get(12)?.length || 0) > copy &&
        (numMap.get(13)?.length || 0) > copy &&
        (numMap.get(1)?.length || 0) > copy
      ) {
        const setTiles = [numMap.get(12)[copy], numMap.get(13)[copy], numMap.get(1)[copy]];
        if (validateRun(setTiles, okeySpec).valid) {
          candidates.push({ tiles: setTiles, okeysUsed: 0, score: 75 });
        }
      }
    }
  }

  // Same-number groups (without okeys) — supports both copies
  const byNumber = new Map();
  for (const f of fixed) {
    if (!byNumber.has(f.number)) byNumber.set(f.number, new Map());
    const colMap = byNumber.get(f.number);
    if (!colMap.has(f.color)) colMap.set(f.color, []);
    colMap.get(f.color).push(f.tile);
  }

  for (const colMap of byNumber.values()) {
    for (let copy = 0; copy < 2; copy++) {
      const setTiles = [];
      for (const arr of colMap.values()) {
        if (arr.length > copy) setTiles.push(arr[copy]);
      }
      if (setTiles.length >= 3 && validateGroup(setTiles, okeySpec).valid) {
        candidates.push({ tiles: setTiles, okeysUsed: 0, score: setTiles.length * 25 });
      }
    }
  }

  // Sort candidates by score descending and pick disjoint sets
  candidates.sort((a, b) => b.score - a.score);
  const usedIds = new Set();
  const chosenSets = [];

  for (const cand of candidates) {
    if (cand.tiles.every((t) => !usedIds.has(t.id))) {
      chosenSets.push(cand.tiles);
      for (const t of cand.tiles) usedIds.add(t.id);
    }
  }

  let leftovers = fixed.filter((f) => !usedIds.has(f.tile.id));
  let remOkeys = okeys.length;

  // Use remaining Okeys to complete 2-tile near-sets
  if (remOkeys > 0 && leftovers.length >= 2) {
    // 1. Try completing 2-tile same-number pairs into 3-tile groups
    const leftByNum = new Map();
    for (const f of leftovers) {
      if (!leftByNum.has(f.number)) leftByNum.set(f.number, new Map());
      if (!leftByNum.get(f.number).has(f.color)) {
        leftByNum.get(f.number).set(f.color, f.tile);
      }
    }
    for (const colMap of leftByNum.values()) {
      if (remOkeys > 0 && colMap.size === 2) {
        const pair = Array.from(colMap.values());
        if (pair.every((t) => !usedIds.has(t.id))) {
          chosenSets.push([...pair, okeys[okeys.length - remOkeys].tile]);
          for (const t of pair) usedIds.add(t.id);
          remOkeys--;
        }
      }
    }
    leftovers = fixed.filter((f) => !usedIds.has(f.tile.id));

    // 2. Try completing 2-tile same-color adjacent or 1-gap runs
    if (remOkeys > 0) {
      const leftByColor = new Map();
      for (const f of leftovers) {
        if (!leftByColor.has(f.color)) leftByColor.set(f.color, new Map());
        if (!leftByColor.get(f.color).has(f.number)) {
          leftByColor.get(f.color).set(f.number, f.tile);
        }
      }
      for (const numMap of leftByColor.values()) {
        if (remOkeys === 0) break;
        const nums = Array.from(numMap.keys()).sort((a, b) => a - b);
        for (let i = 0; i + 1 < nums.length && remOkeys > 0; i++) {
          const diff = nums[i + 1] - nums[i];
          if (diff === 1 || diff === 2) {
            const t1 = numMap.get(nums[i]);
            const t2 = numMap.get(nums[i + 1]);
            if (!usedIds.has(t1.id) && !usedIds.has(t2.id)) {
              chosenSets.push([t1, t2, okeys[okeys.length - remOkeys].tile]);
              usedIds.add(t1.id);
              usedIds.add(t2.id);
              remOkeys--;
            }
          }
        }
      }
      leftovers = fixed.filter((f) => !usedIds.has(f.tile.id));
    }
  }

  return { chosenSets, leftovers, remOkeys };
}

/**
 * Evaluates the strength of a Classic Okey hand (typically 14 tiles).
 * Higher score = closer to winning.
 * @param {import('../engine/types.js').Tile[]} tiles
 * @param {import('../engine/types.js').OkeySpec} okeySpec
 * @returns {number}
 */
export function evaluateClassicHand(tiles, okeySpec) {
  if (tiles.length === 14 && findWinningPartition(tiles, okeySpec).valid) {
    return 100000;
  }

  const { chosenSets, leftovers, remOkeys } = extractGreedySetsAndLeftovers(tiles, okeySpec);

  let setScore = chosenSets.reduce((sum, s) => sum + s.length * 25, 0);
  setScore += remOkeys * 30;

  // Score near-sets among leftovers
  let nearScore = 0;
  const seenPairs = new Set();
  for (let i = 0; i < leftovers.length; i++) {
    const a = leftovers[i];
    for (let j = i + 1; j < leftovers.length; j++) {
      const b = leftovers[j];
      const pairKey = `${i}-${j}`;
      if (seenPairs.has(pairKey)) continue;

      if (a.color === b.color) {
        const diff = Math.abs(a.number - b.number);
        if (diff === 1 || (a.number === 13 && b.number === 1) || (a.number === 1 && b.number === 13)) {
          nearScore += 8;
          seenPairs.add(pairKey);
        } else if (diff === 2 || (a.number === 12 && b.number === 1) || (a.number === 1 && b.number === 12)) {
          nearScore += 4;
          seenPairs.add(pairKey);
        }
      } else if (a.number === b.number) {
        nearScore += 7;
        seenPairs.add(pairKey);
      }
    }
    // Slight preference for middle numbers (easier to form runs)
    if (a.number >= 4 && a.number <= 10) {
      nearScore += 1;
    }
  }

  const runsGroupsScore = setScore + nearScore;

  // Evaluate pairs strategy
  const pairCount = countPairs(tiles, okeySpec);
  const pairsScore = pairCount >= 5 ? pairCount * 42 : pairCount * 12;

  return Math.max(runsGroupsScore, pairsScore);
}

/**
 * Decides whether a Classic Okey bot should draw from the left player's discard pile
 * or from the center deck.
 * @param {Object} state
 * @param {number} playerIndex
 * @returns {{ source: 'discard' | 'deck', tile?: import('../engine/types.js').Tile, reason: string }}
 */
export function decideClassicDraw(state, playerIndex) {
  const player = state.players?.[playerIndex];
  if (!player) {
    return { source: 'deck', reason: 'invalid_player' };
  }

  const prevIndex = (playerIndex + 3) % 4;
  const prevPlayer = state.players[prevIndex];
  const topDiscard =
    prevPlayer && prevPlayer.discards.length > 0
      ? prevPlayer.discards[prevPlayer.discards.length - 1]
      : null;

  if (!topDiscard) {
    return { source: 'deck', reason: 'no_discard_available' };
  }

  const okeySpec = state.okeySpec;
  if (isOkeyTile(topDiscard, okeySpec)) {
    return { source: 'discard', tile: topDiscard, reason: 'okey_tile' };
  }

  const hand14 = getRackTiles(player.rack);
  const hand15 = [...hand14, topDiscard];

  // If taking this tile allows immediate finish, take it!
  if (findBestFinishMove(hand15, okeySpec)) {
    return { source: 'discard', tile: topDiscard, reason: 'immediate_finish' };
  }

  const currentScore = evaluateClassicHand(hand14, okeySpec);

  // Evaluate best 14-tile hand after taking topDiscard and discarding the worst non-Okey tile
  let bestAfterScore = -Infinity;
  for (const candidateDiscard of hand14) {
    if (isOkeyTile(candidateDiscard, okeySpec)) continue;
    const remaining14 = hand15.filter((t) => t.id !== candidateDiscard.id);
    const score = evaluateClassicHand(remaining14, okeySpec);
    if (score > bestAfterScore) {
      bestAfterScore = score;
    }
  }

  if (bestAfterScore >= currentScore + 12) {
    return { source: 'discard', tile: topDiscard, reason: 'improves_hand' };
  }

  return { source: 'deck', reason: 'prefer_deck' };
}

/**
 * Computes a small safety bonus for discarding a tile that has already been discarded
 * by players (less likely to be needed by opponents).
 * @param {import('../engine/types.js').Tile} tile
 * @param {Object} state
 * @returns {number}
 */
function getDiscardSafetyBonus(tile, state) {
  const resolved = resolveTileValue(tile, state.okeySpec);
  let seenCount = 0;
  for (const p of state.players || []) {
    for (const d of p.discards || []) {
      const dr = resolveTileValue(d, state.okeySpec);
      if (dr.color === resolved.color && dr.number === resolved.number) {
        seenCount++;
      }
    }
  }
  return seenCount * 2;
}

/**
 * Decides whether to finish the hand or which tile to discard in Classic Okey.
 * @param {Object} state
 * @param {number} playerIndex
 * @returns {{ action: 'finish' | 'discard', discardTile: import('../engine/types.js').Tile, finishType?: string, sets?: Array }}
 */
export function decideClassicPlay(state, playerIndex) {
  const player = state.players[playerIndex];
  const hand = getRackTiles(player.rack);
  const okeySpec = state.okeySpec;

  if (hand.length === 15) {
    const finishMove = findBestFinishMove(hand, okeySpec);
    if (finishMove) {
      return {
        action: 'finish',
        discardTile: finishMove.discardTile,
        finishType: finishMove.finishType,
        sets: finishMove.sets,
      };
    }
  }

  // Never discard a real Okey unless it's the only option
  const nonOkeys = hand.filter((t) => !isOkeyTile(t, okeySpec));
  const candidates = nonOkeys.length > 0 ? nonOkeys : hand;

  let bestDiscard = candidates[0];
  let bestScore = -Infinity;

  for (const candidate of candidates) {
    const remaining = hand.filter((t) => t.id !== candidate.id);
    const score =
      evaluateClassicHand(remaining, okeySpec) + getDiscardSafetyBonus(candidate, state);
    if (score > bestScore) {
      bestScore = score;
      bestDiscard = candidate;
    }
  }

  return {
    action: 'discard',
    discardTile: bestDiscard,
  };
}

/**
 * Executes a single atomic step of a Classic Okey bot turn (claim gosterge, draw, or finish/discard)
 * so the UI can pace and animate each action smoothly.
 * @param {import('../engine/game-bus.js').GameBus} bus
 * @param {number} playerIndex
 * @returns {{ ok: boolean, done: boolean, actionTaken?: string, tile?: import('../engine/types.js').Tile, error?: string }}
 */
export function executeClassicBotStep(bus, playerIndex) {
  const state = bus.getState();
  if (state.currentTurn !== playerIndex) {
    return { ok: false, done: true, error: 'Not this bot turn.' };
  }

  if (
    !state.gostergeClaimed &&
    state.players.every((p) => p.discards.length === 0) &&
    findGostergeInHand(state.players[playerIndex].rack, state.indicator)
  ) {
    const res = bus.claimGosterge(playerIndex);
    return { ok: res.ok, done: false, actionTaken: 'claimGosterge', error: res.error };
  }

  if (state.phase === TURN_PHASES.DRAW) {
    const drawDecision = decideClassicDraw(state, playerIndex);
    const drawRes =
      drawDecision.source === 'discard'
        ? bus.drawFromDiscard(playerIndex)
        : bus.drawFromDeck(playerIndex);

    if (!drawRes.ok) {
      return { ok: false, done: true, error: drawRes.error };
    }
    const after = bus.getState();
    const ended = after.phase === TURN_PHASES.ROUND_OVER || after.phase === TURN_PHASES.MATCH_OVER;
    return {
      ok: true,
      done: ended,
      actionTaken: ended ? 'deck_empty' : drawDecision.source === 'discard' ? 'drawFromDiscard' : 'drawFromDeck',
      tile: drawRes.tile,
    };
  }

  if (state.phase === TURN_PHASES.PLAY) {
    const playDecision = decideClassicPlay(state, playerIndex);
    if (playDecision.action === 'finish') {
      const res = bus.finishHand(
        playerIndex,
        playDecision.discardTile.id,
        playDecision.sets
      );
      return { ok: res.ok, done: true, actionTaken: 'finish', tile: playDecision.discardTile, error: res.error };
    }

    const res = bus.discardTile(playerIndex, playDecision.discardTile.id);
    return { ok: res.ok, done: true, actionTaken: 'discard', tile: playDecision.discardTile, error: res.error };
  }

  return { ok: false, done: true, error: `Unexpected phase: ${state.phase}` };
}

/**
 * Executes a full Classic Okey bot turn (draw if in DRAW phase, then finish or discard in PLAY phase)
 * against a GameBus instance.
 * @param {import('../engine/game-bus.js').GameBus} bus
 * @param {number} playerIndex
 * @returns {{ ok: boolean, actionTaken?: string, error?: string }}
 */
export function executeClassicBotTurn(bus, playerIndex) {
  let lastRes = { ok: false, error: 'No step taken.' };
  for (let i = 0; i < 4; i++) {
    lastRes = executeClassicBotStep(bus, playerIndex);
    if (!lastRes.ok || lastRes.done) break;
  }
  return lastRes;
}
