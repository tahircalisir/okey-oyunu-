import {
  TILE_COLORS,
  MIN_NUMBER,
  MAX_NUMBER,
} from './types.js';

/**
 * Creates a standard 106-tile Okey deck:
 * 2 copies of (4 colors x 1..13) = 104 tiles + 2 fake jokers.
 * @returns {import('./types.js').Tile[]}
 */
export function createDeck() {
  const deck = [];

  for (let copyIndex = 0; copyIndex < 2; copyIndex++) {
    for (const color of TILE_COLORS) {
      for (let number = MIN_NUMBER; number <= MAX_NUMBER; number++) {
        deck.push({
          id: `${color}-${number}-${copyIndex}`,
          color,
          number,
          isFakeJoker: false,
          copyIndex,
        });
      }
    }
    deck.push({
      id: `fake-joker-${copyIndex}`,
      color: null,
      number: null,
      isFakeJoker: true,
      copyIndex,
    });
  }

  return deck;
}

/**
 * Returns a new shuffled copy of the deck using Fisher-Yates.
 * @param {import('./types.js').Tile[]} deck
 * @param {() => number} [rng=Math.random]
 * @returns {import('./types.js').Tile[]}
 */
export function shuffleDeck(deck, rng = Math.random) {
  const copy = deck.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Selects the indicator (gosterge) tile from the deck.
 * Fake jokers cannot be the indicator; picks the first non-fake-joker tile from the top/end.
 * @param {import('./types.js').Tile[]} deck
 * @returns {{ indicator: import('./types.js').Tile, remainingDeck: import('./types.js').Tile[] }}
 */
export function selectIndicatorTile(deck) {
  const remainingDeck = deck.slice();
  const idx = remainingDeck.findIndex((t) => !t.isFakeJoker);
  if (idx === -1) {
    throw new Error('Deck has no valid indicator tile.');
  }
  const [indicator] = remainingDeck.splice(idx, 1);
  return { indicator, remainingDeck };
}

/**
 * Computes the Okey (joker) specification from the indicator tile.
 * Follows the 13 -> 1 wrap-around rule.
 * @param {import('./types.js').Tile} indicator
 * @returns {import('./types.js').OkeySpec}
 */
export function computeOkeySpec(indicator) {
  if (!indicator || indicator.isFakeJoker || indicator.color == null || indicator.number == null) {
    throw new Error('Indicator tile must be a numbered colored tile.');
  }
  const okeyNumber = indicator.number === MAX_NUMBER ? MIN_NUMBER : indicator.number + 1;
  return {
    indicator,
    color: indicator.color,
    number: okeyNumber,
  };
}

/**
 * Returns true if the given tile is the real Okey tile for the current round.
 * @param {import('./types.js').Tile | null | undefined} tile
 * @param {import('./types.js').OkeySpec | null | undefined} okeySpec
 * @returns {boolean}
 */
export function isOkeyTile(tile, okeySpec) {
  if (!tile || !okeySpec || tile.isFakeJoker) {
    return false;
  }
  return tile.color === okeySpec.color && tile.number === okeySpec.number;
}

/**
 * Resolves a tile's effective color and number.
 * - A fake joker takes the exact color and number of the OkeySpec.
 * - A real Okey has its natural color/number and `isOkey: true` (can act as wildcard in rules).
 * - A normal tile has its own color/number.
 * @param {import('./types.js').Tile} tile
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {import('./types.js').ResolvedTile}
 */
export function resolveTileValue(tile, okeySpec) {
  if (tile.isFakeJoker) {
    return {
      tile,
      color: okeySpec.color,
      number: okeySpec.number,
      isOkey: false,
      isFakeJoker: true,
    };
  }
  return {
    tile,
    color: tile.color,
    number: tile.number,
    isOkey: isOkeyTile(tile, okeySpec),
    isFakeJoker: false,
  };
}

/**
 * Returns the numeric face/point value of a tile (1..13).
 * Fake jokers take the Okey number's face value.
 * @param {import('./types.js').Tile} tile
 * @param {import('./types.js').OkeySpec} okeySpec
 * @returns {number}
 */
export function getTilePointValue(tile, okeySpec) {
  return resolveTileValue(tile, okeySpec).number;
}

/**
 * Deals tiles to players. The starter player receives `baseCount + 1` tiles,
 * while all other players receive `baseCount` tiles.
 * @param {import('./types.js').Tile[]} deck
 * @param {number} [playerCount=4]
 * @param {number} [baseCount=14]
 * @param {number} [starterIndex=0]
 * @returns {{ hands: import('./types.js').Tile[][], remainingDeck: import('./types.js').Tile[] }}
 */
export function dealTiles(deck, playerCount = 4, baseCount = 14, starterIndex = 0) {
  const totalNeeded = playerCount * baseCount + 1;
  if (deck.length < totalNeeded) {
    throw new Error(`Not enough tiles in deck to deal: need ${totalNeeded}, have ${deck.length}.`);
  }

  const remainingDeck = deck.slice();
  const hands = Array.from({ length: playerCount }, () => []);

  for (let p = 0; p < playerCount; p++) {
    const count = p === starterIndex ? baseCount + 1 : baseCount;
    hands[p] = remainingDeck.splice(0, count);
  }

  return { hands, remainingDeck };
}
