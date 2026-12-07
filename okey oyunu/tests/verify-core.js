import {
  TILE_COLORS,
  GAME_MODES,
  OKEY101_VARIANTS,
  TURN_PHASES,
} from '../src/engine/types.js';
import {
  createDeck,
  shuffleDeck,
  selectIndicatorTile,
  computeOkeySpec,
  isOkeyTile,
  resolveTileValue,
  dealTiles,
} from '../src/engine/deck.js';
import {
  createRack,
  populateRack,
  getRackTiles,
  moveTile,
  autoSortRuns,
  autoSortPairs,
} from '../src/engine/rack.js';
import { createGameBus } from '../src/engine/game-bus.js';
import {
  CLASSIC_SCORES,
  validateRun as validateClassicRun,
  validateGroup as validateClassicGroup,
  validatePair as validateClassicPair,
  findWinningPartition,
  classicRuleEngine,
} from '../src/engine/classic-rules.js';
import { executeClassicBotTurn } from '../src/ai/classic-bot.js';
import {
  validateRun as validate101Run,
  validateGroup as validate101Group,
  validatePair as validate101Pair,
  calculateSetPoints,
  calculateHandPenalty,
  getRequiredOpeningScore,
  okey101RuleEngine,
} from '../src/engine/okey101-rules.js';
import { playBotTurn101 } from '../src/ai/okey101-bot.js';

function tile(id, color, number, isFakeJoker = false, copyIndex = 0) {
  return { id, color, number, isFakeJoker, copyIndex };
}

export function runAllTests() {
  const results = [];
  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      passed++;
      results.push({ name, ok: true });
    } catch (err) {
      failed++;
      results.push({ name, ok: false, error: err?.message || String(err) });
    }
  }

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }

  function assertEq(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(`${msg || 'Expected equal'}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    }
  }

  // 1. Deck & Types
  test('Deck has 106 tiles (104 colored + 2 fake jokers)', () => {
    const deck = createDeck();
    assertEq(deck.length, 106, 'deck length');
    assertEq(deck.filter((t) => t.isFakeJoker).length, 2, 'fake jokers');
    assertEq(TILE_COLORS.length, 4, '4 colors');
  });

  test('Okey calculation wraps 13 -> 1', () => {
    const spec13 = computeOkeySpec(tile('ind1', 'red', 13));
    assertEq(spec13.color, 'red');
    assertEq(spec13.number, 1);

    const spec5 = computeOkeySpec(tile('ind2', 'blue', 5));
    assertEq(spec5.color, 'blue');
    assertEq(spec5.number, 6);
  });

  test('Fake joker resolves to okeySpec value, real okey has isOkey=true', () => {
    const okeySpec = { indicator: tile('i', 'black', 7), color: 'black', number: 8 };
    const fake = tile('fj', null, null, true, 0);
    const realOkey = tile('ro', 'black', 8, false, 0);

    const resFake = resolveTileValue(fake, okeySpec);
    assertEq(resFake.color, 'black');
    assertEq(resFake.number, 8);
    assertEq(resFake.isOkey, false);
    assertEq(resFake.isFakeJoker, true);

    const resReal = resolveTileValue(realOkey, okeySpec);
    assertEq(resReal.isOkey, true);
    assert(isOkeyTile(realOkey, okeySpec), 'isOkeyTile should be true');
  });

  test('Deal tiles: Classic 14/15, 101 21/22', () => {
    const d1 = shuffleDeck(createDeck(), () => 0.42);
    const { remainingDeck } = selectIndicatorTile(d1);
    const classicDeal = dealTiles(remainingDeck, 4, 14, 1);
    assertEq(classicDeal.hands[1].length, 15, 'starter classic 15');
    assertEq(classicDeal.hands[0].length, 14, 'other classic 14');

    const deal101 = dealTiles(remainingDeck, 4, 21, 2);
    assertEq(deal101.hands[2].length, 22, 'starter 101 22');
    assertEq(deal101.hands[0].length, 21, 'other 101 21');
  });

  // 2. Rack
  test('Rack slots: 28 for classic, 30 for 101, move & autoSort preserve tiles', () => {
    const rClassic = createRack(GAME_MODES.CLASSIC);
    assertEq(rClassic.totalSlots, 28, 'classic rack totalSlots');
    assertEq(rClassic.slots.length, 28, 'classic rack slots length');
    const r101 = createRack(GAME_MODES.OKEY_101);
    assertEq(r101.totalSlots, 30, '101 rack totalSlots');

    const sample = createDeck().slice(0, 14);
    const populated = populateRack(rClassic, sample);
    assertEq(getRackTiles(populated).length, 14);

    const moved = moveTile(populated, 0, 20);
    assertEq(getRackTiles(moved).length, 14);

    const okeySpec = computeOkeySpec(tile('ind', 'red', 1));
    const sortedRuns = autoSortRuns(moved, okeySpec);
    assertEq(getRackTiles(sortedRuns).length, 14, 'autoSortRuns preserves count');

    const sortedPairs = autoSortPairs(moved, okeySpec);
    assertEq(getRackTiles(sortedPairs).length, 14, 'autoSortPairs preserves count');
  });

  // 3. Classic Okey Rules
  test('Classic validateRun: 12-13-1 valid, 13-1-2 invalid, okey & fake joker work', () => {
    const okeySpec = { indicator: tile('ind', 'yellow', 4), color: 'yellow', number: 5 };
    assert(
      validateClassicRun([tile('a', 'red', 12), tile('b', 'red', 13), tile('c', 'red', 1)], okeySpec).valid,
      '12-13-1 should be valid'
    );
    assert(
      !validateClassicRun([tile('a', 'red', 13), tile('b', 'red', 1), tile('c', 'red', 2)], okeySpec).valid,
      '13-1-2 should be invalid'
    );
    assert(
      validateClassicRun([tile('a', 'yellow', 4), tile('b', 'yellow', 5, false, 0), tile('c', 'yellow', 6)], okeySpec).valid,
      'okey can substitute 5'
    );
    assert(
      validateClassicRun([tile('a', 'yellow', 4), tile('fj', null, null, true, 0), tile('c', 'yellow', 6)], okeySpec).valid,
      'fake joker acts as yellow 5'
    );
  });

  test('Classic validateGroup & validatePair', () => {
    const okeySpec = { indicator: tile('ind', 'red', 1), color: 'red', number: 2 };
    assert(
      validateClassicGroup([tile('a', 'red', 7), tile('b', 'blue', 7), tile('c', 'black', 7)], okeySpec).valid,
      '3 different colors valid'
    );
    assert(
      !validateClassicGroup([tile('a', 'red', 7), tile('b', 'red', 7), tile('c', 'black', 7)], okeySpec).valid,
      'duplicate color invalid'
    );
    assert(
      validateClassicPair([tile('a', 'blue', 9), tile('b', 'blue', 9)], okeySpec).valid,
      'identical pair valid'
    );
    assert(
      validateClassicPair([tile('a', 'blue', 9), tile('ok', 'red', 2)], okeySpec).valid,
      'tile + okey pair valid'
    );
  });

  test('Classic findWinningPartition: 14-tile sets and 7-pairs', () => {
    const okeySpec = { indicator: tile('ind', 'yellow', 10), color: 'yellow', number: 11 };
    const sets14 = [
      tile('1', 'red', 1), tile('2', 'red', 2), tile('3', 'red', 3),
      tile('4', 'blue', 4), tile('5', 'blue', 5), tile('6', 'blue', 6), tile('7', 'blue', 7),
      tile('8', 'black', 9), tile('9', 'red', 9), tile('10', 'yellow', 9),
      tile('11', 'black', 11), tile('12', 'black', 12), tile('13', 'black', 13), tile('14', 'black', 1),
    ];
    const winSets = findWinningPartition(sets14, okeySpec);
    assert(winSets && winSets.valid && winSets.finishType === 'normal', '14-tile sets partition should succeed');

    const pairSpecs = [
      ['red', 1], ['red', 3], ['red', 5], ['red', 7],
      ['blue', 2], ['blue', 4], ['blue', 6],
    ];
    const pairs14 = [];
    for (let i = 0; i < pairSpecs.length; i++) {
      const [c, n] = pairSpecs[i];
      pairs14.push(tile(`p${i}a`, c, n, false, 0));
      pairs14.push(tile(`p${i}b`, c, n, false, 1));
    }
    const winPairs = findWinningPartition(pairs14, okeySpec);
    assert(winPairs && winPairs.valid && winPairs.finishType === 'pairs', '7-pairs partition should succeed');
  });

  test('Classic GameBus + Bot turn execution', () => {
    const bus = createGameBus({
      mode: GAME_MODES.CLASSIC,
      totalRounds: 1,
      ruleEngines: { [GAME_MODES.CLASSIC]: classicRuleEngine },
    });
    bus.startRound({ starterIndex: 1 });
    assertEq(bus.getState().phase, TURN_PHASES.PLAY);
    assertEq(bus.getState().currentTurn, 1);

    executeClassicBotTurn(bus, 1);
    assertEq(bus.getState().currentTurn, 2, 'turn advanced to player 2');

    executeClassicBotTurn(bus, 2);
    assertEq(bus.getState().currentTurn, 3, 'turn advanced to player 3');
    assertEq(CLASSIC_SCORES.INITIAL_SCORE, 20);
  });

  // 4. 101 Okey Rules
  test('101 Okey: flat 101 vs folding threshold, set points, hand penalty', () => {
    const okeySpec = { indicator: tile('ind', 'red', 1), color: 'red', number: 2 };
    const r1 = [tile('a', 'blue', 10), tile('b', 'blue', 11), tile('c', 'blue', 12)];
    assert(validate101Run(r1, okeySpec).ok, '101 run valid');
    assertEq(calculateSetPoints({ type: 'run', tiles: r1 }, okeySpec), 33, '10+11+12 = 33');

    const g1 = [tile('d', 'red', 13), tile('e', 'blue', 13), tile('f', 'black', 13)];
    assert(validate101Group(g1, okeySpec).ok, '101 group valid');
    assertEq(calculateSetPoints({ type: 'group', tiles: g1 }, okeySpec), 39, '13*3 = 39');

    assert(validate101Pair([tile('p1', 'black', 5), tile('p2', 'black', 5)], okeySpec).ok, '101 pair valid');

    assertEq(
      getRequiredOpeningScore({
        variant: OKEY101_VARIANTS.FLAT,
        highestOpeningScore: 115,
        players: [{ hasOpened: true, openedType: 'sets' }],
      }),
      101
    );
    assertEq(
      getRequiredOpeningScore({
        variant: OKEY101_VARIANTS.FOLDING,
        highestOpeningScore: 115,
        players: [{ hasOpened: true, openedType: 'sets' }],
      }),
      116
    );
    assertEq(
      getRequiredOpeningScore({
        variant: OKEY101_VARIANTS.FOLDING,
        highestOpeningScore: 101,
        players: [{ hasOpened: false, openedType: null }],
      }),
      101
    );

    const penalty = calculateHandPenalty([tile('x', 'red', 2), tile('y', 'blue', 10)], okeySpec);
    assertEq(penalty, 111, 'okey (101) + 10 = 111');
  });

  test('101 Okey: validateOpenSets, validateMeld, validateStealOkey', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const state = bus.getState();
    const okeySpec = state.okeySpec;

    // Construct a 105-point opening using non-okey tiles
    const altColor = okeySpec.color === 'blue' ? 'red' : 'blue';
    const setA = { type: 'run', tiles: [tile('oa1', altColor, 11), tile('oa2', altColor, 12), tile('oa3', altColor, 13)] }; // 36
    const setB = { type: 'run', tiles: [tile('ob1', 'black', 11), tile('ob2', 'black', 12), tile('ob3', 'black', 13)] }; // 36
    const setC = { type: 'run', tiles: [tile('oc1', 'yellow', 10), tile('oc2', 'yellow', 11), tile('oc3', 'yellow', 12)] }; // 33
    // Avoid accidental okey in setB/setC if okeySpec happens to be black 11-13 or yellow 10-12:
    // Use numbers 1,2,3 or pick colors dynamically; actually 11+12+13=36 even if one is okey because okey takes the value of the tile it represents!
    const okOpen = okey101RuleEngine.validateOpenSets(state, 0, [setA, setB, setC], 'sets');
    assert(okOpen.ok, '105 points should open in flat 101: ' + (okOpen.error || ''));

    const badOpen = okey101RuleEngine.validateOpenSets(state, 0, [setA, setB], 'sets');
    assert(!badOpen.ok, '72 points should fail in flat 101');

    state.players[0].hasOpened = true;
    state.players[0].openedType = 'sets';

    const groupTarget = {
      id: 'g1',
      type: 'group',
      tiles: [tile('g1', 'red', 8), tile('g2', 'blue', 8), tile('g3', 'black', 8)],
    };
    const meldOk = okey101RuleEngine.validateMeld(state, 0, tile('g4', 'yellow', 8), groupTarget, 'end');
    assert(meldOk.ok, '4th color 8 should meld onto 3-tile group');

    const realOkey = tile('ro', okeySpec.color, okeySpec.number);
    const otherColor = okeySpec.color === 'red' ? 'blue' : 'red';
    const thirdColor = okeySpec.color === 'black' ? 'yellow' : 'black';
    const tableSetWithOkey = {
      id: 'ts1',
      type: 'group',
      tiles: [tile('t1', otherColor, 9), tile('t2', thirdColor, 9), realOkey],
    };
    const missingColor = TILE_COLORS.find((c) => c !== otherColor && c !== thirdColor);
    const stealOk = okey101RuleEngine.validateStealOkey(
      state,
      0,
      tableSetWithOkey,
      tile('rep', missingColor, 9)
    );
    assert(stealOk.ok, 'stealing okey with missing 9 should succeed: ' + (stealOk.error || ''));
  });

  test('101 Okey Bot turn execution (flat & folding)', () => {
    for (const variant of [OKEY101_VARIANTS.FLAT, OKEY101_VARIANTS.FOLDING]) {
      const bus = createGameBus({
        mode: GAME_MODES.OKEY_101,
        variant,
        totalRounds: 1,
        ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
      });
      bus.startRound({ starterIndex: 1 });
      playBotTurn101(bus, 1);
      assertEq(bus.getState().currentTurn, 2, `101 ${variant} bot 1 finished turn`);
      playBotTurn101(bus, 2);
      assertEq(bus.getState().currentTurn, 3, `101 ${variant} bot 2 finished turn`);
    }
  });

  return { passed, failed, total: passed + failed, results };
}
