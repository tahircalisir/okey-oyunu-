# Türk Okey & 101 Okey Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate every known Classic Okey and 101 Okey rule/bot defect via TDD and rebuild the presentation layer into a 60 FPS modular, animated, touch-optimized offline PWA & Capacitor Android game.

**Architecture:** Keep the zero-dependency ES6+ game engine (`src/engine/*`, `src/ai/*`) strictly decoupled and multiplayer-ready while fixing all 101/Classic edge cases (0-tile discard finish, 0-discard pairs finish, multi-color/both-end Okey stealing, folding pair threshold, strict discard-draw with full turn snapshot rollback, bot Okey melding & step-by-step execution). Split the monolithic `src/ui/app.js` into focused ES6 UI modules (`storage`, `dom`, `tile-view` with persistent-slot DOM diffing, GPU `animator`, idle-0% Canvas 2D `fx-canvas`, `drag-drop`, thin `app` orchestrator) and sync `sw.js` precaching for offline PWA & Capacitor APK builds.

**Tech Stack:** Vanilla ES6+ Modules, HTML5, CSS3, Web Animations API, Canvas 2D, Web Audio API, PWA Service Worker, Capacitor 6 (Android APK via GitHub Actions), Headless Edge verification runner (`tests/engine-test.html`, `tests/ui-test.html`).

**Spec:** [2026-12-10-okey-101-overhaul-design.md](file:///c:/Users/Tahir/OneDrive/Masaüstü/okey%20oyunu/docs/superpowers/specs/2026-12-10-okey-101-overhaul-design.md)

## Global Constraints

- Pure ES6+ browser modules only — zero npm runtime dependencies, zero bundler/build step required for web/PWA execution.
- 100% offline capable — zero external fonts, icons, audio files, or CDN scripts; every new file in `src/ui/` must be added to `PRECACHE_URLS` in `sw.js`.
- Mobile landscape-first (`100dvh`, `env(safe-area-inset-*)`, no page overflow/scroll), supporting both touch and mouse via Pointer Events.
- All face-up tiles remain clean white/ivory melamine with crisp, distinct Red, Blue, Black, and Yellow colors; real Okey tiles render as plain smooth white/ivory flipped tiles (no inner box/circle); Fake Jokers show purple `★`.
- Backward-compatible core engine exports (`createGameBus`, `playBotTurn101`, `executeClassicBotTurn`, `tests/verify.mjs`, `tests/engine-test.html`).
- Local test execution uses Headless Edge with `--headless=new --no-sandbox --disable-gpu --allow-file-access-from-files` on `file:///` test pages (since Node.js is not installed locally).

## Review Focus

1. **Strict discard-draw mid-turn rollback after opening/melding another tile:** If an opened player draws `tileX` from discard in `strict` mode, melds a different tile first, and then calls `undoDiscardDraw`, the entire turn must cleanly roll back (restoring `tableSets`, rack, scores, and `prevPlayer.discards`) with exact 106-tile conservation. *(Pinned in Task 1)*
2. **101 Okey final-tile discard of an Okey or playable (`işler`) tile:** Discarding the last remaining tile on an opened player's rack must immediately win the round WITHOUT applying a `+101` `okey_discard` or `isler_tas` penalty, and must apply 2x multiplier when that final discard is an Okey. *(Pinned in Task 1)*
3. **Stealing an Okey from a 3-tile group with either missing color OR from an ambiguous run end (`[5, 6, Okey]`):** Both missing colors (`Blue 9` and `Yellow 9` for `[Red 9, Black 9, Okey]`) and both valid run ends (`4` and `7` for `[5, 6, Okey]`) must succeed and produce properly ordered `updatedTiles`. *(Pinned in Task 2)*
4. **101 pairs-opened player finishing on final 2-tile pair (0 discard) and Elden 11-pair finish (22 tiles, 0 discard):** Both paths must finish with `finishType: 'pairs'` (2x multiplier) and 106-tile conservation, while `'sets'` `openSets` and `meldTile` still reject leaving 0 tiles. *(Pinned in Task 1 & Task 2)*
5. **`Yere Aç` with valid 101+ sets alongside an unrelated 3-tile cluster on the rack:** Clicking `Yere Aç` must open only valid sets without incurring a false `+101` penalty, and `patchRack` must reuse the same 28/30 `.rack-slot` DOM elements across selections/renders without losing drag handlers. *(Pinned in Task 5 & Task 7)*

---

### Task 1: Core Engine & GameBus Rule Integrity

**Files:**
- Modify: `src/engine/types.js`
- Modify: `src/engine/game-bus.js`
- Test: `tests/verify-core.js`

**Interfaces:**
- Consumes: `ACTION_TYPES`, `GAME_MODES`, `OKEY101_VARIANTS`, `TURN_PHASES`, `SET_TYPES` (`types.js`); `isOkeyTile` (`deck.js`); `getRackTiles`, `addTileToRack`, `removeTileFromRack` (`rack.js`).
- Produces:
  - `ACTION_TYPES.UNDO_DISCARD_DRAW = 'undoDiscardDraw'`
  - `DISCARD_DRAW_RULES = Object.freeze({ STRICT: 'strict', FREE: 'free' })`
  - `GameBus` option & state fields: `discardDrawRule` (`'strict'` default for 101), `highestOpeningPairs` (`0` per round), `usedDiscardTileThisTurn` (`boolean`), `turnSnapshotBeforeDiscardDraw` (`Object | null`).
  - `bus.undoDiscardDraw(playerIndex)` -> `{ ok, state, tile?, error? }`
  - `_handleDiscardTile`: auto-finishes in 101 when `player.hasOpened && getRackTiles(nextRack).length === 0` (no discard penalty on finishing tile; `finishType: isOkey ? 'okey' : player.openedType === 'pairs' ? 'pairs' : 'normal'`).
  - `_handleOpenSets`: allows 0 remaining tiles when `openType === 'pairs'` and auto-finishes round (`finishType: 'pairs'`); keeps `>= 1` tile guard for `openType === 'sets'`.
  - `_handleDiscardTile`: in `101` `strict` mode, rejects discard if `s.drewFromDiscardThisTurn && !s.usedDiscardTileThisTurn`; in `free` mode, rejects discarding the exact same tile ID drawn from discard this turn (`tileId === s.drewFromDiscardThisTurn?.id`) unless it finishes the hand.

- [ ] **Step 1: Write failing tests in `tests/verify-core.js` for Task 1**
  Add tests to `runAllTests()` covering:
  - `101 discardTile on final tile auto-finishes without +101 penalty (normal and Okey 2x)`
  - `101 pairs openSets with final 2-tile pair (0 remaining) auto-finishes with pairs 2x`
  - `101 strict discard-draw blocks discard until tileX is used and undoDiscardDraw rolls back mid-turn melds conserving 106 tiles`
  - `101 free discard-draw allows discarding another tile but blocks discarding exact same drawn tile`

- [ ] **Step 2: Run `tests/engine-test.html` in Headless Edge to verify the new tests FAIL**
  Run: Headless Edge `--dump-dom` on `file:///c:/Users/Tahir/OneDrive/Masa%C3%BCst%C3%BC/okey%20oyunu/tests/engine-test.html`
  Expected: FAIL on the 4 newly added Task 1 tests (`15/19 passed, 4 failed`).

- [ ] **Step 3: Implement `DISCARD_DRAW_RULES` & `ACTION_TYPES.UNDO_DISCARD_DRAW` in `src/engine/types.js`**
  Export `DISCARD_DRAW_RULES = Object.freeze({ STRICT: 'strict', FREE: 'free' })` and add `UNDO_DISCARD_DRAW: 'undoDiscardDraw'` to `ACTION_TYPES`.

- [ ] **Step 4: Implement R1, R3 (`highestOpeningPairs`), R4 (`pairs` 0-tile finish), and R6 (`strict`/`free` + `undoDiscardDraw` snapshot rollback) in `src/engine/game-bus.js`**
  - Deep-clone helper `_snapshotForUndo(s)` capturing `{ players, tableSets, highestOpeningScore, highestOpeningPairs, lastDiscard }` (cloning racks/slots, discards arrays, and tableSets arrays so rollback is 100% pure).
  - Track `usedDiscardTileThisTurn` whenever `s.drewFromDiscardThisTurn` is included in `openSets`, `meldTile`, or `stealOkey`; once true, clear `turnSnapshotBeforeDiscardDraw = null`.
  - Extract shared `_completeRound(tempState, winnerIndex, finishInfo)` helper used by `_handleFinishHand`, `_handleDiscardTile` (101 0-tile auto-finish), and `_handleOpenSets` (`pairs` 0-tile auto-finish) so scoring and `ROUND_OVER`/`MATCH_OVER` transitions never diverge.
  - Ensure `highestOpeningPairs` updates in `_handleOpenSets` when `openType === 'pairs'` and `addedTableSets.length > s.highestOpeningPairs`.

- [ ] **Step 5: Run `tests/engine-test.html` in Headless Edge to verify all Task 1 tests PASS**
  Expected: `19/19 test geçti (0 başarısız)`.

---

### Task 2: 101 Okey Rule Engine Fixes (Okey Steal, Folding Pairs, Elden Finish)

**Files:**
- Modify: `src/engine/okey101-rules.js`
- Test: `tests/verify-core.js`

**Interfaces:**
- Consumes: `state.highestOpeningPairs`, `state.variant`, `SET_TYPES`, `TILE_COLORS`, `OKEY101_MIN_PAIRS`.
- Produces:
  - `getRequiredOpeningPairs(state) -> number` (`5` in flat, `Math.max(5, (state.highestOpeningPairs || 0) + 1)` in folding when a player already opened pairs).
  - Updated `canStealOkeyFromSet(replacementTile, targetSet, okeySpec) -> { ok, stolenOkey?, updatedTiles?, error? }` supporting ANY missing color in a 3-tile group and ANY valid run placement (`[5, 6, Okey]` <- `4` or `7`).
  - Updated `validateOpenSets`: uses `getRequiredOpeningPairs(state)` when `!player.hasOpened && openType === 'pairs'`; allows `sets.length >= 1` when `player.hasOpened && player.openedType === 'pairs'`.
  - Updated `validateFinish`: supports 0-discard pairs finish (`discardTileId === null`, `arrangement` of valid pairs covering all remaining tiles: 11 pairs when unopened, or `>= 1` pairs covering remaining rack when already pairs-opened -> `{ ok: true, finishType: 'pairs' }`), plus Elden sets finish (`21` tiles + `1` discard -> `'elden'` or `'okey'`).

- [ ] **Step 1: Write failing tests in `tests/verify-core.js` for Task 2**
  Add tests covering:
  - `101 canStealOkeyFromSet steals Okey from 3-tile group with either missing color (Blue 9 or Yellow 9)`
  - `101 canStealOkeyFromSet steals Okey from run end [Blue 5, Blue 6, Okey] with either Blue 4 or Blue 7`
  - `101 Folding pairs threshold escalates 5 -> 6 and opened pairs player can lay down 1 extra pair`
  - `101 Elden finish: 21 sets + 1 discard (2x / 404 unopened) and 11 pairs (22 tiles, 0 discard, 2x)`

- [ ] **Step 2: Run `tests/engine-test.html` in Headless Edge to verify the new Task 2 tests FAIL**
  Expected: FAIL on the newly added Task 2 tests.

- [ ] **Step 3: Implement `getRequiredOpeningPairs`, multi-position `canStealOkeyFromSet`, and pairs/Elden `validateFinish` in `src/engine/okey101-rules.js`**
  - In `canStealOkeyFromSet`: find every real Okey index `i` in `targetSet.tiles`; construct `candidate = targetSet.tiles.map((t, idx) => idx === i ? replacementTile : t)`; test `validateGroup` (if `GROUP`) or `validateRun` (if `RUN`); on first valid match, return `{ ok: true, stolenOkey: targetSet.tiles[i], updatedTiles: recheck.orderedTiles || candidate }`.
  - Export `getRequiredOpeningPairs(state)` and wire it into `validateOpenSets`.
  - In `validateFinish`: allow `discardTileId === null` when `arrangement` covers all `remainingTiles` and `isPairs` is true (either `player.hasOpened && player.openedType === 'pairs'`, or `!player.hasOpened && arrangement.length >= getRequiredOpeningPairs(state)`).

- [ ] **Step 4: Run `tests/engine-test.html` in Headless Edge to verify all Task 2 tests PASS**
  Expected: `23/23 test geçti (0 başarısız)`.

---

### Task 3: Classic Rules Priority & Smarter Step-by-Step Bots

**Files:**
- Modify: `src/engine/classic-rules.js`
- Modify: `src/ai/classic-bot.js`
- Modify: `src/ai/okey101-bot.js`
- Test: `tests/verify-core.js`

**Interfaces:**
- Consumes: `getRequiredOpeningPairs` (`okey101-rules.js`), `GameBus` methods including `claimGosterge` and `undoDiscardDraw`, `state.discardDrawRule`.
- Produces:
  - `classic-rules.js`: `findWinningPartition` checks `findPairsPartition` before `findRunsAndGroupsPartition` (preferring higher-value `-4` pairs finish when both partitions exist).
  - `classic-bot.js`: `executeClassicBotStep(bus, playerIndex) -> { ok, done, actionTaken, tile?, error? }` (executes 1 atomic action per call: gosterge -> draw -> finish/discard) and keeps `executeClassicBotTurn(bus, playerIndex)` calling steps in a loop; improves `extractGreedySetsAndLeftovers` to account for duplicate tiles.
  - `okey101-bot.js`:
    - `decideDraw101`: honors `state.discardDrawRule === 'strict'` (only draws from discard if `topDiscard` is actually part of an immediate opening, meld, Okey steal, or finish); respects `getRequiredOpeningPairs(state)`.
    - `decidePlay101`: supports Elden finish (sets or 11 pairs), final 2-tile pair finish (0 discard) for pairs-opened bots, and melding real Okeys onto table sets when `rackTiles.length >= 2` (avoiding end-of-round +101 Okey penalty).
    - `executeBotStep101(bus, playerIndex) -> { ok, done, actionTaken, error? }` (executes 1 atomic action per call so UI can animate each bot action smoothly), keeping `playBotTurn101` calling steps in a loop.

- [ ] **Step 1: Write failing tests in `tests/verify-core.js` for Task 3**
  Add tests covering:
  - `Classic claimGosterge (-1 to opponents, once per round) & findWinningPartition prefers pairs (-4) when both valid`
  - `Rack smart addTileToRack (places Red 3 next to Yellow 3, avoids bridging gap) & autoSortRuns Classic 4-run split`
  - `101 Bot strict mode never gets stuck after drawFromDiscard & melds leftover Okey when opened`
  - `Fuzz Simulation: 101 Flat Strict (15 rounds), 101 Folding Strict (15 rounds), 101 Flat Free (15 rounds), Classic step-by-step (15 rounds)` (60 total full 4-bot rounds conserving 106 tiles with 0 stalls).

- [ ] **Step 2: Run `tests/engine-test.html` in Headless Edge to verify the new Task 3 tests FAIL**
  Expected: FAIL on new Task 3 tests (missing `executeBotStep101` / strict bot draw / pairs priority).

- [ ] **Step 3: Update `src/engine/classic-rules.js`, `src/ai/classic-bot.js`, and `src/ai/okey101-bot.js`**
  - Swap priority in `findWinningPartition` (`pairs` first, then `runsGroups`).
  - Add `executeClassicBotStep` and multi-copy handling in `classic-bot.js`.
  - Update `okey101-bot.js` (`findBestOpening101` accepting optional `requiredTileId` & `minPairs`, `decideDraw101` strict check using `requiredTileId = topDiscard.id`, `decidePlay101` Elden + final 2-tile pair + Okey melding, and `executeBotStep101`).

- [ ] **Step 4: Run `tests/engine-test.html` in Headless Edge to verify all Task 3 tests & 60+ fuzz rounds PASS**
  Expected: All tests pass (`0 başarısız`).

---

### Task 4: Visual Overhaul, Storage, DOM, Canvas FX & Flight Animator

**Files:**
- Modify: `index.html`
- Modify: `styles/main.css`
- Create: `src/ui/storage.js`
- Create: `src/ui/dom.js`
- Create: `src/ui/fx-canvas.js`
- Create: `src/ui/animator.js`

**Interfaces:**
- Produces:
  - `src/ui/storage.js`: `loadSettings() -> { playerName, mode, variant, discardDrawRule, totalRounds }`, `saveSettings(partial) -> void`.
  - `src/ui/dom.js`: `getDomRefs()`, `showToast(msg, durationMs)`, `showBotBubble(seat, text)`, `clearAllBotBubbles()`, `openScoreModal(state, viewOnly, formatters)`, `closeScoreModal()`, `openHelpModal(mode)`, `closeHelpModal()`.
  - `src/ui/fx-canvas.js`: `createFxCanvas(canvasEl) -> { celebrateWin(), sparkleAt(x, y, color), penaltyFlash(), clear() }` (auto-stops `requestAnimationFrame` when particle list is empty; respects `prefers-reduced-motion`).
  - `src/ui/animator.js`: `createTileAnimator(createTileFn) -> { fly({ fromEl, toEl, tile, okeySpec, forceFaceUp, durationMs }) -> Promise<void> }` (GPU `transform`/`opacity` flight arc; no-op when `prefers-reduced-motion` is set or elements lack geometry).

- [ ] **Step 1: Upgrade `index.html` and `styles/main.css`**
  - Add `#row-101-discard-rule` (`Katı (101)` / `Serbest`) inside `#menu-form`, `#btn-help` (`?`) in `.hud-right`, `#btn-undo-discard` (`↩ Geri Bırak`) in `.action-bar`, `#fx-canvas` overlay inside `#game-screen`, and `#help-modal` (concise Classic & 101 Turkish rules reference).
  - Polish `styles/main.css` (`main.css?v=8`): subtle mahogany table frame border around `#game-screen`, richer emerald felt weave + spotlight vignette, tactile 3D wooden rack rails, crisp white/ivory melamine tiles (preserving plain smooth white `.tile.is-okey.tile-flipped` and distinct vivid 4 colors), `.btn-finish-ready` golden pulse, `.btn-undo`, `.round-finish-badge`, and `#fx-canvas` (`position: fixed; inset: 0; pointer-events: none; z-index: 8000`).

- [ ] **Step 2: Create `src/ui/storage.js` and `src/ui/dom.js`**
  - `storage.js`: safe `try/catch` `localStorage` JSON read/write under key `'okey_101_settings_v1'`.
  - `dom.js`: central DOM lookup, toast queue, bot speech bubbles (`#opp-bubble-1..3`), detailed score modal showing finish reason badge (`Normal`, `Çifte (2×)`, `Okey Atarak (2×)`, `Elden (2×)`, `Açmamış (202)`), and help modal toggle.

- [ ] **Step 3: Create `src/ui/fx-canvas.js` and `src/ui/animator.js`**
  - `fx-canvas.js`: DPR-scaled Canvas 2D particle system that attaches resize listener, starts `requestAnimationFrame` on burst, and calls `cancelAnimationFrame` automatically once all particles fade out.
  - `animator.js`: clones/builds tile element at `fromRect`, animates smoothly along a slight upward arc to `toRect` via `element.animate(...)` (with immediate cleanup on finish/cancel).

- [ ] **Step 4: Quick syntax & DOM check via Headless Edge**
  Verify `index.html` loads cleanly with new IDs (`btn-help`, `btn-undo-discard`, `fx-canvas`, `help-modal`, `row-101-discard-rule`).

---

### Task 5: 60 FPS Diff-Render Tile View & Touch Drag-Drop Module

**Files:**
- Create: `src/ui/tile-view.js`
- Create: `src/ui/drag-drop.js`

**Interfaces:**
- Consumes: `isOkeyTile` (`deck.js`), `validateSet`, `validatePair` (`okey101-rules.js`).
- Produces:
  - `src/ui/tile-view.js`:
    - `COLOR_LABELS_TR`
    - `createTileElement(tile, okeySpec, { mini, forceFaceUp }) -> HTMLElement`
    - `analyze101Rack(rack, okeySpec) -> { setSum, pairCount, validSets, validPairs, slotClassMap, slotBadgeMap }` (single source of truth for rack badges, `Per Toplamı`, AND smart `Yere Aç` / `Çift Aç`!).
    - `patchRack({ rackEl, rack, okeySpec, is101, selectedTileId, justDrawnTileId, analysis, attachTileHandlers }) -> void` — creates fixed 28/30 `.rack-slot` nodes only when `rack.totalSlots` changes and diffs each slot's tile ID, selection class, valid-slot highlight, and badge in place (zero `innerHTML = ''` rebuilds!).
  - `src/ui/drag-drop.js`:
    - `createDragDropController({ getState, onSelectTile, onFastDiscard, onMoveTile, onDiscardTile, onMeldTile, onClassicFinish, onClickSound }) -> { attachTile(tileEl, tile, slotIndex), cleanup() }`
    - Supports single-tap single-tile select, **double-tap fast discard** (within 320ms on same tile in PLAY phase), rack slot drag, discard drop, 101 `.meld-group` drop, and Classic `#indicator-pile` finish drop.

- [ ] **Step 1: Create `src/ui/tile-view.js`**
  Implement `createTileElement`, `analyze101Rack`, and `patchRack` preserving DOM `.rack-slot` elements across renders and storing `slot._renderedTileId` / `slot._renderedKey` so unchanged slots aren't recreated.

- [ ] **Step 2: Create `src/ui/drag-drop.js`**
  Implement `createDragDropController` with full `pointerdown` / `pointermove` / `pointerup` / `pointercancel` / `lostpointercapture` / `window blur` cleanup, double-tap fast discard detection, and hover highlights (`.drag-over`, `.discard-drop-over`, `.meld-drop-over`, `.finish-drop-over`).

---

### Task 6: Thin Orchestrator (`src/ui/app.js`) & Offline PWA Cache (`sw.js`)

**Files:**
- Modify: `src/ui/app.js`
- Modify: `sw.js`

**Interfaces:**
- Consumes: All modules from Tasks 1–5 (`GameBus`, `classicRuleEngine`, `okey101RuleEngine`, `executeClassicBotStep`, `executeBotStep101`, `storage`, `dom`, `tile-view`, `animator`, `fx-canvas`, `drag-drop`, `sound`).
- Produces: Clean ~260-line `src/ui/app.js` orchestrating menu persistence, paced ~320ms bot steps, 2.5s Classic Gösterge human grace window, flight animations & Canvas FX triggers, smart `Yere Aç` / `Çift Aç` / Elden `Bitir` / `↩ Geri Bırak`, and `sw.js` (`okey-101-v4`) precaching every module.

- [ ] **Step 1: Refactor `src/ui/app.js` to wire all new UI modules and rule upgrades**
  - Load/save menu preferences via `storage.js` (`playerName`, `mode`, `variant`, `discardDrawRule`, `totalRounds`).
  - Wire `patchRack` + `analyze101Rack` so `Yere Aç` opens only `analysis.validSets` (never triggering unfair +101 penalties on unrelated adjacent tiles!), `Çift Aç` opens `analysis.validPairs` (requiring `getRequiredOpeningPairs(state)` only when `!p0.hasOpened`, and `>= 1` pair after opening), and `Bitir` in 101 handles normal 1-tile finish, Elden sets finish, and 11-pair / final-pair 0-discard finish.
  - Wire `btnUndoDiscard` (`↩ Geri Bırak`): visible in 101 `strict` mode whenever `myTurn && phase === PLAY && state.turnSnapshotBeforeDiscardDraw`.
  - Wire paced step-by-step bot timer (`~320ms` per step via `executeClassicBotStep` / `executeBotStep101`) + 2.5s human Gösterge window on round start when a bot starts and player 0 holds the indicator tile.
  - Trigger `animator.fly(...)` on draw/discard and `fxCanvas` on win (`celebrateWin()`), Gösterge / Okey steal (`sparkleAt(...)`), and `+101` penalty (`penaltyFlash()`).
  - Add golden `.btn-finish-ready` highlight on `#btn-finish-hand` in Classic Okey when `findBestFinishMove` succeeds.

- [ ] **Step 2: Update `sw.js` precache list and cache version**
  Bump `CACHE_NAME = 'okey-101-v4'` and add `./src/ui/storage.js`, `./src/ui/dom.js`, `./src/ui/tile-view.js`, `./src/ui/animator.js`, `./src/ui/fx-canvas.js`, `./src/ui/drag-drop.js` to `PRECACHE_URLS`.

---

### Task 7: UI Integration Tests & Full End-to-End Verification

**Files:**
- Create: `tests/ui-test.html`
- Verify: `tests/engine-test.html`, `index.html`, `sw.js`, `manifest.json`, `package.json`, `capacitor.config.json`

- [ ] **Step 1: Create `tests/ui-test.html` testing the new modular UI stack**
  Verify in real browser DOM:
  - `storage.js` round-trip persistence.
  - `tile-view.js` `patchRack` DOM node stability: render twice with selection toggle and confirm exact same `.rack-slot` element references (`beforeSlot === afterSlot`) are preserved without destruction!
  - `analyze101Rack` filters out an invalid 3-tile cluster alongside valid 101+ sets and computes exact points & badges.
  - `fx-canvas.js` starts and cleanly stops rAF when idle; `animator.js` resolves cleanly.
  - `sw.js` `PRECACHE_URLS` contains every `.js` file under `src/`.

- [ ] **Step 2: Run ALL verification commands fresh in Headless Edge (`verification-before-completion`)**
  - Run `tests/engine-test.html` -> confirm **100% tests pass (`0 başarısız`)**, including all 60+ fuzz rounds.
  - Run `tests/ui-test.html` -> confirm **100% UI tests pass (`0 başarısız`)**.
  - Run `index.html` -> confirm **0 JS/console/module errors** and full menu/game render.
  - Verify JSON validity of `manifest.json`, `package.json`, `capacitor.config.json`.

- [ ] **Step 3: Report fresh evidence to the user and offer to launch the game in browser**
