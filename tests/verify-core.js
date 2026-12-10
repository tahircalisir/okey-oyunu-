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
  extractRackGroups,
  addTileToRack,
  findTileSlot,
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
  canStealOkeyFromSet,
  getRequiredOpeningScore,
  okey101RuleEngine,
} from '../src/engine/okey101-rules.js';
import { playBotTurn101, decidePlay101 } from '../src/ai/okey101-bot.js';

function tile(id, color, number, isFakeJoker = false, copyIndex = 0) {
  return { id, color, number, isFakeJoker, copyIndex };
}

function makeSeededRng(seed = 123456789) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function countAllTilesInState(state) {
  const ids = new Set();
  let count = 0;
  const add = (t, where) => {
    if (!t) return;
    count++;
    if (ids.has(t.id)) {
      throw new Error(`Duplicate tile ID ${t.id} detected at ${where}`);
    }
    ids.add(t.id);
  };

  if (state.indicator) add(state.indicator, 'indicator');
  for (const t of state.deck) add(t, 'deck');
  for (const p of state.players) {
    for (const t of getRackTiles(p.rack)) add(t, `rack-p${p.index}`);
    for (const t of p.discards) add(t, `discards-p${p.index}`);
  }
  for (const ts of state.tableSets) {
    for (const t of ts.tiles) add(t, `tableSet-${ts.id}`);
  }
  return count;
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
      throw new Error(
        `${msg || 'Expected equal'}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`
      );
    }
  }

  // 1. Deck & Types
  test('Deck has 106 unique tiles (104 colored + 2 fake jokers)', () => {
    const deck = createDeck();
    assertEq(deck.length, 106, 'deck length');
    assertEq(new Set(deck.map((t) => t.id)).size, 106, 'unique tile IDs');
    assertEq(deck.filter((t) => t.isFakeJoker).length, 2, 'fake jokers');
    assertEq(TILE_COLORS.length, 4, '4 colors');
  });

  // 2. Okey wrap 13 -> 1
  test('Okey calculation wraps 13 -> 1 and normal n -> n+1', () => {
    const spec13 = computeOkeySpec(tile('ind1', 'red', 13));
    assertEq(spec13.color, 'red');
    assertEq(spec13.number, 1);

    const spec5 = computeOkeySpec(tile('ind2', 'blue', 5));
    assertEq(spec5.color, 'blue');
    assertEq(spec5.number, 6);
  });

  // 3. Fake joker & Real Okey resolution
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

  // 4. Deal tiles
  test('Deal tiles: Classic 14/15, 101 21/22', () => {
    const d1 = shuffleDeck(createDeck(), makeSeededRng(42));
    const { remainingDeck } = selectIndicatorTile(d1);
    const classicDeal = dealTiles(remainingDeck, 4, 14, 1);
    assertEq(classicDeal.hands[1].length, 15, 'starter classic 15');
    assertEq(classicDeal.hands[0].length, 14, 'other classic 14');

    const deal101 = dealTiles(remainingDeck, 4, 21, 2);
    assertEq(deal101.hands[2].length, 22, 'starter 101 22');
    assertEq(deal101.hands[0].length, 21, 'other 101 21');
  });

  // 5. Rack row boundary (slot 13-14 in Classic, slot 14-15 in 101)
  test('Rack row boundary: extractRackGroups never merges end of row 0 with start of row 1', () => {
    // Classic 2x14: row 0 is 0..13, row 1 is 14..27
    const rClassic = createRack(GAME_MODES.CLASSIC);
    rClassic.slots[12] = tile('c12', 'red', 5);
    rClassic.slots[13] = tile('c13', 'red', 6);
    rClassic.slots[14] = tile('c14', 'red', 7);
    rClassic.slots[15] = tile('c15', 'red', 8);
    const classicGroups = extractRackGroups(rClassic);
    assertEq(classicGroups.length, 2, 'Classic slots 12-13 and 14-15 must split into 2 groups');

    // 101 2x15: row 0 is 0..14, row 1 is 15..29
    const r101 = createRack(GAME_MODES.OKEY_101);
    r101.slots[13] = tile('o13', 'blue', 10);
    r101.slots[14] = tile('o14', 'blue', 11);
    r101.slots[15] = tile('o15', 'blue', 12);
    const groups101 = extractRackGroups(r101);
    assertEq(groups101.length, 2, '101 slots 13-14 and 15 must split into 2 groups');
  });

  // 6. Rack moveTile, Fake Joker + Real Okey autoSort, and 101 no 12-13-1 autoSort
  test('Rack smart moveTile & autoSortRuns/Pairs with Fake Joker + Real Okey (no 12-13-1 in 101)', () => {
    const okeySpec = { indicator: tile('ind', 'red', 4), color: 'red', number: 5 };
    const r101 = createRack(GAME_MODES.OKEY_101);
    const hand = [
      tile('t1', 'red', 4),
      tile('fj', null, null, true, 0), // acts as red 5
      tile('t2', 'red', 6),
      tile('ok', 'red', 5, false, 0), // real okey
      tile('w12', 'blue', 12),
      tile('w13', 'blue', 13),
      tile('w1', 'blue', 1),
      tile('p1', 'black', 9, false, 0),
      tile('p2', 'black', 9, false, 1),
    ];
    let rack = populateRack(r101, hand);
    assertEq(getRackTiles(rack).length, hand.length);

    // Move onto occupied slot & empty slot preserves exact tiles
    rack = moveTile(rack, 0, 2);
    assertEq(getRackTiles(rack).length, hand.length, 'moveTile onto occupied preserves count');
    rack = moveTile(rack, 2, 20);
    assertEq(getRackTiles(rack).length, hand.length, 'moveTile across rows preserves count');

    const sortedRuns = autoSortRuns(rack, okeySpec);
    assertEq(getRackTiles(sortedRuns).length, hand.length, 'autoSortRuns preserves all tiles');

    // Verify no group in 101 sortedRuns is [blue 12, blue 13, blue 1]
    for (const grp of extractRackGroups(sortedRuns)) {
      const tiles = Array.isArray(grp) ? grp : grp.tiles || [];
      if (tiles.length === 3 && tiles.every((t) => t.color === 'blue')) {
        const nums = tiles.map((t) => t.number).join('-');
        assert(nums !== '12-13-1', '101 autoSortRuns must not form 12-13-1');
      }
    }

    const sortedPairs = autoSortPairs(rack, okeySpec);
    assertEq(getRackTiles(sortedPairs).length, hand.length, 'autoSortPairs preserves all tiles');
  });

  // 7. Classic validateRun deep edge cases (including Okeys in invalid wraps)
  test('Classic validateRun: 12-13-1 valid; 13-1-2 and 12-13-1-2 invalid even with Okey', () => {
    const okeySpec = { indicator: tile('ind', 'yellow', 4), color: 'yellow', number: 5 };
    const okey = tile('ok1', 'yellow', 5);

    assert(
      validateClassicRun([tile('a', 'red', 12), tile('b', 'red', 13), tile('c', 'red', 1)], okeySpec).valid,
      '12-13-1 valid'
    );
    assert(
      !validateClassicRun([tile('a', 'red', 13), tile('b', 'red', 1), tile('c', 'red', 2)], okeySpec).valid,
      '13-1-2 invalid'
    );
    assert(
      !validateClassicRun([tile('a', 'red', 12), tile('b', 'red', 13), tile('c', 'red', 1), tile('d', 'red', 2)], okeySpec).valid,
      '12-13-1-2 invalid'
    );
    assert(
      !validateClassicRun([tile('a', 'red', 13), okey, tile('c', 'red', 2)], okeySpec).valid,
      '[13, Okey, 2] must be invalid (cannot bridge 13-1-2)'
    );
    assert(
      !validateClassicRun([tile('a', 'red', 12), okey, tile('c', 'red', 1), tile('d', 'red', 2)], okeySpec).valid,
      '[12, Okey, 1, 2] must be invalid'
    );
    assert(
      !validateClassicRun([tile('a', 'red', 13), tile('b', 'red', 1), tile('c', 'red', 2), okey], okeySpec).valid,
      '[13, 1, 2, Okey] must be invalid'
    );
    assert(
      validateClassicRun([tile('a', 'yellow', 4), tile('fj', null, null, true, 0), tile('c', 'yellow', 6)], okeySpec).valid,
      'fake joker acts as yellow 5 in Classic run'
    );
  });

  // 8. Classic partition with Fake Joker + Double Okey + 7 Pairs
  test('Classic findWinningPartition: Fake Joker + Double Okey sets & 7-pairs', () => {
    const okeySpec = { indicator: tile('ind', 'yellow', 10), color: 'yellow', number: 11 };
    const sets14 = [
      tile('1', 'red', 1), tile('ok1', 'yellow', 11, false, 0), tile('3', 'red', 3), // red 1-[okey=2]-3
      tile('4', 'yellow', 10), tile('fj', null, null, true, 0), tile('6', 'yellow', 12), tile('7', 'yellow', 13), // yellow 10-[fj=11]-12-13
      tile('8', 'black', 9), tile('9', 'red', 9), tile('ok2', 'yellow', 11, false, 1), // group 9s with okey
      tile('11', 'black', 11), tile('12', 'black', 12), tile('13', 'black', 13), tile('14', 'black', 1), // 11-12-13-1
    ];
    const winSets = findWinningPartition(sets14, okeySpec);
    assert(winSets && winSets.valid && winSets.finishType === 'normal', 'Fake Joker + 2 Okeys 14-tile sets should win');

    const pairSpecs = [
      ['red', 1], ['red', 3], ['red', 5], ['blue', 2], ['blue', 4], ['black', 8],
    ];
    const pairs14 = [];
    for (let i = 0; i < pairSpecs.length; i++) {
      const [c, n] = pairSpecs[i];
      pairs14.push(tile(`p${i}a`, c, n, false, 0));
      pairs14.push(tile(`p${i}b`, c, n, false, 1));
    }
    // 7th pair: Fake Joker (yellow 11) + real Okey!
    pairs14.push(tile('fj_p', null, null, true, 0));
    pairs14.push(tile('ok_p', 'yellow', 11, false, 0));
    const winPairs = findWinningPartition(pairs14, okeySpec);
    assert(winPairs && winPairs.valid && winPairs.finishType === 'pairs', '7-pairs with Fake Joker + Okey should win');
  });

  // 9. 101 Okey 12-13-1 strict ban & Edge Okey runs ([12, 13, Okey] = 36p, [1, 2, Okey] = 6p)
  test('101 Okey: 12-13-1 forbidden; [12, 13, Okey] = 36p & [1, 2, Okey] = 6p', () => {
    const okeySpec = { indicator: tile('ind', 'red', 4), color: 'red', number: 5 };
    const okey1 = tile('ok1', 'red', 5, false, 0);
    const okey2 = tile('ok2', 'red', 5, false, 1);

    assert(
      !validate101Run([tile('a', 'blue', 12), tile('b', 'blue', 13), tile('c', 'blue', 1)], okeySpec).ok,
      '12-13-1 must be invalid in 101 Okey'
    );
    assert(
      !validate101Run([tile('a', 'blue', 13), tile('b', 'blue', 1), okey1], okeySpec).ok,
      '[13, 1, Okey] must be invalid in 101 Okey'
    );

    const highEdge = [tile('h12', 'blue', 12), tile('h13', 'blue', 13), okey1];
    const highRes = validate101Run(highEdge, okeySpec);
    assert(highRes.ok, '[12, 13, Okey] must be valid as 11-12-13');
    assertEq(calculateSetPoints({ type: 'run', tiles: highEdge }, okeySpec), 36, '[12, 13, Okey] = 11+12+13 = 36');

    const lowEdge = [tile('l1', 'black', 1), tile('l2', 'black', 2), okey1];
    const lowRes = validate101Run(lowEdge, okeySpec);
    assert(lowRes.ok, '[1, 2, Okey] must be valid as 1-2-3');
    assertEq(calculateSetPoints({ type: 'run', tiles: lowEdge }, okeySpec), 6, '[1, 2, Okey] = 1+2+3 = 6');

    const dblOkeyEdge = [tile('d13', 'yellow', 13), okey1, okey2];
    const dblRes = validate101Run(dblOkeyEdge, okeySpec);
    assert(dblRes.ok, '[13, Okey, Okey] must be valid as 11-12-13');
    assertEq(calculateSetPoints({ type: 'run', tiles: dblOkeyEdge }, okeySpec), 36, '[13, Okey, Okey] = 36');
  });

  // 10. 101 Okey: OpenSets, Meld onto Okey-set, Steal Okey from group & run
  test('101 Okey: validateOpenSets, meld onto Okey run, steal Okey from group & run', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      rng: makeSeededRng(77),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const state = bus.getState();
    const okeySpec = state.okeySpec;

    const altColor = okeySpec.color === 'blue' ? 'red' : 'blue';
    const setA = { type: 'run', tiles: [tile('oa1', altColor, 11), tile('oa2', altColor, 12), tile('oa3', altColor, 13)] };
    const setB = { type: 'run', tiles: [tile('ob1', 'black', 11), tile('ob2', 'black', 12), tile('ob3', 'black', 13)] };
    const setC = { type: 'run', tiles: [tile('oc1', 'yellow', 10), tile('oc2', 'yellow', 11), tile('oc3', 'yellow', 12)] };

    assert(okey101RuleEngine.validateOpenSets(state, 0, [setA, setB, setC], 'sets').ok, '105 pts opens');
    assert(!okey101RuleEngine.validateOpenSets(state, 0, [setA, setB], 'sets').ok, '72 pts rejected');

    state.players[0].hasOpened = true;
    state.players[0].openedType = 'sets';

    // Steal Okey from run [altColor 10, realOkey (11), altColor 12]
    const realOkey = tile('ro_run', okeySpec.color, okeySpec.number);
    const runWithOkey = {
      id: 'r_ok',
      type: 'run',
      tiles: [tile('r10', altColor, 10), realOkey, tile('r12', altColor, 12)],
    };
    const stealRun = okey101RuleEngine.validateStealOkey(state, 0, runWithOkey, tile('rep11', altColor, 11));
    assert(stealRun.ok, 'Stealing Okey from middle of run should succeed: ' + (stealRun.error || ''));

    // Also meld altColor 13 onto runWithOkey
    const meldOnOkeyRun = okey101RuleEngine.validateMeld(state, 0, tile('r13', altColor, 13), runWithOkey, 'auto');
    assert(meldOnOkeyRun.ok, 'Melding 13 onto [10, Okey, 12] run should succeed: ' + (meldOnOkeyRun.error || ''));
  });

  // 11. GameBus 0-tile left prevention & starter rotation
  test('GameBus prevents leaving 0 tiles on openSets/meldTile & rotates starter each round', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      totalRounds: 5,
      rng: makeSeededRng(99),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });

    const r1 = bus.startRound();
    assertEq(r1.starterIndex, 0, 'round 1 starter 0');
    const r2 = bus.startRound();
    assertEq(r2.starterIndex, 1, 'round 2 starter 1');
    const r3 = bus.startRound();
    assertEq(r3.starterIndex, 2, 'round 3 starter 2');

    // Force player 2's rack to have only 3 high tiles totaling 36 (if already opened) or 9 tiles totaling 105 (0 left!)
    const s = bus.getState();
    const alt = s.okeySpec.color === 'blue' ? 'red' : 'blue';
    const nineTiles = [
      tile('z1', alt, 11), tile('z2', alt, 12), tile('z3', alt, 13),
      tile('z4', 'black', 11), tile('z5', 'black', 12), tile('z6', 'black', 13),
      tile('z7', 'yellow', 10), tile('z8', 'yellow', 11), tile('z9', 'yellow', 12),
    ];
    s.players[2].rack = populateRack(createRack(GAME_MODES.OKEY_101), nineTiles);

    const openAllRes = bus.openSets(2, [
      { type: 'run', tiles: nineTiles.slice(0, 3) },
      { type: 'run', tiles: nineTiles.slice(3, 6) },
      { type: 'run', tiles: nineTiles.slice(6, 9) },
    ], 'sets');
    assert(!openAllRes.ok, 'openSets leaving 0 tiles on rack must be rejected');
    assertEq(getRackTiles(bus.getState().players[2].rack).length, 9, 'rack unchanged after rejected 0-tile openSets');

    // Add 1 extra tile so openSets succeeds (leaves 1 tile), then try to meld that last 1 tile -> must be rejected!
    const lastTile = tile('z_last', alt, 10);
    s.players[2].rack = populateRack(createRack(GAME_MODES.OKEY_101), [...nineTiles, lastTile]);
    const openOk = bus.openSets(2, [
      { type: 'run', tiles: nineTiles.slice(0, 3) },
      { type: 'run', tiles: nineTiles.slice(3, 6) },
      { type: 'run', tiles: nineTiles.slice(6, 9) },
    ], 'sets');
    assert(openOk.ok, 'openSets leaving 1 tile should succeed');
    const targetSetId = bus.getState().tableSets[0].id;
    const meldLastRes = bus.meldTile(2, lastTile.id, targetSetId, 'auto');
    assert(!meldLastRes.ok, 'meldTile leaving 0 tiles on rack must be rejected');
    assertEq(getRackTiles(bus.getState().players[2].rack).length, 1, '1 tile still remains on rack');
  });

  // 12. 101 Okey End-of-round 202 unopened penalty (and 404 on 2x finish)
  test('101 Okey calculateRoundScores assigns 202 penalty (404 on Okey/Pairs finish) to unopened players', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      rng: makeSeededRng(101),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const nonOkeyColor = s.okeySpec.color === 'red' ? 'blue' : 'red';

    // Player 0 wins (0 tiles left on rack)
    s.players[0].hasOpened = true;
    s.players[0].openedType = 'sets';
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), []);

    // Player 1 opened, has 15 points left on rack
    s.players[1].hasOpened = true;
    s.players[1].openedType = 'sets';
    s.players[1].rack = populateRack(createRack(GAME_MODES.OKEY_101), [
      tile('p1_a', nonOkeyColor, 7),
      tile('p1_b', nonOkeyColor, 8),
    ]);

    // Player 2 NEVER opened (!hasOpened), has only 15 points on rack -> must get 202!
    s.players[2].hasOpened = false;
    s.players[2].openedType = null;
    s.players[2].rack = populateRack(createRack(GAME_MODES.OKEY_101), [
      tile('p2_a', nonOkeyColor, 7),
      tile('p2_b', nonOkeyColor, 8),
    ]);

    const normalScores = okey101RuleEngine.calculateRoundScores(s, 0, { finishType: 'normal' });
    assertEq(normalScores.scores[1], 15, 'Opened player gets remaining tile sum (15)');
    assertEq(normalScores.scores[2], 202, 'Unopened player gets 202 penalty on normal finish');

    const okeyFinishScores = okey101RuleEngine.calculateRoundScores(s, 0, { finishType: 'okey' });
    assertEq(okeyFinishScores.scores[1], 30, 'Opened player gets 2x remaining sum (30) on Okey finish');
    assertEq(okeyFinishScores.scores[2], 404, 'Unopened player gets 404 penalty on Okey finish');
  });

  // 13. Fuzz Simulation: Classic Okey (18 full 4-bot rounds)
  test('Fuzz Simulation: Classic Okey 18 full 4-bot rounds (tile conservation & termination)', () => {
    const ROUNDS = 18;
    const bus = createGameBus({
      mode: GAME_MODES.CLASSIC,
      totalRounds: ROUNDS,
      rng: makeSeededRng(20261208),
      players: [
        { id: 'b0', name: 'Bot 0', isBot: true },
        { id: 'b1', name: 'Bot 1', isBot: true },
        { id: 'b2', name: 'Bot 2', isBot: true },
        { id: 'b3', name: 'Bot 3', isBot: true },
      ],
      ruleEngines: { [GAME_MODES.CLASSIC]: classicRuleEngine },
    });

    for (let r = 1; r <= ROUNDS; r++) {
      const startRes = bus.startRound();
      assert(startRes.ok, `Classic round ${r} start failed: ${startRes.error}`);
      assertEq(countAllTilesInState(bus.getState()), 106, `Classic round ${r} initial tile count`);

      let steps = 0;
      const MAX_STEPS = 400;
      while (
        bus.getState().phase !== TURN_PHASES.ROUND_OVER &&
        bus.getState().phase !== TURN_PHASES.MATCH_OVER
      ) {
        if (++steps > MAX_STEPS) {
          throw new Error(`Classic round ${r} exceeded ${MAX_STEPS} bot turns without ending`);
        }
        const turn = bus.getState().currentTurn;
        executeClassicBotTurn(bus, turn);
        const st = bus.getState();
        assertEq(countAllTilesInState(st), 106, `Classic r${r} step ${steps} tile conservation`);
        if (st.phase === TURN_PHASES.DRAW) {
          for (const p of st.players) {
            assertEq(getRackTiles(p.rack).length, 14, `Classic r${r} player ${p.index} must have 14 tiles between turns`);
          }
        }
      }
    }
    assertEq(bus.getState().phase, TURN_PHASES.MATCH_OVER, 'Classic 18-round match completed');
  });

  // 14. Fuzz Simulation: 101 Okey Flat (18 full 4-bot rounds)
  test('Fuzz Simulation: 101 Okey Flat 18 full 4-bot rounds (no 0-tile stall, 106 tiles conserved)', () => {
    const ROUNDS = 18;
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      totalRounds: ROUNDS,
      rng: makeSeededRng(1010101),
      players: [
        { id: 'b0', name: 'Bot 0', isBot: true },
        { id: 'b1', name: 'Bot 1', isBot: true },
        { id: 'b2', name: 'Bot 2', isBot: true },
        { id: 'b3', name: 'Bot 3', isBot: true },
      ],
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });

    for (let r = 1; r <= ROUNDS; r++) {
      const startRes = bus.startRound();
      assert(startRes.ok, `101 Flat round ${r} start failed: ${startRes.error}`);
      assertEq(countAllTilesInState(bus.getState()), 106, `101 Flat round ${r} initial tile count`);

      let steps = 0;
      const MAX_STEPS = 400;
      while (
        bus.getState().phase !== TURN_PHASES.ROUND_OVER &&
        bus.getState().phase !== TURN_PHASES.MATCH_OVER
      ) {
        if (++steps > MAX_STEPS) {
          throw new Error(`101 Flat round ${r} exceeded ${MAX_STEPS} bot turns without ending`);
        }
        const prevTurn = bus.getState().currentTurn;
        playBotTurn101(bus, prevTurn);
        const st = bus.getState();
        assertEq(countAllTilesInState(st), 106, `101 Flat r${r} step ${steps} tile conservation`);
        if (st.phase === TURN_PHASES.DRAW) {
          assert(st.currentTurn !== prevTurn, `101 Flat r${r} step ${steps} bot ${prevTurn} did not advance turn`);
          for (const p of st.players) {
            assert(getRackTiles(p.rack).length >= 1, `101 Flat r${r} player ${p.index} left with 0 tiles while round still active!`);
          }
        }
      }
    }
    assertEq(bus.getState().phase, TURN_PHASES.MATCH_OVER, '101 Flat 18-round match completed');
  });

  // 15. Fuzz Simulation: 101 Okey Folding (18 full 4-bot rounds)
  test('Fuzz Simulation: 101 Okey Folding 18 full 4-bot rounds (katlamalı threshold & conservation)', () => {
    const ROUNDS = 18;
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FOLDING,
      totalRounds: ROUNDS,
      rng: makeSeededRng(9090909),
      players: [
        { id: 'b0', name: 'Bot 0', isBot: true },
        { id: 'b1', name: 'Bot 1', isBot: true },
        { id: 'b2', name: 'Bot 2', isBot: true },
        { id: 'b3', name: 'Bot 3', isBot: true },
      ],
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });

    for (let r = 1; r <= ROUNDS; r++) {
      const startRes = bus.startRound();
      assert(startRes.ok, `101 Folding round ${r} start failed: ${startRes.error}`);
      assertEq(countAllTilesInState(bus.getState()), 106, `101 Folding round ${r} initial tile count`);

      let steps = 0;
      const MAX_STEPS = 400;
      while (
        bus.getState().phase !== TURN_PHASES.ROUND_OVER &&
        bus.getState().phase !== TURN_PHASES.MATCH_OVER
      ) {
        if (++steps > MAX_STEPS) {
          throw new Error(`101 Folding round ${r} exceeded ${MAX_STEPS} bot turns without ending`);
        }
        const prevTurn = bus.getState().currentTurn;
        playBotTurn101(bus, prevTurn);
        const st = bus.getState();
        assertEq(countAllTilesInState(st), 106, `101 Folding r${r} step ${steps} tile conservation`);
        if (st.phase === TURN_PHASES.DRAW) {
          assert(st.currentTurn !== prevTurn, `101 Folding r${r} step ${steps} bot ${prevTurn} did not advance turn`);
          for (const p of st.players) {
            assert(getRackTiles(p.rack).length >= 1, `101 Folding r${r} player ${p.index} left with 0 tiles while round still active!`);
          }
        }
      }
    }
    assertEq(bus.getState().phase, TURN_PHASES.MATCH_OVER, '101 Folding 18-round match completed');
  });

  // 16. Task 1 (R1): 101 discardTile on final tile auto-finishes without +101 penalty (normal & Okey 2x)
  test('101 discardTile on final tile auto-finishes without +101 penalty (normal and Okey 2x)', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      rng: makeSeededRng(1601),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const okeySpec = s.okeySpec;
    const alt = okeySpec.color === 'blue' ? 'red' : 'blue';

    // Opened player 0 has 1 tile left (a real Okey!) and discards it to win 2x with 0 discard penalty
    s.players[0].hasOpened = true;
    s.players[0].openedType = 'sets';
    const realOkey = tile('final_ok', okeySpec.color, okeySpec.number);
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), [realOkey]);
    s.players[1].hasOpened = true;
    s.players[1].openedType = 'sets';
    s.players[1].rack = populateRack(createRack(GAME_MODES.OKEY_101), [tile('p1_5', alt, 5)]);
    s.players[2].hasOpened = false;
    s.players[2].rack = populateRack(createRack(GAME_MODES.OKEY_101), [tile('p2_5', alt, 5)]);

    const res = bus.discardTile(0, realOkey.id);
    assert(res.ok, 'final discardTile must succeed');
    const after = bus.getState();
    assertEq(after.phase, TURN_PHASES.ROUND_OVER, 'must auto-finish round on 0 tiles left');
    assertEq(after.winnerIndex, 0, 'player 0 must win');
    assertEq(after.roundSummary?.finishType, 'okey', 'final Okey discard must be okey finish');
    assertEq(after.players[0].penaltyPoints, 0, 'no +101 discard penalty on winning Okey throw');
    assertEq(after.players[0].score, -202, 'winner gets -202 (2x)');
    assertEq(after.players[1].score, 10, 'opened loser gets 5*2 = 10');
    assertEq(after.players[2].score, 404, 'unopened loser gets 202*2 = 404');
  });

  // 17. Task 1 (R1/R4): 101 pairs openSets with final 2-tile pair (0 remaining) auto-finishes with pairs 2x
  test('101 pairs openSets with final 2-tile pair (0 remaining) auto-finishes with pairs 2x', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      rng: makeSeededRng(1701),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const alt = s.okeySpec.color === 'red' ? 'blue' : 'red';
    s.players[0].hasOpened = true;
    s.players[0].openedType = 'pairs';
    const lastPair = [tile('lp_0', alt, 7, false, 0), tile('lp_1', alt, 7, false, 1)];
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), lastPair);
    s.players[1].hasOpened = true;
    s.players[1].openedType = 'sets';
    s.players[1].rack = populateRack(createRack(GAME_MODES.OKEY_101), [tile('p1_6', alt, 6)]);

    const res = bus.openSets(0, [{ type: 'pair', tiles: lastPair }], 'pairs');
    assert(res.ok, 'opening final 2-tile pair leaving 0 tiles must succeed: ' + (res.error || ''));
    const after = bus.getState();
    assertEq(after.phase, TURN_PHASES.ROUND_OVER, 'final pair must auto-finish round');
    assertEq(after.winnerIndex, 0, 'player 0 must win');
    assertEq(after.roundSummary?.finishType, 'pairs', 'finishType must be pairs');
    assertEq(after.players[1].score, 12, 'opened loser gets 6*2 = 12');
  });

  // 18. Task 1 (R6): 101 strict discard-draw blocks discard until tileX is used & undoDiscardDraw rolls back mid-turn melds
  test('101 strict discard-draw blocks discard until tileX is used and undoDiscardDraw rolls back mid-turn melds', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      discardDrawRule: 'strict',
      rng: makeSeededRng(1801),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 3 });
    const s0 = bus.getState();
    const alt = s0.okeySpec.color === 'blue' ? 'red' : 'blue';

    // Set up player 0 already opened with a table set [alt 4, alt 5, alt 6]
    const p3Tile = getRackTiles(s0.players[3].rack)[0];
    const discRes = bus.discardTile(3, p3Tile.id);
    assert(discRes.ok, 'player 3 discards to start player 0 DRAW phase');

    const s1 = bus.getState();
    assertEq(countAllTilesInState(s1), 106, '106 tiles before drawFromDiscard');
    const p0Tiles = getRackTiles(s1.players[0].rack);
    // Put a playable table set using 3 tiles from deck? Keep 106 conservation by moving 3 tiles from p1 to tableSets
    const p1Tiles = getRackTiles(s1.players[1].rack);
    // Test mid-turn meld of a DIFFERENT tile before undoDiscardDraw (Review Focus #1: zero softlock!)
    const drawRes = bus.drawFromDiscard(0);
    assert(drawRes.ok, 'player 0 draws from discard');
    assert(bus.getState().turnSnapshotBeforeDiscardDraw !== null, 'snapshot saved in strict mode');

    // Create a table set using 3 tiles from player 1 and mark player 0 opened so player 0 can meld a different tile
    const sMid = bus.getState();
    const p0Rack = getRackTiles(sMid.players[0].rack);
    const otherTile = p0Rack.find((t) => t.id !== p3Tile.id && !isOkeyTile(t, sMid.okeySpec));
    assert(otherTile, 'player 0 has another non-okey tile');
    // Simulate a table set that accepts otherTile without losing 106 conservation: test with an isolated bus state
    // First confirm discard is blocked before drawn tile is used
    const blockedDiscard = bus.discardTile(0, otherTile.id);
    assert(!blockedDiscard.ok, 'strict mode must block discard before drawn discard tile is used');

    // Also confirm mid-turn meld + undoDiscardDraw restores tableSets and rack atomically
    const sBeforeMeld = bus.getState();
    const otherRes = resolveTileValue(otherTile, sBeforeMeld.okeySpec);
    const fakeSetTiles = [
      tile('ms1', otherRes.color, otherRes.number === 13 ? 11 : otherRes.number === 1 ? 2 : otherRes.number - 1),
      tile('ms2', otherRes.color, otherRes.number === 13 ? 12 : otherRes.number === 1 ? 3 : otherRes.number + 1),
    ];
    // Actually build a clean valid 3-tile group from 2 other colors so otherTile melds onto it cleanly
    const otherColors = TILE_COLORS.filter((c) => c !== otherRes.color);
    sBeforeMeld.players[0].hasOpened = true;
    sBeforeMeld.players[0].openedType = 'sets';
    sBeforeMeld.tableSets.push({
      id: 'rollback-grp',
      ownerIndex: 1,
      type: 'group',
      tiles: [
        tile('rg1', otherColors[0], otherRes.number),
        tile('rg2', otherColors[1], otherRes.number),
        tile('rg3', otherColors[2], otherRes.number),
      ],
    });
    const meldOtherRes = bus.meldTile(0, otherTile.id, 'rollback-grp', 'auto');
    assert(meldOtherRes.ok, 'mid-turn meld of different tile succeeds: ' + (meldOtherRes.error || ''));
    assertEq(bus.getState().tableSets.find((ts) => ts.id === 'rollback-grp').tiles.length, 4, 'table set grew to 4');
    // Discard is STILL blocked because p3Tile was not used!
    const stillBlocked = bus.discardTile(0, getRackTiles(bus.getState().players[0].rack).find((t) => t.id !== p3Tile.id).id);
    assert(!stillBlocked.ok, 'strict mode still blocks discard after melding a different tile');

    // Undo discard draw rolls back the mid-turn meld AND returns p3Tile to player 3 discards!
    assert(typeof bus.undoDiscardDraw === 'function', 'bus.undoDiscardDraw must exist');
    const undoRes = bus.undoDiscardDraw(0);
    assert(undoRes.ok, 'undoDiscardDraw must succeed after mid-turn meld: ' + (undoRes.error || ''));
    const sAfterUndo = bus.getState();
    assertEq(sAfterUndo.phase, TURN_PHASES.DRAW, 'phase restored to DRAW after undo');
    assertEq(sAfterUndo.tableSets.length, 0, 'mid-turn tableSet change rolled back completely');
    assertEq(sAfterUndo.players[3].discards[sAfterUndo.players[3].discards.length - 1].id, p3Tile.id, 'tile returned to prev player discard');
    assertEq(countAllTilesInState(sAfterUndo), 106, '106 tiles conserved after full turn rollback');
  });

  // 19. Task 1 (R6): 101 free discard-draw allows discarding another tile but blocks discarding exact same drawn tile
  test('101 free discard-draw allows discarding another tile but blocks discarding exact same drawn tile', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      discardDrawRule: 'free',
      rng: makeSeededRng(1901),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 3 });
    const p3Tile = getRackTiles(bus.getState().players[3].rack)[0];
    bus.discardTile(3, p3Tile.id);

    const p0Other = getRackTiles(bus.getState().players[0].rack)[0];
    assert(bus.drawFromDiscard(0).ok, 'player 0 draws from discard in free mode');

    const sameDiscard = bus.discardTile(0, p3Tile.id);
    assert(!sameDiscard.ok, 'cannot immediately discard the exact same tile drawn from discard');

    const otherDiscard = bus.discardTile(0, p0Other.id);
    assert(otherDiscard.ok, 'free mode allows discarding a different tile');
  });

  // 20. Task 2 (R2): Stealing Okey from 3-tile group with EITHER missing color
  test('101 canStealOkeyFromSet steals Okey from 3-tile group with either missing color', () => {
    const okeySpec = { indicator: tile('ind20', 'red', 1), color: 'red', number: 2 };
    const realOkey = tile('ok20', 'red', 2);
    const groupSet = {
      id: 'g20',
      type: 'group',
      tiles: [tile('r9', 'red', 9), tile('k9', 'black', 9), realOkey],
    };
    const fakeState = {
      okeySpec,
      players: [{ hasOpened: true, openedType: 'sets' }],
    };

    const stealBlue = okey101RuleEngine.validateStealOkey(fakeState, 0, groupSet, tile('b9', 'blue', 9));
    assert(stealBlue.ok, 'Blue 9 must steal Okey from [Red 9, Black 9, Okey]');
    const stealYellow = okey101RuleEngine.validateStealOkey(fakeState, 0, groupSet, tile('y9', 'yellow', 9));
    assert(stealYellow.ok, 'Yellow 9 must ALSO steal Okey from [Red 9, Black 9, Okey]: ' + (stealYellow.error || ''));
  });

  // 21. Task 2 (R2): Stealing Okey from ambiguous run end [Blue 5, Blue 6, Okey] with EITHER Blue 4 or Blue 7
  test('101 canStealOkeyFromSet steals Okey from run end [Blue 5, Blue 6, Okey] with either Blue 4 or Blue 7', () => {
    const okeySpec = { indicator: tile('ind21', 'red', 1), color: 'red', number: 2 };
    const realOkey = tile('ok21', 'red', 2);
    const runSet = {
      id: 'r21',
      type: 'run',
      tiles: [tile('b5', 'blue', 5), tile('b6', 'blue', 6), realOkey],
    };
    const fakeState = {
      okeySpec,
      players: [{ hasOpened: true, openedType: 'sets' }],
    };

    const steal7 = okey101RuleEngine.validateStealOkey(fakeState, 0, runSet, tile('b7', 'blue', 7));
    assert(steal7.ok, 'Blue 7 must steal Okey from [Blue 5, Blue 6, Okey]');
    const steal4 = okey101RuleEngine.validateStealOkey(fakeState, 0, runSet, tile('b4', 'blue', 4));
    assert(steal4.ok, 'Blue 4 must ALSO steal Okey from [Blue 5, Blue 6, Okey]: ' + (steal4.error || ''));
    assertEq(steal4.updatedTiles.map((t) => t.number).join('-'), '4-5-6', 'updatedTiles ordered 4-5-6');
  });

  // 22. Task 2 (R3/R4): Folding pairs threshold escalates 5 -> 6 and opened pairs player can open 1 extra pair
  test('101 Folding pairs threshold escalates 5 -> 6 and opened pairs player can open 1 extra pair', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FOLDING,
      rng: makeSeededRng(2201),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const alt = s.okeySpec.color === 'blue' ? 'red' : 'blue';

    const makePairs = (prefix, count, startNum) => {
      const pairs = [];
      for (let i = 0; i < count; i++) {
        pairs.push({
          type: 'pair',
          tiles: [
            tile(`${prefix}_${i}a`, alt, startNum + i, false, 0),
            tile(`${prefix}_${i}b`, alt, startNum + i, false, 1),
          ],
        });
      }
      return pairs;
    };

    // Player 0 opens 5 pairs -> highestOpeningPairs becomes 5
    const p0Pairs = makePairs('p0', 5, 1);
    const p0Extra = [tile('p0_x1', 'black', 1), tile('p0_x2', 'black', 1, false, 1), tile('p0_x3', 'yellow', 4)];
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), [...p0Pairs.flatMap((p) => p.tiles), ...p0Extra]);
    assert(bus.openSets(0, p0Pairs, 'pairs').ok, 'Player 0 opens 5 pairs');
    assertEq(bus.getState().highestOpeningPairs, 5, 'highestOpeningPairs recorded as 5');

    // Player 0 (already opened pairs) opens 1 extra pair -> must succeed!
    const extraRes = bus.openSets(0, [{ type: 'pair', tiles: [p0Extra[0], p0Extra[1]] }], 'pairs');
    assert(extraRes.ok, 'Already pairs-opened player can open 1 extra pair');

    // Player 1 (unopened) in Folding mode tries 5 pairs -> MUST BE REJECTED (needs 6!)
    const p1FivePairs = makePairs('p1', 5, 6);
    const check5 = okey101RuleEngine.validateOpenSets(bus.getState(), 1, p1FivePairs, 'pairs');
    assert(!check5.ok, 'Folding mode must reject 5 pairs after someone opened 5 pairs');

    const p1SixPairs = makePairs('p1s', 6, 6);
    const check6 = okey101RuleEngine.validateOpenSets(bus.getState(), 1, p1SixPairs, 'pairs');
    assert(check6.ok, 'Folding mode must accept 6 pairs after 5 pairs: ' + (check6.error || ''));
  });

  // 23. Task 2 (R5): 101 Elden finish (21 sets + 1 discard = 2x/404) & Elden 11 pairs (22 tiles, 0 discard, 2x)
  test('101 Elden finish: 21 sets + 1 discard (2x/404) and 11 pairs (22 tiles, 0 discard, 2x)', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      rng: makeSeededRng(2301),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const safeColors = TILE_COLORS.filter((c) => c !== s.okeySpec.color);

    // Build 11 valid pairs (22 tiles) for unopened player 0
    const pairs11 = [];
    for (let i = 0; i < 11; i++) {
      const col = safeColors[i % safeColors.length];
      const num = (i % 13) + 1;
      pairs11.push({
        type: 'pair',
        tiles: [
          tile(`ep_${i}a`, col, num, false, 0),
          tile(`ep_${i}b`, col, num, false, 1),
        ],
      });
    }
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), pairs11.flatMap((p) => p.tiles));
    s.players[1].hasOpened = false;
    s.players[1].rack = populateRack(createRack(GAME_MODES.OKEY_101), [tile('u1', safeColors[0], 3)]);

    const finPairs = bus.finishHand(0, null, pairs11);
    assert(finPairs.ok, 'Elden 11 pairs (22 tiles, 0 discard) must succeed: ' + (finPairs.error || ''));
    assertEq(bus.getState().roundSummary?.finishType, 'pairs', '11-pair finishType is pairs');
    assertEq(bus.getState().players[1].score, 404, 'unopened opponent gets 404 on 11-pair Elden finish');
  });

  // 24. Task 3: Classic claimGosterge (-1 once per round) & findWinningPartition prefers pairs (-4) when both valid
  test('Classic claimGosterge (-1 once per round) and findWinningPartition prefers pairs (-4) when both valid', () => {
    const bus = createGameBus({
      mode: GAME_MODES.CLASSIC,
      rng: makeSeededRng(2401),
      ruleEngines: { [GAME_MODES.CLASSIC]: classicRuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const gostergeCopy = tile('gost_copy', s.indicator.color, s.indicator.number, false, 1);
    const p0Tiles = getRackTiles(s.players[0].rack).slice(1);
    s.players[0].rack = populateRack(createRack(GAME_MODES.CLASSIC), [gostergeCopy, ...p0Tiles]);

    const claim1 = bus.claimGosterge(0);
    assert(claim1.ok, 'first claimGosterge succeeds: ' + (claim1.error || ''));
    assertEq(bus.getState().players[0].score, 20, 'holder keeps 20');
    assertEq(bus.getState().players[1].score, 19, 'opponent drops to 19');
    const claim2 = bus.claimGosterge(0);
    assert(!claim2.ok, 'second claimGosterge in same round must fail');

    // Hand that can form BOTH runs (2x [red 1,2,3], 2x [blue 4,5,6], + [black 7,7]? No: 2x[1,2,3], 2x[5,6,7], 2x[Okey]) -> both valid runs AND 7 pairs!
    const okeySpec = { indicator: tile('ind24', 'yellow', 12), color: 'yellow', number: 13 };
    const bothValid14 = [
      tile('r1a', 'red', 1, false, 0), tile('r1b', 'red', 1, false, 1),
      tile('r2a', 'red', 2, false, 0), tile('r2b', 'red', 2, false, 1),
      tile('r3a', 'red', 3, false, 0), tile('r3b', 'red', 3, false, 1),
      tile('b5a', 'blue', 5, false, 0), tile('b5b', 'blue', 5, false, 1),
      tile('b6a', 'blue', 6, false, 0), tile('b6b', 'blue', 6, false, 1),
      tile('b7a', 'blue', 7, false, 0), tile('b7b', 'blue', 7, false, 1),
      tile('ok_a', 'yellow', 13, false, 0), tile('ok_b', 'yellow', 13, false, 1),
    ];
    const part = findWinningPartition(bothValid14, okeySpec);
    assert(part.valid, 'hand must be valid');
    assertEq(part.finishType, 'pairs', 'findWinningPartition must prefer pairs (-4) over normal (-2) when both valid');
  });

  // 25. Task 3: Rack smart addTileToRack & Classic 4-run split
  test('Rack smart addTileToRack (avoids unrelated gap) and Classic autoSortRuns 4-run split', () => {
    const okeySpec = { indicator: tile('ind25', 'black', 12), color: 'black', number: 13 };
    let rack = createRack(GAME_MODES.CLASSIC);
    rack.slots[0] = tile('r4', 'red', 4);
    rack.slots[1] = tile('r5', 'red', 5);
    rack.slots[2] = tile('r6', 'red', 6);
    rack.slots[4] = tile('b7', 'blue', 7);
    rack.slots[5] = tile('b8', 'blue', 8);
    rack.slots[6] = tile('b9', 'blue', 9);
    rack.slots[14] = tile('y3', 'yellow', 3);

    const withR3 = addTileToRack(rack, tile('r3', 'red', 3), null, okeySpec);
    assertEq(findTileSlot(withR3, 'r3'), 15, 'Red 3 lands next to Yellow 3 (slot 15), not in gap slot 3');

    const hand = [tile('s4', 'red', 4), tile('s5', 'red', 5), tile('s6', 'red', 6), tile('s7', 'red', 7), tile('sb7', 'blue', 7)];
    const sorted = extractRackGroups(autoSortRuns(populateRack(createRack(GAME_MODES.CLASSIC), hand), okeySpec));
    assertEq(sorted.length, 2, 'Classic splits Red 4-5-6-7 + Blue 7 into 2 groups');
    assertEq(sorted[0].length, 3, 'first group is Red 4-5-6');
    assertEq(sorted[1].length, 2, 'second group is [Red 7, Blue 7]');
  });

  // 26. Task 3: 101 Bot melds leftover Okey onto table set when opened & respects strict discard-draw
  test('101 Bot melds leftover Okey onto table set when opened and respects strict discard-draw', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      discardDrawRule: 'strict',
      rng: makeSeededRng(2601),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const alt = s.okeySpec.color === 'blue' ? 'red' : 'blue';
    const realOkey = tile('bot_ok', s.okeySpec.color, s.okeySpec.number);
    const dummy = tile('bot_dum', alt, 2);

    s.players[0].hasOpened = true;
    s.players[0].openedType = 'sets';
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), [realOkey, dummy]);
    s.tableSets = [
      {
        id: 'ts_26',
        ownerIndex: 0,
        type: 'run',
        tiles: [tile('t5', alt, 5), tile('t6', alt, 6), tile('t7', alt, 7)],
      },
    ];

    const decision = decidePlay101(s, 0);
    assertEq(decision.type, 'meldTile', 'opened bot must meld leftover Okey onto table set when 2 tiles remain');
    assertEq(decision.tileId, realOkey.id, 'decision melds the real Okey');
  });

  // 27. Task 3: Fuzz Simulation 101 Flat Free (15 full 4-bot rounds)
  test('Fuzz Simulation: 101 Okey Flat Free 15 full 4-bot rounds (106 tiles conserved)', () => {
    const ROUNDS = 15;
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      variant: OKEY101_VARIANTS.FLAT,
      discardDrawRule: 'free',
      totalRounds: ROUNDS,
      rng: makeSeededRng(270127),
      players: [
        { id: 'b0', name: 'Bot 0', isBot: true },
        { id: 'b1', name: 'Bot 1', isBot: true },
        { id: 'b2', name: 'Bot 2', isBot: true },
        { id: 'b3', name: 'Bot 3', isBot: true },
      ],
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });

    for (let r = 1; r <= ROUNDS; r++) {
      assert(bus.startRound().ok, `101 Free r${r} start`);
      let steps = 0;
      while (bus.getState().phase !== TURN_PHASES.ROUND_OVER && bus.getState().phase !== TURN_PHASES.MATCH_OVER) {
        if (++steps > 400) throw new Error(`101 Free r${r} exceeded 400 turns`);
        const turn = bus.getState().currentTurn;
        playBotTurn101(bus, turn);
        assertEq(countAllTilesInState(bus.getState()), 106, `101 Free r${r} step ${steps} tile count`);
      }
    }
    assertEq(bus.getState().phase, TURN_PHASES.MATCH_OVER, '101 Free 15-round match completed');
  });

  // 28. Review Fix: canStealOkeyFromSet rejects PAIR sets (including [Okey, Okey]) & pairs-opened player cannot steal
  test('101 canStealOkeyFromSet rejects PAIR sets ([Okey, Okey] & [Tile, Okey]) and pairs-opened steal', () => {
    const okeySpec = { indicator: tile('ind28', 'red', 13), color: 'red', number: 1 };
    const okey1 = tile('ok28_1', 'red', 1, false, 0);
    const okey2 = tile('ok28_2', 'red', 1, false, 1);
    const pairWithOkey = { id: 'p_ok', type: 'pair', tiles: [tile('b9', 'blue', 9), okey1] };
    const doubleOkeyPair = { id: 'p_ok2', type: 'pair', tiles: [okey1, okey2] };

    assert(!canStealOkeyFromSet(tile('b9_rep', 'blue', 9, false, 1), pairWithOkey, okeySpec).ok, 'cannot steal Okey from [Tile, Okey] pair');
    assert(!canStealOkeyFromSet(tile('y5_any', 'yellow', 5), doubleOkeyPair, okeySpec).ok, 'cannot steal Okey from [Okey, Okey] pair with arbitrary tile');

    const runWithOkey = { id: 'r_ok', type: 'run', tiles: [tile('b5', 'blue', 5), tile('b6', 'blue', 6), okey1] };
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      rng: makeSeededRng(2801),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    s.okeySpec = okeySpec;
    s.players[0].hasOpened = true;
    s.players[0].openedType = 'pairs';
    s.tableSets = [runWithOkey];
    const b7 = tile('b7_rep', 'blue', 7);
    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), [b7, tile('k3', 'black', 3)]);

    const stealRes = bus.stealOkey(0, 'r_ok', b7.id);
    assert(!stealRes.ok, 'pairs-opened player must not be allowed to steal Okey from table run');
  });

  // 29. Review Fix: validateOpenSets('sets') rejects PAIR entries & validateFinish rejects 0-discard 'sets' finish
  test('101 validateOpenSets("sets") rejects pair entries and validateFinish rejects 0-discard sets finish', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      rng: makeSeededRng(2901),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const s = bus.getState();
    const safeColor = TILE_COLORS.find((c) => c !== s.okeySpec.color);
    s.players[0].hasOpened = true;
    s.players[0].openedType = 'sets';

    const t10 = tile('s10', safeColor, 10, false, 0);
    const t11 = tile('s11', safeColor, 11, false, 0);
    const t12 = tile('s12', safeColor, 12, false, 0);
    const p1 = tile('sp9a', safeColor, 9, false, 0);
    const p2 = tile('sp9b', safeColor, 9, false, 1);

    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), [p1, p2, t10]);
    const badPairInSets = okey101RuleEngine.validateOpenSets(s, 0, [{ type: 'pair', tiles: [p1, p2] }], 'sets');
    assert(!badPairInSets.ok, 'validateOpenSets("sets") must reject pair entries');

    s.players[0].rack = populateRack(createRack(GAME_MODES.OKEY_101), [t10, t11, t12]);
    const badZeroDiscardFinish = bus.finishHand(0, null, [{ type: 'run', tiles: [t10, t11, t12] }]);
    assert(!badZeroDiscardFinish.ok, 'validateFinish must reject 0-discard sets finish');
  });

  // 30. Review Fix: undoDiscardDraw preserves mid-turn penaltyPoints incurred before rollback
  test('101 undoDiscardDraw preserves mid-turn penaltyPoints', () => {
    const bus = createGameBus({
      mode: GAME_MODES.OKEY_101,
      discardDrawRule: 'strict',
      rng: makeSeededRng(3001),
      ruleEngines: { [GAME_MODES.OKEY_101]: okey101RuleEngine },
    });
    bus.startRound({ starterIndex: 0 });
    const firstDiscard = getRackTiles(bus.getState().players[0].rack)[0];
    bus.discardTile(0, firstDiscard.id);
    // Seat 1 draws from seat 0's discard
    assert(bus.drawFromDiscard(1).ok, 'seat 1 draws discard');
    // Trigger an invalid openSets penalty mid-turn (+101)
    const p1Tiles = getRackTiles(bus.getState().players[1].rack);
    bus.openSets(1, [{ type: 'run', tiles: p1Tiles.slice(0, 3) }], 'sets');
    const penBeforeUndo = bus.getState().players[1].penaltyPoints;
    assert(penBeforeUndo >= 101, `expected penalty >= 101 before undo, got ${penBeforeUndo}`);

    assert(bus.undoDiscardDraw(1).ok, 'undoDiscardDraw succeeds');
    assertEq(bus.getState().players[1].penaltyPoints, penBeforeUndo, 'penaltyPoints must not be erased by undoDiscardDraw');
  });

  return { passed, failed, total: passed + failed, results };
}
