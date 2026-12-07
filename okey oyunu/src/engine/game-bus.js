import {
  ACTION_TYPES,
  GAME_MODES,
  OKEY101_VARIANTS,
  RACK_CONFIG,
  SET_TYPES,
  TURN_PHASES,
} from './types.js';
import {
  computeOkeySpec,
  createDeck,
  dealTiles,
  selectIndicatorTile,
  shuffleDeck,
} from './deck.js';
import {
  addTileToRack,
  autoSortPairs,
  autoSortRuns,
  createRack,
  findTileSlot,
  getRackTiles,
  moveTile,
  populateRack,
  removeTileFromRack,
} from './rack.js';

function defaultPlayers() {
  return [
    { id: 'player-0', name: 'Sen', isBot: false },
    { id: 'player-1', name: 'Bot 1', isBot: true },
    { id: 'player-2', name: 'Bot 2', isBot: true },
    { id: 'player-3', name: 'Bot 3', isBot: true },
  ];
}

let setIdCounter = 1;
function nextSetId() {
  return `set-${setIdCounter++}`;
}

/**
 * Multiplayer-ready, action-based game state manager and event bus.
 */
export class GameBus {
  /**
   * @param {Object} [options]
   * @param {import('./types.js').GameMode} [options.mode='classic']
   * @param {import('./types.js').Okey101Variant} [options.variant='flat']
   * @param {number} [options.totalRounds=5]
   * @param {number | null} [options.rackSlots=null]
   * @param {{ id: string, name: string, isBot: boolean }[]} [options.players]
   * @param {Record<string, Object>} [options.ruleEngines]
   * @param {() => number} [options.rng=Math.random]
   */
  constructor(options = {}) {
    this._listeners = new Set();
    this._ruleEngines = new Map();
    this._rng = options.rng || Math.random;

    if (options.ruleEngines) {
      for (const [mode, engine] of Object.entries(options.ruleEngines)) {
        if (engine) this._ruleEngines.set(mode, engine);
      }
    }

    this._state = this._createInitialState(options);
  }

  /**
   * @param {Object} options
   * @returns {Object}
   */
  _createInitialState(options = {}) {
    const mode = options.mode || GAME_MODES.CLASSIC;
    const variant = options.variant || OKEY101_VARIANTS.FLAT;
    const totalRounds = options.totalRounds ?? 5;
    const rackSlots = options.rackSlots ?? null;
    const rawPlayers = options.players && options.players.length === 4
      ? options.players
      : defaultPlayers();

    const players = rawPlayers.map((p, index) => ({
      index,
      id: p.id || `player-${index}`,
      name: p.name || `Oyuncu ${index + 1}`,
      isBot: Boolean(p.isBot),
      rack: createRack(mode, rackSlots),
      discards: [],
      score: mode === GAME_MODES.CLASSIC ? 20 : 0,
      penaltyPoints: 0,
      hasOpened: false,
      openedType: null,
    }));

    return {
      mode,
      variant,
      rackSlots,
      round: 0,
      totalRounds,
      starterIndex: 0,
      currentTurn: 0,
      phase: TURN_PHASES.IDLE,
      deck: [],
      indicator: null,
      okeySpec: null,
      players,
      tableSets: [],
      lastDiscard: null,
      drewFromDiscardThisTurn: null,
      highestOpeningScore: variant === OKEY101_VARIANTS.FOLDING ? 101 : 101,
      winnerIndex: null,
      roundSummary: null,
      actionLog: [],
    };
  }

  /**
   * Registers a rule engine for a specific mode ('classic' or '101').
   * @param {string} mode
   * @param {Object} engine
   */
  registerRuleEngine(mode, engine) {
    this._ruleEngines.set(mode, engine);
  }

  /**
   * @returns {Object | undefined}
   */
  _getRuleEngine() {
    return this._ruleEngines.get(this._state.mode);
  }

  /**
   * Subscribes to all bus events. Returns an unsubscribe function.
   * @param {(event: Object) => void} listener
   * @returns {() => void}
   */
  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /**
   * @param {Object} event
   */
  _emit(event) {
    for (const listener of this._listeners) {
      listener(event);
    }
  }

  /**
   * Returns the full current game state.
   * @returns {Object}
   */
  getState() {
    return this._state;
  }

  /**
   * Returns a multiplayer-safe public state for a specific player,
   * masking other players' rack tiles and hidden deck tiles.
   * @param {number} playerIndex
   * @returns {Object}
   */
  getPublicStateForPlayer(playerIndex) {
    const s = this._state;
    return {
      ...s,
      deck: { count: s.deck.length },
      players: s.players.map((p) => {
        if (p.index === playerIndex) {
          return p;
        }
        return {
          ...p,
          rack: {
            ...p.rack,
            slots: [],
            tileCount: getRackTiles(p.rack).length,
          },
        };
      }),
    };
  }

  /**
   * Resets the match with optional new configuration.
   * @param {Object} [newConfig]
   */
  resetMatch(newConfig = {}) {
    this._state = this._createInitialState({
      mode: newConfig.mode ?? this._state.mode,
      variant: newConfig.variant ?? this._state.variant,
      totalRounds: newConfig.totalRounds ?? this._state.totalRounds,
      rackSlots: newConfig.rackSlots ?? this._state.rackSlots,
      players: newConfig.players ?? this._state.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
      })),
    });
    this._emit({ type: 'matchReset', state: this._state });
    return this._state;
  }

  /**
   * Central action dispatcher. Every state mutation goes through here,
   * making it ready for local bots or remote multiplayer action sync.
   * @param {Object} action
   * @returns {{ ok: boolean, state: Object, error?: string, [key: string]: any }}
   */
  dispatch(action) {
    if (!action || !action.type) {
      return { ok: false, state: this._state, error: 'Action type is required.' };
    }

    let result;
    switch (action.type) {
      case ACTION_TYPES.START_ROUND:
        result = this._handleStartRound(action);
        break;
      case ACTION_TYPES.DRAW_FROM_DECK:
        result = this._handleDrawFromDeck(action);
        break;
      case ACTION_TYPES.DRAW_FROM_DISCARD:
        result = this._handleDrawFromDiscard(action);
        break;
      case ACTION_TYPES.DISCARD_TILE:
        result = this._handleDiscardTile(action);
        break;
      case ACTION_TYPES.OPEN_SETS:
        result = this._handleOpenSets(action);
        break;
      case ACTION_TYPES.MELD_TILE:
        result = this._handleMeldTile(action);
        break;
      case ACTION_TYPES.STEAL_OKEY:
        result = this._handleStealOkey(action);
        break;
      case ACTION_TYPES.FINISH_HAND:
        result = this._handleFinishHand(action);
        break;
      case ACTION_TYPES.MOVE_RACK_TILE:
        result = this._handleMoveRackTile(action);
        break;
      case ACTION_TYPES.SORT_RACK_RUNS:
        result = this._handleSortRack(action, 'runs');
        break;
      case ACTION_TYPES.SORT_RACK_PAIRS:
        result = this._handleSortRack(action, 'pairs');
        break;
      default:
        return { ok: false, state: this._state, error: `Unknown action type: ${action.type}` };
    }

    if (result.ok) {
      const logEntry = {
        type: action.type,
        playerIndex: action.playerIndex ?? null,
        timestamp: Date.now(),
      };
      this._state.actionLog = [...this._state.actionLog.slice(-99), logEntry];
      this._emit({ type: action.type, action, result, state: this._state });
      this._emit({ type: 'stateChange', action, result, state: this._state });
    } else {
      this._emit({ type: 'actionError', action, error: result.error, state: this._state });
    }

    return { ...result, state: this._state };
  }

  // --- Convenience action helpers ---

  startRound(options = {}) {
    return this.dispatch({ type: ACTION_TYPES.START_ROUND, ...options });
  }

  drawFromDeck(playerIndex) {
    return this.dispatch({ type: ACTION_TYPES.DRAW_FROM_DECK, playerIndex });
  }

  drawFromDiscard(playerIndex) {
    return this.dispatch({ type: ACTION_TYPES.DRAW_FROM_DISCARD, playerIndex });
  }

  discardTile(playerIndex, tileId) {
    return this.dispatch({ type: ACTION_TYPES.DISCARD_TILE, playerIndex, tileId });
  }

  openSets(playerIndex, sets, openType = 'sets') {
    return this.dispatch({ type: ACTION_TYPES.OPEN_SETS, playerIndex, sets, openType });
  }

  meldTile(playerIndex, tileId, targetSetId, position = 'auto') {
    return this.dispatch({
      type: ACTION_TYPES.MELD_TILE,
      playerIndex,
      tileId,
      targetSetId,
      position,
    });
  }

  stealOkey(playerIndex, targetSetId, replacementTileId) {
    return this.dispatch({
      type: ACTION_TYPES.STEAL_OKEY,
      playerIndex,
      targetSetId,
      replacementTileId,
    });
  }

  finishHand(playerIndex, discardTileId = null, arrangement = null) {
    return this.dispatch({
      type: ACTION_TYPES.FINISH_HAND,
      playerIndex,
      discardTileId,
      arrangement,
    });
  }

  moveRackTile(playerIndex, fromIndex, toIndex) {
    return this.dispatch({
      type: ACTION_TYPES.MOVE_RACK_TILE,
      playerIndex,
      fromIndex,
      toIndex,
    });
  }

  sortRackRuns(playerIndex) {
    return this.dispatch({ type: ACTION_TYPES.SORT_RACK_RUNS, playerIndex });
  }

  sortRackPairs(playerIndex) {
    return this.dispatch({ type: ACTION_TYPES.SORT_RACK_PAIRS, playerIndex });
  }

  // --- Internal handlers ---

  _handleStartRound(action) {
    const s = this._state;
    if (s.phase === TURN_PHASES.MATCH_OVER) {
      return { ok: false, error: 'Match is already over. Reset match to start again.' };
    }

    const round = s.round + 1;
    const starterIndex =
      typeof action.starterIndex === 'number'
        ? action.starterIndex
        : round === 1
          ? 0
          : (s.starterIndex + 1) % 4;

    const shuffled = shuffleDeck(createDeck(), this._rng);
    const { indicator, remainingDeck: deckAfterIndicator } = selectIndicatorTile(shuffled);
    const okeySpec = computeOkeySpec(indicator);

    const rackCfg = RACK_CONFIG[s.mode] || RACK_CONFIG[GAME_MODES.CLASSIC];
    const { hands, remainingDeck } = dealTiles(
      deckAfterIndicator,
      4,
      rackCfg.initialTiles,
      starterIndex
    );

    const players = s.players.map((p, idx) => ({
      ...p,
      rack: populateRack(createRack(s.mode, s.rackSlots), hands[idx]),
      discards: [],
      penaltyPoints: 0,
      hasOpened: false,
      openedType: null,
    }));

    this._state = {
      ...s,
      round,
      starterIndex,
      currentTurn: starterIndex,
      phase: TURN_PHASES.PLAY,
      deck: remainingDeck,
      indicator,
      okeySpec,
      players,
      tableSets: [],
      lastDiscard: null,
      drewFromDiscardThisTurn: null,
      highestOpeningScore: 101,
      winnerIndex: null,
      roundSummary: null,
    };

    return { ok: true, round, starterIndex, indicator, okeySpec };
  }

  _handleDrawFromDeck({ playerIndex }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.DRAW) {
      return { ok: false, error: 'Cannot draw from deck in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }

    if (s.deck.length === 0) {
      const ruleEngine = this._getRuleEngine();
      const scoreInfo = ruleEngine?.calculateRoundScores
        ? ruleEngine.calculateRoundScores(s, null, { reason: 'deck_empty' })
        : null;

      const players = s.players.map((p, idx) =>
        scoreInfo?.scores ? { ...p, score: scoreInfo.scores[idx] } : p
      );

      this._state = {
        ...s,
        players,
        phase: s.round >= s.totalRounds ? TURN_PHASES.MATCH_OVER : TURN_PHASES.ROUND_OVER,
        winnerIndex: null,
        roundSummary: { reason: 'deck_empty', ...(scoreInfo || {}) },
      };
      return { ok: true, deckEmpty: true };
    }

    const deck = s.deck.slice();
    const tile = deck.shift();
    const players = s.players.slice();
    players[playerIndex] = {
      ...players[playerIndex],
      rack: addTileToRack(players[playerIndex].rack, tile),
    };

    this._state = {
      ...s,
      deck,
      players,
      phase: TURN_PHASES.PLAY,
      drewFromDiscardThisTurn: null,
    };

    return { ok: true, tile };
  }

  _handleDrawFromDiscard({ playerIndex }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.DRAW) {
      return { ok: false, error: 'Cannot draw from discard in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }

    const prevIndex = (playerIndex + 3) % 4;
    const prevPlayer = s.players[prevIndex];
    if (!prevPlayer || prevPlayer.discards.length === 0) {
      return { ok: false, error: 'Previous player has no discarded tile.' };
    }

    const prevDiscards = prevPlayer.discards.slice();
    const tile = prevDiscards.pop();

    const players = s.players.slice();
    players[prevIndex] = { ...prevPlayer, discards: prevDiscards };
    players[playerIndex] = {
      ...players[playerIndex],
      rack: addTileToRack(players[playerIndex].rack, tile),
    };

    this._state = {
      ...s,
      players,
      phase: TURN_PHASES.PLAY,
      drewFromDiscardThisTurn: tile,
      lastDiscard:
        s.lastDiscard && s.lastDiscard.playerIndex === prevIndex ? null : s.lastDiscard,
    };

    return { ok: true, tile, fromPlayerIndex: prevIndex };
  }

  _handleDiscardTile({ playerIndex, tileId }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.PLAY) {
      return { ok: false, error: 'Cannot discard in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }

    const player = s.players[playerIndex];
    const { rack: nextRack, tile } = removeTileFromRack(player.rack, tileId);
    if (!tile) {
      return { ok: false, error: `Tile ${tileId} not found on rack.` };
    }

    const ruleEngine = this._getRuleEngine();
    let penalty = 0;
    if (ruleEngine?.onDiscard) {
      const hookResult = ruleEngine.onDiscard(s, playerIndex, tile);
      if (hookResult?.penalty) {
        penalty = hookResult.penalty;
      }
    }

    const players = s.players.slice();
    players[playerIndex] = {
      ...player,
      rack: nextRack,
      discards: [...player.discards, tile],
      penaltyPoints: player.penaltyPoints + penalty,
    };

    const nextTurn = (playerIndex + 1) % 4;

    this._state = {
      ...s,
      players,
      currentTurn: nextTurn,
      phase: TURN_PHASES.DRAW,
      lastDiscard: { playerIndex, tile },
      drewFromDiscardThisTurn: null,
    };

    return { ok: true, tile, nextTurn, penalty };
  }

  _handleOpenSets({ playerIndex, sets, openType = 'sets' }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.PLAY) {
      return { ok: false, error: 'Cannot open sets in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }
    if (!Array.isArray(sets) || sets.length === 0) {
      return { ok: false, error: 'Sets array is required.' };
    }

    const player = s.players[playerIndex];
    const normalizedSets = sets.map((entry) =>
      Array.isArray(entry)
        ? { type: openType === 'pairs' ? SET_TYPES.PAIR : SET_TYPES.RUN, tiles: entry }
        : entry
    );

    // Verify all tiles exist in player's rack
    const allTileIds = [];
    for (const setObj of normalizedSets) {
      for (const t of setObj.tiles) {
        if (findTileSlot(player.rack, t.id) === -1) {
          return { ok: false, error: `Tile ${t.id} not found on rack.` };
        }
        allTileIds.push(t.id);
      }
    }

    const ruleEngine = this._getRuleEngine();
    let openScore = 0;
    if (ruleEngine?.validateOpenSets) {
      const check = ruleEngine.validateOpenSets(s, playerIndex, normalizedSets, openType);
      if (!check.ok) {
        if (check.penalty) {
          const players = s.players.slice();
          players[playerIndex] = {
            ...player,
            penaltyPoints: player.penaltyPoints + check.penalty,
          };
          this._state = { ...s, players };
        }
        return { ok: false, error: check.error || 'Invalid opening sets.', penalty: check.penalty || 0 };
      }
      openScore = check.score ?? 0;
    }

    let nextRack = player.rack;
    for (const id of allTileIds) {
      nextRack = removeTileFromRack(nextRack, id).rack;
    }

    const addedTableSets = normalizedSets.map((setObj) => ({
      id: nextSetId(),
      ownerIndex: playerIndex,
      type: setObj.type || SET_TYPES.RUN,
      tiles: setObj.tiles.slice(),
    }));

    const players = s.players.slice();
    players[playerIndex] = {
      ...player,
      rack: nextRack,
      hasOpened: true,
      openedType: player.openedType || openType,
    };

    const highestOpeningScore =
      openScore > s.highestOpeningScore ? openScore : s.highestOpeningScore;

    this._state = {
      ...s,
      players,
      tableSets: [...s.tableSets, ...addedTableSets],
      highestOpeningScore,
    };

    return { ok: true, addedTableSets, openScore };
  }

  _handleMeldTile({ playerIndex, tileId, targetSetId, position = 'auto' }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.PLAY) {
      return { ok: false, error: 'Cannot meld tile in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }

    const player = s.players[playerIndex];
    const targetIdx = s.tableSets.findIndex((ts) => ts.id === targetSetId);
    if (targetIdx === -1) {
      return { ok: false, error: `Target set ${targetSetId} not found.` };
    }

    const slotIdx = findTileSlot(player.rack, tileId);
    if (slotIdx === -1) {
      return { ok: false, error: `Tile ${tileId} not found on rack.` };
    }
    const tile = player.rack.slots[slotIdx];
    const targetSet = s.tableSets[targetIdx];

    const ruleEngine = this._getRuleEngine();
    let updatedTiles = [...targetSet.tiles, tile];
    if (ruleEngine?.validateMeld) {
      const check = ruleEngine.validateMeld(s, playerIndex, tile, targetSet, position);
      if (!check.ok) {
        return { ok: false, error: check.error || 'Invalid meld.' };
      }
      if (check.updatedTiles) {
        updatedTiles = check.updatedTiles;
      }
    }

    const { rack: nextRack } = removeTileFromRack(player.rack, tileId);
    const players = s.players.slice();
    players[playerIndex] = { ...player, rack: nextRack };

    const tableSets = s.tableSets.slice();
    tableSets[targetIdx] = { ...targetSet, tiles: updatedTiles };

    this._state = { ...s, players, tableSets };
    return { ok: true, targetSet: tableSets[targetIdx] };
  }

  _handleStealOkey({ playerIndex, targetSetId, replacementTileId }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.PLAY) {
      return { ok: false, error: 'Cannot steal okey in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }

    const player = s.players[playerIndex];
    const targetIdx = s.tableSets.findIndex((ts) => ts.id === targetSetId);
    if (targetIdx === -1) {
      return { ok: false, error: `Target set ${targetSetId} not found.` };
    }

    const slotIdx = findTileSlot(player.rack, replacementTileId);
    if (slotIdx === -1) {
      return { ok: false, error: `Replacement tile ${replacementTileId} not found on rack.` };
    }

    const replacementTile = player.rack.slots[slotIdx];
    const targetSet = s.tableSets[targetIdx];

    const ruleEngine = this._getRuleEngine();
    if (!ruleEngine?.validateStealOkey) {
      return { ok: false, error: 'Stealing okey is not supported in this mode.' };
    }

    const check = ruleEngine.validateStealOkey(s, playerIndex, targetSet, replacementTile);
    if (!check.ok) {
      return { ok: false, error: check.error || 'Cannot steal okey from this set.' };
    }

    let nextRack = removeTileFromRack(player.rack, replacementTileId).rack;
    nextRack = addTileToRack(nextRack, check.stolenOkey, slotIdx);

    const players = s.players.slice();
    players[playerIndex] = { ...player, rack: nextRack };

    const tableSets = s.tableSets.slice();
    tableSets[targetIdx] = { ...targetSet, tiles: check.updatedTiles };

    this._state = { ...s, players, tableSets };
    return { ok: true, stolenOkey: check.stolenOkey, targetSet: tableSets[targetIdx] };
  }

  _handleFinishHand({ playerIndex, discardTileId = null, arrangement = null }) {
    const s = this._state;
    if (s.phase !== TURN_PHASES.PLAY) {
      return { ok: false, error: 'Cannot finish hand in current phase.' };
    }
    if (s.currentTurn !== playerIndex) {
      return { ok: false, error: 'Not your turn.' };
    }

    const player = s.players[playerIndex];
    const ruleEngine = this._getRuleEngine();
    let finishInfo = { finishType: 'normal' };

    if (ruleEngine?.validateFinish) {
      const check = ruleEngine.validateFinish(s, playerIndex, discardTileId, arrangement);
      if (!check.ok) {
        if (check.penalty) {
          const players = s.players.slice();
          players[playerIndex] = {
            ...player,
            penaltyPoints: player.penaltyPoints + check.penalty,
          };
          this._state = { ...s, players };
        }
        return { ok: false, error: check.error || 'Hand is not valid to finish.' };
      }
      finishInfo = check;
    }

    let nextRack = player.rack;
    let nextDiscards = player.discards;
    let lastDiscard = s.lastDiscard;

    if (discardTileId) {
      const removed = removeTileFromRack(nextRack, discardTileId);
      if (!removed.tile) {
        return { ok: false, error: `Discard tile ${discardTileId} not found on rack.` };
      }
      nextRack = removed.rack;
      nextDiscards = [...nextDiscards, removed.tile];
      lastDiscard = { playerIndex, tile: removed.tile };
    }

    let players = s.players.slice();
    players[playerIndex] = {
      ...player,
      rack: nextRack,
      discards: nextDiscards,
    };

    const tempState = { ...s, players, lastDiscard };
    const scoreInfo = ruleEngine?.calculateRoundScores
      ? ruleEngine.calculateRoundScores(tempState, playerIndex, finishInfo)
      : null;

    if (scoreInfo?.scores) {
      players = players.map((p, idx) => ({
        ...p,
        score: scoreInfo.scores[idx],
      }));
    }

    const nextPhase = s.round >= s.totalRounds ? TURN_PHASES.MATCH_OVER : TURN_PHASES.ROUND_OVER;

    this._state = {
      ...tempState,
      players,
      phase: nextPhase,
      winnerIndex: playerIndex,
      roundSummary: {
        winnerIndex: playerIndex,
        finishType: finishInfo.finishType || 'normal',
        ...(scoreInfo || {}),
      },
    };

    return { ok: true, winnerIndex: playerIndex, roundSummary: this._state.roundSummary };
  }

  _handleMoveRackTile({ playerIndex, fromIndex, toIndex }) {
    const s = this._state;
    const player = s.players[playerIndex];
    if (!player) {
      return { ok: false, error: 'Invalid playerIndex.' };
    }
    const nextRack = moveTile(player.rack, fromIndex, toIndex);
    const players = s.players.slice();
    players[playerIndex] = { ...player, rack: nextRack };
    this._state = { ...s, players };
    return { ok: true };
  }

  _handleSortRack({ playerIndex }, kind) {
    const s = this._state;
    const player = s.players[playerIndex];
    if (!player) {
      return { ok: false, error: 'Invalid playerIndex.' };
    }
    const nextRack =
      kind === 'pairs'
        ? autoSortPairs(player.rack, s.okeySpec)
        : autoSortRuns(player.rack, s.okeySpec);
    const players = s.players.slice();
    players[playerIndex] = { ...player, rack: nextRack };
    this._state = { ...s, players };
    return { ok: true };
  }
}

/**
 * Factory helper for creating a GameBus instance.
 * @param {Object} [options]
 * @returns {GameBus}
 */
export function createGameBus(options = {}) {
  return new GameBus(options);
}
