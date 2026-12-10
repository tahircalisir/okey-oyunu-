/**
 * Core types and constants for the Okey & 101 Okey game engine.
 * Pure ES6+ module — no Node or bundler dependencies.
 */

export const TILE_COLORS = Object.freeze(['red', 'black', 'blue', 'yellow']);

export const MIN_NUMBER = 1;
export const MAX_NUMBER = 13;
export const TOTAL_TILES = 106; // 2 * 4 * 13 + 2 fake jokers

export const GAME_MODES = Object.freeze({
  CLASSIC: 'classic',
  OKEY_101: '101',
});

export const OKEY101_VARIANTS = Object.freeze({
  FLAT: 'flat',
  FOLDING: 'folding',
});

export const DISCARD_DRAW_RULES = Object.freeze({
  STRICT: 'strict',
  FREE: 'free',
});

export const RACK_CONFIG = Object.freeze({
  [GAME_MODES.CLASSIC]: Object.freeze({
    rows: 2,
    cols: 14,
    totalSlots: 28,
    initialTiles: 14,
    starterTiles: 15,
  }),
  [GAME_MODES.OKEY_101]: Object.freeze({
    rows: 2,
    cols: 15,
    totalSlots: 30,
    initialTiles: 21,
    starterTiles: 22,
  }),
});

export const TURN_PHASES = Object.freeze({
  IDLE: 'idle',
  DRAW: 'draw',
  PLAY: 'play',
  ROUND_OVER: 'round_over',
  MATCH_OVER: 'match_over',
});

export const SET_TYPES = Object.freeze({
  RUN: 'run',
  GROUP: 'group',
  PAIR: 'pair',
});

export const ACTION_TYPES = Object.freeze({
  START_ROUND: 'startRound',
  DRAW_FROM_DECK: 'drawFromDeck',
  DRAW_FROM_DISCARD: 'drawFromDiscard',
  DISCARD_TILE: 'discardTile',
  OPEN_SETS: 'openSets',
  MELD_TILE: 'meldTile',
  STEAL_OKEY: 'stealOkey',
  FINISH_HAND: 'finishHand',
  CLAIM_GOSTERGE: 'claimGosterge',
  UNDO_DISCARD_DRAW: 'undoDiscardDraw',
  MOVE_RACK_TILE: 'moveRackTile',
  SORT_RACK_RUNS: 'sortRackRuns',
  SORT_RACK_PAIRS: 'sortRackPairs',
});

/**
 * @typedef {'red' | 'black' | 'blue' | 'yellow'} TileColor
 * @typedef {'classic' | '101'} GameMode
 * @typedef {'flat' | 'folding'} Okey101Variant
 * @typedef {'idle' | 'draw' | 'play' | 'round_over' | 'match_over'} TurnPhase
 * @typedef {'run' | 'group' | 'pair'} SetType
 *
 * @typedef {Object} Tile
 * @property {string} id
 * @property {TileColor | null} color
 * @property {number | null} number
 * @property {boolean} isFakeJoker
 * @property {number} copyIndex
 *
 * @typedef {Object} OkeySpec
 * @property {Tile} indicator
 * @property {TileColor} color
 * @property {number} number
 *
 * @typedef {Object} ResolvedTile
 * @property {Tile} tile
 * @property {TileColor} color
 * @property {number} number
 * @property {boolean} isOkey
 * @property {boolean} isFakeJoker
 *
 * @typedef {Object} Rack
 * @property {GameMode} mode
 * @property {number} rows
 * @property {number} cols
 * @property {number} totalSlots
 * @property {(Tile | null)[]} slots
 *
 * @typedef {Object} TableSet
 * @property {string} id
 * @property {number} ownerIndex
 * @property {SetType} type
 * @property {Tile[]} tiles
 *
 * @typedef {Object} PlayerState
 * @property {number} index
 * @property {string} id
 * @property {string} name
 * @property {boolean} isBot
 * @property {Rack} rack
 * @property {Tile[]} discards
 * @property {number} score
 * @property {number} penaltyPoints
 * @property {boolean} hasOpened
 * @property {'sets' | 'pairs' | null} openedType
 */
