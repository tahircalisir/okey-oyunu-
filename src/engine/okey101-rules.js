import {
  MAX_NUMBER,
  MIN_NUMBER,
  OKEY101_VARIANTS,
  SET_TYPES,
  TILE_COLORS,
} from './types.js';
import {
  getTilePointValue,
  isOkeyTile,
  resolveTileValue,
} from './deck.js';

export const OKEY101_PENALTY = 101;
export const OKEY101_UNOPENED_PENALTY = 202;
export const OKEY101_MIN_OPEN_SCORE = 101;
export const OKEY101_MIN_PAIRS = 5;

/**
 * Normalizes a set entry into `{ type, tiles }`.
 * @param {Object | import('./types.js').Tile[]} entry
 * @param {string} [fallbackType='run']
 */
function normalizeSetEntry(entry, fallbackType = SET_TYPES.RUN) {
  if (Array.isArray(entry)) {
    return { type: fallbackType, tiles: entry };
  }
  return {
    type: entry.type || fallbackType,
    tiles: Array.isArray(entry.tiles) ? entry.tiles : [],
  };
}

/**
 * Evaluates whether `tiles` form a valid 101 Okey run (same color, consecutive 1..13, no 12-13-1 wrap).
 * Returns assigned `(color, number)` for every tile, including Okeys.
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 */
export function validateRun(tiles, okeySpec) {
  if (!Array.isArray(tiles) || tiles.length < 3 || tiles.length > MAX_NUMBER) {
    return { ok: false, error: 'Seri en az 3, en fazla 13 taştan oluşmalıdır.' };
  }

  const resolved = tiles.map((t) => resolveTileValue(t, okeySpec));
  const nonOkeys = resolved.filter((r) => !r.isOkey);
  const okeyCount = resolved.length - nonOkeys.length;

  if (nonOkeys.length === 0) {
    return { ok: false, error: 'Seride en az bir normal taş bulunmalıdır.' };
  }

  const targetColor = nonOkeys[0].color;
  const seenNumbers = new Set();

  for (const r of nonOkeys) {
    if (r.color !== targetColor) {
      return { ok: false, error: 'Serideki tüm taşlar aynı renkte olmalıdır.' };
    }
    if (seenNumbers.has(r.number)) {
      return { ok: false, error: 'Seride aynı sayıdan birden fazla taş olamaz.' };
    }
    seenNumbers.add(r.number);
  }

  const len = tiles.length;

  for (let start = MAX_NUMBER - len + 1; start >= MIN_NUMBER; start--) {
    const seq = [];
    for (let i = 0; i < len; i++) {
      seq.push(start + i);
    }

    const seqSet = new Set(seq);
    let allMatch = true;
    for (const num of seenNumbers) {
      if (!seqSet.has(num)) {
        allMatch = false;
        break;
      }
    }

    if (!allMatch) continue;

    // Assign exact numbers to non-Okeys and remaining sequence numbers to Okeys
    const missingNumbers = seq.filter((n) => !seenNumbers.has(n));
    if (missingNumbers.length !== okeyCount) continue;

    let missingIdx = 0;
    const assignments = resolved.map((r) => {
      if (!r.isOkey) {
        return {
          tile: r.tile,
          color: r.color,
          number: r.number,
          isOkey: false,
        };
      }
      const assignedNumber = missingNumbers[missingIdx++];
      return {
        tile: r.tile,
        color: targetColor,
        number: assignedNumber,
        isOkey: true,
      };
    });

    // Order tiles according to `seq` for clean display / melding
    const byNumber = new Map();
    for (const a of assignments) {
      byNumber.set(a.number, a);
    }
    const orderedAssignments = seq.map((n) => byNumber.get(n));
    const points = seq.reduce((sum, n) => sum + n, 0);

    return {
      ok: true,
      type: SET_TYPES.RUN,
      points,
      assignments: orderedAssignments,
      orderedTiles: orderedAssignments.map((a) => a.tile),
    };
  }

  return { ok: false, error: 'Taşlar ardışık geçerli bir seri oluşturmuyor.' };
}

/**
 * Evaluates whether `tiles` form a valid 101 Okey group (3 or 4 tiles, same number, distinct colors).
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 */
export function validateGroup(tiles, okeySpec) {
  if (!Array.isArray(tiles) || tiles.length < 3 || tiles.length > TILE_COLORS.length) {
    return { ok: false, error: 'Per en az 3, en fazla 4 taştan oluşmalıdır.' };
  }

  const resolved = tiles.map((t) => resolveTileValue(t, okeySpec));
  const nonOkeys = resolved.filter((r) => !r.isOkey);

  if (nonOkeys.length === 0) {
    return { ok: false, error: 'Perde en az bir normal taş bulunmalıdır.' };
  }

  const targetNumber = nonOkeys[0].number;
  const usedColors = new Set();

  for (const r of nonOkeys) {
    if (r.number !== targetNumber) {
      return { ok: false, error: 'Perdeki tüm taşların sayıları aynı olmalıdır.' };
    }
    if (usedColors.has(r.color)) {
      return { ok: false, error: 'Perde aynı renkten birden fazla taş olamaz.' };
    }
    usedColors.add(r.color);
  }

  const availableColors = TILE_COLORS.filter((c) => !usedColors.has(c));
  let colorIdx = 0;

  const assignments = resolved.map((r) => {
    if (!r.isOkey) {
      return {
        tile: r.tile,
        color: r.color,
        number: r.number,
        isOkey: false,
      };
    }
    return {
      tile: r.tile,
      color: availableColors[colorIdx++],
      number: targetNumber,
      isOkey: true,
    };
  });

  const points = targetNumber * tiles.length;

  return {
    ok: true,
    type: SET_TYPES.GROUP,
    points,
    assignments,
    orderedTiles: tiles.slice(),
  };
}

/**
 * Evaluates whether `tiles` form a valid pair (2 tiles of identical color and number, or with Okey).
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 */
export function validatePair(tiles, okeySpec) {
  if (!Array.isArray(tiles) || tiles.length !== 2) {
    return { ok: false, error: 'Çift tam olarak 2 taştan oluşmalıdır.' };
  }

  const [r0, r1] = tiles.map((t) => resolveTileValue(t, okeySpec));

  if (r0.isOkey && r1.isOkey) {
    const assignments = [
      { tile: r0.tile, color: okeySpec.color, number: okeySpec.number, isOkey: true },
      { tile: r1.tile, color: okeySpec.color, number: okeySpec.number, isOkey: true },
    ];
    return {
      ok: true,
      type: SET_TYPES.PAIR,
      points: okeySpec.number * 2,
      assignments,
      orderedTiles: tiles.slice(),
    };
  }

  if (r0.isOkey || r1.isOkey) {
    const normal = r0.isOkey ? r1 : r0;
    const assignments = [r0, r1].map((r) => ({
      tile: r.tile,
      color: normal.color,
      number: normal.number,
      isOkey: r.isOkey,
    }));
    return {
      ok: true,
      type: SET_TYPES.PAIR,
      points: normal.number * 2,
      assignments,
      orderedTiles: tiles.slice(),
    };
  }

  if (r0.color !== r1.color || r0.number !== r1.number) {
    return { ok: false, error: 'Çiftteki taşlar aynı renk ve aynı sayı olmalıdır.' };
  }

  const assignments = [r0, r1].map((r) => ({
    tile: r.tile,
    color: r.color,
    number: r.number,
    isOkey: false,
  }));

  return {
    ok: true,
    type: SET_TYPES.PAIR,
    points: r0.number * 2,
    assignments,
    orderedTiles: tiles.slice(),
  };
}

/**
 * Validates a set (either explicit type or auto-detecting run vs group).
 * @param {Object | import('./types.js').Tile[]} setEntry
 * @param {import('./types.js').OkeySpec} okeySpec
 */
export function validateSet(setEntry, okeySpec) {
  const { type, tiles } = normalizeSetEntry(setEntry);

  if (type === SET_TYPES.PAIR) {
    return validatePair(tiles, okeySpec);
  }
  if (type === SET_TYPES.RUN) {
    const runRes = validateRun(tiles, okeySpec);
    if (runRes.ok) return runRes;
    // Fallback to group if caller left default 'run' type on a group
    if (!setEntry.type || setEntry.type === SET_TYPES.RUN) {
      const grpRes = validateGroup(tiles, okeySpec);
      if (grpRes.ok) return grpRes;
    }
    return runRes;
  }
  if (type === SET_TYPES.GROUP) {
    return validateGroup(tiles, okeySpec);
  }

  const runRes = validateRun(tiles, okeySpec);
  if (runRes.ok) return runRes;
  return validateGroup(tiles, okeySpec);
}

/**
 * Calculates total face-value points of a set (Okeys take the value of the tile they represent).
 * @param {Object | import('./types.js').Tile[]} setEntry
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {number}
 */
export function calculateSetPoints(setEntry, okeySpec) {
  const res = validateSet(setEntry, okeySpec);
  return res.ok ? res.points : 0;
}

/**
 * Calculates total penalty points of remaining tiles in a player's hand.
 * @param {import('./types.js').Tile[]} tiles
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {number}
 */
export function calculateHandPenalty(tiles, okeySpec) {
  if (!Array.isArray(tiles)) return 0;
  return tiles.reduce(
    (sum, tile) => sum + (isOkeyTile(tile, okeySpec) ? OKEY101_PENALTY : getTilePointValue(tile, okeySpec)),
    0
  );
}

/**
 * Checks whether `tile` can be melded onto `targetSet`.
 * Supports adding to start/end of a run or adding the 4th color to a 3-tile group.
 * @param {import('./types.js').Tile} tile
 * @param {import('./types.js').TableSet} targetSet
 * @param {import('./types.js').OkeySpec} okeySpec
 * @param {'auto' | 'start' | 'end'} [position='auto']
 */
export function canMeldTileOnSet(tile, targetSet, okeySpec, position = 'auto') {
  if (!tile || !targetSet || !Array.isArray(targetSet.tiles)) {
    return { ok: false, error: 'Geçersiz taş veya hedef per.' };
  }

  if (targetSet.type === SET_TYPES.PAIR) {
    return { ok: false, error: 'Çiftlerin üzerine taş işlenemez.' };
  }

  if (targetSet.type === SET_TYPES.GROUP) {
    if (targetSet.tiles.length >= TILE_COLORS.length) {
      return { ok: false, error: '4 taşlı pere daha fazla taş işlenemez.' };
    }
    const candidate = [...targetSet.tiles, tile];
    const check = validateGroup(candidate, okeySpec);
    if (!check.ok) {
      return { ok: false, error: check.error };
    }
    return { ok: true, updatedTiles: check.orderedTiles, position: 'end' };
  }

  // Run melding: try start or end depending on `position`
  const tryPositions =
    position === 'start'
      ? ['start']
      : position === 'end'
        ? ['end']
        : ['end', 'start'];

  for (const pos of tryPositions) {
    const candidate =
      pos === 'start' ? [tile, ...targetSet.tiles] : [...targetSet.tiles, tile];
    const check = validateRun(candidate, okeySpec);
    if (check.ok) {
      return { ok: true, updatedTiles: check.orderedTiles, position: pos };
    }
  }

  return { ok: false, error: 'Bu taş seçilen seriye işlenemiyor.' };
}

/**
 * Checks whether `replacementTile` can steal an Okey from `targetSet`.
 * @param {import('./types.js').Tile} replacementTile
 * @param {import('./types.js').TableSet} targetSet
 * @param {import('./types.js').OkeySpec} okeySpec
 */
export function canStealOkeyFromSet(replacementTile, targetSet, okeySpec) {
  if (!replacementTile || !targetSet || !Array.isArray(targetSet.tiles)) {
    return { ok: false, error: 'Geçersiz taş veya hedef per.' };
  }

  if (targetSet.type === SET_TYPES.PAIR) {
    return { ok: false, error: 'Çiftlerden okey çalınamaz.' };
  }

  if (isOkeyTile(replacementTile, okeySpec)) {
    return { ok: false, error: 'Okey taşı ile yerden okey çalınamaz.' };
  }

  const setCheck = validateSet(targetSet, okeySpec);
  if (!setCheck.ok) {
    return { ok: false, error: 'Hedef per geçerli değil.' };
  }

  // Try replacing any real Okey in the set with replacementTile and validate the resulting set.
  // This naturally handles both missing colors in a 3-tile group and both valid ends of a run.
  for (let idx = 0; idx < targetSet.tiles.length; idx++) {
    const t = targetSet.tiles[idx];
    if (!isOkeyTile(t, okeySpec)) continue;

    const candidate = targetSet.tiles.map((orig, i) => (i === idx ? replacementTile : orig));
    const recheck = validateSet({ type: targetSet.type || setCheck.type, tiles: candidate }, okeySpec);
    if (recheck.ok) {
      return {
        ok: true,
        stolenOkey: t,
        updatedTiles: recheck.orderedTiles || candidate,
      };
    }
  }

  return { ok: false, error: 'Bu taş yerdeki perdeki okeyin gerçek değeriyle eşleşmiyor.' };
}

/**
 * Returns the minimum required opening score for the current table state.
 * @param {Object} state
 * @returns {number}
 */
export function getRequiredOpeningScore(state) {
  if (state.variant !== OKEY101_VARIANTS.FOLDING) {
    return OKEY101_MIN_OPEN_SCORE;
  }
  const someoneOpenedSets = state.players.some(
    (p) => p.hasOpened && p.openedType === 'sets'
  );
  if (!someoneOpenedSets) {
    return OKEY101_MIN_OPEN_SCORE;
  }
  return Math.max(OKEY101_MIN_OPEN_SCORE, (state.highestOpeningScore || OKEY101_MIN_OPEN_SCORE) + 1);
}

/**
 * Returns the minimum required pair count to open pairs for the current table state.
 * @param {Object} state
 * @returns {number}
 */
export function getRequiredOpeningPairs(state) {
  if (state.variant !== OKEY101_VARIANTS.FOLDING) {
    return OKEY101_MIN_PAIRS;
  }
  const someoneOpenedPairs =
    (state.highestOpeningPairs || 0) >= OKEY101_MIN_PAIRS ||
    state.players.some((p) => p.hasOpened && p.openedType === 'pairs');
  if (!someoneOpenedPairs) {
    return OKEY101_MIN_PAIRS;
  }
  return Math.max(OKEY101_MIN_PAIRS, (state.highestOpeningPairs || OKEY101_MIN_PAIRS) + 1);
}

/**
 * Creates the 101 Okey rule engine compatible with `GameBus`.
 */
export function createOkey101RuleEngine() {
  return {
    /**
     * Validates opening sets (or pairs) for a player.
     */
    validateOpenSets(state, playerIndex, sets, openType = 'sets') {
      const player = state.players[playerIndex];
      const okeySpec = state.okeySpec;

      if (!Array.isArray(sets) || sets.length === 0) {
        return { ok: false, error: 'Açılacak per bulunamadı.' };
      }

      // Prevent duplicate tile usage across sets
      const seenIds = new Set();
      for (const s of sets) {
        for (const t of s.tiles || []) {
          if (seenIds.has(t.id)) {
            return { ok: false, error: 'Aynı taş birden fazla perde kullanılamaz.', penalty: OKEY101_PENALTY };
          }
          seenIds.add(t.id);
        }
      }

      if (player.hasOpened && player.openedType && player.openedType !== openType) {
        return {
          ok: false,
          error:
            player.openedType === 'pairs'
              ? 'Çift açan oyuncu seri/per açamaz.'
              : 'Seri açan oyuncu çift açamaz.',
        };
      }

      if (openType === 'pairs') {
        const requiredPairs = getRequiredOpeningPairs(state);
        if (!player.hasOpened && sets.length < requiredPairs) {
          return {
            ok: false,
            error: `Çift açmak için en az ${requiredPairs} çift gereklidir.`,
            penalty: OKEY101_PENALTY,
          };
        }

        let totalScore = 0;
        for (const entry of sets) {
          const norm = normalizeSetEntry(entry, SET_TYPES.PAIR);
          const check = validatePair(norm.tiles, okeySpec);
          if (!check.ok) {
            return { ok: false, error: check.error, penalty: OKEY101_PENALTY };
          }
          totalScore += check.points;
        }

        return { ok: true, score: totalScore };
      }

      // Opening sets ('sets')
      let totalScore = 0;
      for (const entry of sets) {
        if (normalizeSetEntry(entry).type === SET_TYPES.PAIR) {
          return { ok: false, error: 'Seri açılışında çift kullanılamaz.', penalty: OKEY101_PENALTY };
        }
        const check = validateSet(entry, okeySpec);
        if (!check.ok) {
          return { ok: false, error: check.error, penalty: OKEY101_PENALTY };
        }
        // Normalize detected type back onto the entry so GameBus stores accurate type
        if (typeof entry === 'object' && !Array.isArray(entry)) {
          entry.type = check.type;
          entry.tiles = check.orderedTiles || entry.tiles;
        }
        totalScore += check.points;
      }

      if (!player.hasOpened) {
        const required = getRequiredOpeningScore(state);
        if (totalScore < required) {
          return {
            ok: false,
            error: `El açmak için en az ${required} puan gereklidir (mevcut: ${totalScore}).`,
            penalty: OKEY101_PENALTY,
          };
        }
      }

      return { ok: true, score: totalScore };
    },

    /**
     * Validates melding a single tile onto a table set.
     */
    validateMeld(state, playerIndex, tile, targetSet, position = 'auto') {
      const player = state.players[playerIndex];
      if (!player.hasOpened) {
        return { ok: false, error: 'Yere taş işlemek için önce elinizi açmalısınız.' };
      }
      if (player.openedType === 'pairs') {
        return { ok: false, error: 'Çift açan oyuncu yerdeki serilere taş işleyemez.' };
      }
      return canMeldTileOnSet(tile, targetSet, state.okeySpec, position);
    },

    /**
     * Validates stealing an Okey from a table set by placing its exact replacement tile.
     */
    validateStealOkey(state, playerIndex, targetSet, replacementTile) {
      const player = state.players[playerIndex];
      if (!player.hasOpened) {
        return { ok: false, error: 'Yerden okey çalmak için önce elinizi açmalısınız.' };
      }
      if (player.openedType === 'pairs') {
        return { ok: false, error: 'Çift açan oyuncu yerden okey çalamaz.' };
      }
      return canStealOkeyFromSet(replacementTile, targetSet, state.okeySpec);
    },

    /**
     * Checks discard penalties (+101 for discarding a playable tile or an Okey).
     */
    onDiscard(state, playerIndex, tile) {
      if (!tile || !state.okeySpec) return { penalty: 0 };

      if (isOkeyTile(tile, state.okeySpec)) {
        return { penalty: OKEY101_PENALTY, reason: 'okey_discard' };
      }

      for (const ts of state.tableSets) {
        if (ts.type === SET_TYPES.PAIR) continue;
        const meldCheck = canMeldTileOnSet(tile, ts, state.okeySpec, 'auto');
        if (meldCheck.ok) {
          return { penalty: OKEY101_PENALTY, reason: 'isler_tas' };
        }
      }

      return { penalty: 0 };
    },

    /**
     * Validates finishing the hand.
     */
    validateFinish(state, playerIndex, discardTileId = null, arrangement = null) {
      const player = state.players[playerIndex];
      const rackTiles = player.rack.slots.filter((t) => t !== null);
      const okeySpec = state.okeySpec;

      let discardTile = null;
      let remainingTiles = rackTiles;

      if (discardTileId) {
        const idx = rackTiles.findIndex((t) => t.id === discardTileId);
        if (idx === -1) {
          return { ok: false, error: 'Atılacak bitiş taşı ıstakada bulunamadı.' };
        }
        discardTile = rackTiles[idx];
        remainingTiles = rackTiles.filter((_, i) => i !== idx);
      }

      if (remainingTiles.length === 0) {
        if (!player.hasOpened) {
          return { ok: false, error: 'Bitmek için elinizi açmış olmalısınız.' };
        }
        if (player.openedType !== 'pairs' && !discardTile) {
          return { ok: false, error: 'Seri/per bitişinde atılacak son 1 taş seçilmelidir.' };
        }
        const finishType =
          discardTile && isOkeyTile(discardTile, okeySpec)
            ? 'okey'
            : player.openedType === 'pairs'
              ? 'pairs'
              : 'normal';
        return { ok: true, finishType };
      }

      // If player provided an arrangement covering all remaining tiles
      if (Array.isArray(arrangement) && arrangement.length > 0) {
        const arrTileIds = [];
        for (const entry of arrangement) {
          const norm = normalizeSetEntry(entry);
          for (const t of norm.tiles) {
            arrTileIds.push(t.id);
          }
        }

        const remainingIds = new Set(remainingTiles.map((t) => t.id));
        if (
          arrTileIds.length !== remainingTiles.length ||
          arrTileIds.some((id) => !remainingIds.has(id))
        ) {
          return { ok: false, error: 'Dizilim ıstakadaki kalan tüm taşları kapsamıyor.' };
        }

        const isPairs = arrangement.every(
          (entry) => normalizeSetEntry(entry).type === SET_TYPES.PAIR
        );
        if (!isPairs && !discardTile) {
          return { ok: false, error: 'Seri/per bitişinde atılacak son 1 taş seçilmelidir.' };
        }
        const openCheck = this.validateOpenSets(
          state,
          playerIndex,
          arrangement,
          isPairs ? 'pairs' : 'sets'
        );

        if (!openCheck.ok) {
          return { ok: false, error: openCheck.error };
        }

        const finishType =
          discardTile && isOkeyTile(discardTile, okeySpec)
            ? 'okey'
            : isPairs
              ? 'pairs'
              : !player.hasOpened
                ? 'elden'
                : 'normal';
        return { ok: true, finishType };
      }

      return {
        ok: false,
        error: `Bitmek için ıstakada yalnızca atılacak taş kalmalıdır (kalan: ${remainingTiles.length}).`,
      };
    },

    /**
     * Calculates end-of-round penalty scores for all 4 players.
     */
    calculateRoundScores(state, winnerIndex, finishInfo = {}) {
      const finishType = finishInfo.finishType || 'normal';
      const multiplier =
        finishType === 'okey' || finishType === 'pairs' || finishType === 'elden' ? 2 : 1;
      const okeySpec = state.okeySpec;
      const hasWinner = winnerIndex !== null && winnerIndex !== undefined;

      const deltas = [];
      const scores = [];
      const details = [];

      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        const rackTiles = p.rack.slots.filter((t) => t !== null);
        const handPoints = calculateHandPenalty(rackTiles, okeySpec);
        const inRoundPenalty = p.penaltyPoints || 0;

        let delta = 0;
        if (hasWinner && winnerIndex === i) {
          delta = -OKEY101_PENALTY * multiplier + inRoundPenalty;
        } else if (hasWinner) {
          const basePenalty = p.hasOpened ? handPoints : OKEY101_UNOPENED_PENALTY;
          delta = basePenalty * multiplier + inRoundPenalty;
        } else {
          delta = handPoints + inRoundPenalty;
        }

        deltas.push(delta);
        scores.push((p.score || 0) + delta);
        details.push({
          playerIndex: i,
          handPoints,
          inRoundPenalty,
          multiplier: hasWinner && winnerIndex === i ? 1 : multiplier,
          delta,
          newScore: (p.score || 0) + delta,
        });
      }

      return { scores, deltas, details };
    },
  };
}

export const okey101RuleEngine = createOkey101RuleEngine();
