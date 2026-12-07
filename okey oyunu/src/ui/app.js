import {
  GAME_MODES,
  OKEY101_VARIANTS,
  TURN_PHASES,
} from '../engine/types.js';
import { getTilePointValue, isOkeyTile } from '../engine/deck.js';
import { extractRackGroups, getRackTiles } from '../engine/rack.js';
import { createGameBus } from '../engine/game-bus.js';
import { classicRuleEngine } from '../engine/classic-rules.js';
import { okey101RuleEngine } from '../engine/okey101-rules.js';
import { executeClassicBotTurn, findBestFinishMove } from '../ai/classic-bot.js';
import { playBotTurn101 } from '../ai/okey101-bot.js';
import { sound } from './sound.js';

const COLOR_LABELS_TR = {
  red: 'Kırmızı',
  black: 'Siyah',
  blue: 'Mavi',
  yellow: 'Sarı',
};

const els = {
  portraitWarning: document.getElementById('portrait-warning'),
  btnDismissPortrait: document.getElementById('btn-dismiss-portrait'),
  mainMenu: document.getElementById('main-menu'),
  gameScreen: document.getElementById('game-screen'),
  menuForm: document.getElementById('menu-form'),
  row101Variant: document.getElementById('row-101-variant'),
  inputPlayerName: document.getElementById('input-player-name'),
  selectRounds: document.getElementById('select-rounds'),
  btnMenuSound: document.getElementById('btn-menu-sound'),
  btnBackMenu: document.getElementById('btn-back-menu'),
  btnGameSound: document.getElementById('btn-game-sound'),
  btnScores: document.getElementById('btn-scores'),
  hudModeBadge: document.getElementById('hud-mode-badge'),
  hudRoundBadge: document.getElementById('hud-round-badge'),
  hudThresholdBadge: document.getElementById('hud-threshold-badge'),
  turnBanner: document.getElementById('turn-banner'),
  btnDrawDeck: document.getElementById('btn-draw-deck'),
  deckCount: document.getElementById('deck-count'),
  indicatorSlot: document.getElementById('indicator-tile-slot'),
  okeyHint: document.getElementById('okey-hint'),
  meldsArea: document.getElementById('melds-area'),
  meldsList: document.getElementById('melds-list'),
  playerRack: document.getElementById('player-rack'),
  playerNameLabel: document.getElementById('player-name-label'),
  playerScoreLabel: document.getElementById('player-score-label'),
  playerSelectedSum: document.getElementById('player-selected-sum'),
  btnSortRuns: document.getElementById('btn-sort-runs'),
  btnSortPairs: document.getElementById('btn-sort-pairs'),
  btnOpen101: document.getElementById('btn-open-101'),
  btnOpenPairs101: document.getElementById('btn-open-pairs-101'),
  btnDiscardSelected: document.getElementById('btn-discard-selected'),
  btnFinishHand: document.getElementById('btn-finish-hand'),
  toastContainer: document.getElementById('toast-container'),
  roundModal: document.getElementById('round-modal'),
  modalTitle: document.getElementById('modal-title'),
  modalSubtitle: document.getElementById('modal-subtitle'),
  modalScoreBody: document.getElementById('modal-score-body'),
  btnModalClose: document.getElementById('btn-modal-close'),
  btnNextRound: document.getElementById('btn-next-round'),
  btnModalMenu: document.getElementById('btn-modal-menu'),
};

const uiState = {
  selectedMode: GAME_MODES.CLASSIC,
  selectedVariant: OKEY101_VARIANTS.FLAT,
  bus: null,
  unsubscribe: null,
  botTimer: null,
  selectedTileIds: new Set(),
  drag: null,
};

// --- Toast Helper ---
function showToast(message, durationMs = 2600) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, durationMs);
}

// --- Sound UI Sync ---
function syncSoundButtons() {
  const on = sound.enabled;
  els.btnMenuSound.textContent = on ? '🔊 Açık' : '🔇 Kapalı';
  els.btnMenuSound.classList.toggle('active', on);
  els.btnMenuSound.setAttribute('aria-pressed', String(on));
  els.btnGameSound.textContent = on ? '🔊' : '🔇';
}

// --- Tile Element Builder ---
function createTileElement(tile, okeySpec, { mini = false } = {}) {
  const el = document.createElement('div');
  el.className = 'tile';
  el.dataset.tileId = tile.id;

  if (tile.isFakeJoker) {
    el.classList.add('tile-joker');
    const num = document.createElement('span');
    num.className = 'tile-num';
    num.textContent = '★';
    const dot = document.createElement('span');
    dot.className = 'tile-dot';
    el.append(num, dot);
    el.title = 'Sahte Okey';
  } else {
    el.classList.add(`tile-${tile.color}`);
    const num = document.createElement('span');
    num.className = 'tile-num';
    num.textContent = String(tile.number);
    const dot = document.createElement('span');
    dot.className = 'tile-dot';
    el.append(num, dot);
  }

  if (okeySpec && isOkeyTile(tile, okeySpec)) {
    el.classList.add('is-okey');
    el.title = 'Okey';
  }

  if (mini) {
    el.style.cursor = 'default';
  }
  return el;
}

// --- Menu Interactions ---
document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playButton();
    uiState.selectedMode = btn.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    els.row101Variant.classList.toggle('hidden', uiState.selectedMode !== GAME_MODES.OKEY_101);
  });
});

document.querySelectorAll('[data-variant]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playButton();
    uiState.selectedVariant = btn.dataset.variant;
    document.querySelectorAll('[data-variant]').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

els.btnDismissPortrait.addEventListener('click', () => {
  sound.playButton();
  els.portraitWarning.classList.add('dismissed');
});

els.btnMenuSound.addEventListener('click', () => {
  sound.toggle();
  syncSoundButtons();
});

els.btnGameSound.addEventListener('click', () => {
  sound.toggle();
  syncSoundButtons();
});

els.menuForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sound.playButton();
  startNewMatch();
});

els.btnBackMenu.addEventListener('click', () => {
  sound.playButton();
  returnToMenu();
});

els.btnModalMenu.addEventListener('click', () => {
  sound.playButton();
  els.roundModal.classList.add('hidden');
  returnToMenu();
});

els.btnModalClose.addEventListener('click', () => {
  sound.playButton();
  els.roundModal.classList.add('hidden');
});

els.btnNextRound.addEventListener('click', () => {
  sound.playButton();
  els.roundModal.classList.add('hidden');
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.phase === TURN_PHASES.MATCH_OVER) {
    startNewMatch();
  } else {
    uiState.selectedTileIds.clear();
    uiState.bus.startRound();
    scheduleBotIfNeeded();
  }
});

els.btnScores.addEventListener('click', () => {
  sound.playButton();
  if (!uiState.bus) return;
  openScoreModal(true);
});

// --- Match Lifecycle ---
function startNewMatch() {
  clearBotTimer();
  if (uiState.unsubscribe) {
    uiState.unsubscribe();
    uiState.unsubscribe = null;
  }
  uiState.selectedTileIds.clear();

  const playerName = (els.inputPlayerName.value || '').trim() || 'Oyuncu';
  const totalRounds = Number(els.selectRounds.value) || 5;
  const mode = uiState.selectedMode;
  const variant = uiState.selectedVariant;

  const bus = createGameBus({
    mode,
    variant,
    totalRounds,
    players: [
      { id: 'player-0', name: playerName, isBot: false },
      { id: 'player-1', name: 'Sağ Bot', isBot: true },
      { id: 'player-2', name: 'Karşı Bot', isBot: true },
      { id: 'player-3', name: 'Sol Bot', isBot: true },
    ],
    ruleEngines: {
      [GAME_MODES.CLASSIC]: classicRuleEngine,
      [GAME_MODES.OKEY_101]: okey101RuleEngine,
    },
  });

  uiState.bus = bus;
  uiState.unsubscribe = bus.subscribe(handleBusEvent);

  els.mainMenu.classList.remove('screen-active');
  els.gameScreen.classList.add('screen-active');
  els.roundModal.classList.add('hidden');

  bus.startRound({ starterIndex: 0 });
  render();
  scheduleBotIfNeeded();
}

function returnToMenu() {
  clearBotTimer();
  if (uiState.unsubscribe) {
    uiState.unsubscribe();
    uiState.unsubscribe = null;
  }
  uiState.bus = null;
  uiState.selectedTileIds.clear();
  els.gameScreen.classList.remove('screen-active');
  els.mainMenu.classList.add('screen-active');
}

function clearBotTimer() {
  if (uiState.botTimer) {
    clearTimeout(uiState.botTimer);
    uiState.botTimer = null;
  }
}

function handleBusEvent(event) {
  if (event.type === 'actionError') {
    if (uiState.bus?.getState().currentTurn === 0) {
      sound.playPenalty();
      showToast(event.error || 'Geçersiz hamle.');
    }
    return;
  }

  if (event.type === 'stateChange') {
    const actionType = event.action?.type;
    if (actionType === 'drawFromDeck' || actionType === 'drawFromDiscard') {
      sound.playTileDraw();
    } else if (actionType === 'discardTile') {
      sound.playTileDiscard();
      uiState.selectedTileIds.clear();
    } else if (actionType === 'openSets') {
      sound.playOpenSet();
      uiState.selectedTileIds.clear();
    } else if (actionType === 'meldTile' || actionType === 'stealOkey') {
      sound.playMeld();
      uiState.selectedTileIds.clear();
    } else if (actionType === 'finishHand') {
      sound.playWin();
      uiState.selectedTileIds.clear();
    }

    render();

    const state = event.state;
    if (state.phase === TURN_PHASES.ROUND_OVER || state.phase === TURN_PHASES.MATCH_OVER) {
      clearBotTimer();
      setTimeout(() => openScoreModal(false), 350);
    } else {
      scheduleBotIfNeeded();
    }
  }
}

function scheduleBotIfNeeded() {
  clearBotTimer();
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (
    (state.phase === TURN_PHASES.DRAW || state.phase === TURN_PHASES.PLAY) &&
    state.currentTurn !== 0
  ) {
    const botIndex = state.currentTurn;
    uiState.botTimer = setTimeout(() => {
      if (!uiState.bus) return;
      const current = uiState.bus.getState();
      if (current.currentTurn !== botIndex) return;
      if (current.mode === GAME_MODES.CLASSIC) {
        executeClassicBotTurn(uiState.bus, botIndex);
      } else {
        playBotTurn101(uiState.bus, botIndex);
      }
    }, 520);
  }
}

// --- Player Actions ---
els.btnDrawDeck.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.DRAW) {
    showToast('Şu an yerden taş çekemezsiniz.');
    return;
  }
  uiState.bus.drawFromDeck(0);
});

document.getElementById('discard-seat-3').addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.DRAW) {
    return;
  }
  uiState.bus.drawFromDiscard(0);
});

document.getElementById('discard-seat-0').addEventListener('click', () => {
  discardSelectedTile();
});

els.btnDiscardSelected.addEventListener('click', () => {
  discardSelectedTile();
});

function discardSelectedTile() {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast('Taş atmak için sıranızın gelmesini bekleyin.');
    return;
  }
  if (uiState.selectedTileIds.size !== 1) {
    showToast('Atmak için ıstakadan 1 taş seçin.');
    return;
  }
  const [tileId] = Array.from(uiState.selectedTileIds);
  uiState.bus.discardTile(0, tileId);
}

els.btnSortRuns.addEventListener('click', () => {
  if (!uiState.bus) return;
  sound.playTileClick(1.05);
  uiState.bus.sortRackRuns(0);
});

els.btnSortPairs.addEventListener('click', () => {
  if (!uiState.bus) return;
  sound.playTileClick(0.95);
  uiState.bus.sortRackPairs(0);
});

els.btnOpen101.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast('Sıranızda ve taş çektikten sonra el açabilirsiniz.');
    return;
  }
  const groups = extractRackGroups(state.players[0].rack).filter((g) => g.length >= 3);
  if (groups.length === 0) {
    showToast('Istakada boşluklarla ayrılmış en az 3’lü perler oluşturun.');
    return;
  }
  uiState.bus.openSets(0, groups, 'sets');
});

els.btnOpenPairs101.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast('Sıranızda ve taş çektikten sonra çift açabilirsiniz.');
    return;
  }
  const pairs = extractRackGroups(state.players[0].rack).filter((g) => g.length === 2);
  if (pairs.length < 5) {
    showToast('Çift açmak için ıstakada boşluklarla ayrılmış en az 5 çift dizin.');
    return;
  }
  uiState.bus.openSets(0, pairs, 'pairs');
});

els.btnFinishHand.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast('Bitirmek için sıranızın gelmesini bekleyin.');
    return;
  }

  let discardId = null;
  if (uiState.selectedTileIds.size === 1) {
    [discardId] = Array.from(uiState.selectedTileIds);
  } else if (state.mode === GAME_MODES.CLASSIC) {
    const tiles = getRackTiles(state.players[0].rack);
    const best = findBestFinishMove(tiles, state.okeySpec);
    if (best) {
      uiState.bus.finishHand(0, best.discardTile.id, best.sets);
      return;
    }
    showToast('Bitirmek için atacağınız taşı seçin veya elinizi tamamlayın.');
    return;
  } else {
    const tiles = getRackTiles(state.players[0].rack);
    if (tiles.length === 1) {
      discardId = tiles[0].id;
    }
  }

  uiState.bus.finishHand(0, discardId);
});

// --- Pointer Events Drag & Drop on Wooden Rack ---
function cleanupDrag() {
  const drag = uiState.drag;
  uiState.drag = null;

  if (drag) {
    if (drag.hoveredSlot) {
      drag.hoveredSlot.classList.remove('drag-over');
    }
    if (drag.ghost) {
      drag.ghost.remove();
    }
    if (drag.tileEl) {
      drag.tileEl.style.opacity = '';
      drag.tileEl.style.transform = '';
      drag.tileEl.style.zIndex = '';
      try {
        if (drag.tileEl.hasPointerCapture?.(drag.pointerId)) {
          drag.tileEl.releasePointerCapture(drag.pointerId);
        }
      } catch {
        // Ignore if pointer capture was already released
      }
    }
  }

  document.querySelectorAll('.tile-drag-ghost').forEach((el) => el.remove());
  document.querySelectorAll('.rack-slot.drag-over').forEach((el) => el.classList.remove('drag-over'));
}

window.addEventListener('blur', cleanupDrag);
window.addEventListener('pointercancel', cleanupDrag);

function attachTilePointerHandlers(tileEl, tile, slotIndex) {
  tileEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();

    cleanupDrag();

    const rect = tileEl.getBoundingClientRect();
    uiState.drag = {
      pointerId: e.pointerId,
      tile,
      fromSlot: slotIndex,
      tileEl,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      active: false,
      ghost: null,
      hoveredSlot: null,
    };
    try {
      tileEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  });

  tileEl.addEventListener('pointermove', (e) => {
    const drag = uiState.drag;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.active && Math.hypot(dx, dy) > 6) {
      drag.active = true;
      const ghost = drag.tileEl.cloneNode(true);
      ghost.classList.remove('selected');
      ghost.classList.add('tile-drag-ghost');
      ghost.style.width = `${drag.width}px`;
      ghost.style.height = `${drag.height}px`;
      ghost.style.left = `${e.clientX - drag.offsetX}px`;
      ghost.style.top = `${e.clientY - drag.offsetY}px`;
      document.body.appendChild(ghost);
      drag.ghost = ghost;
      drag.tileEl.style.opacity = '0.28';
    }

    if (drag.active && drag.ghost) {
      drag.ghost.style.left = `${e.clientX - drag.offsetX}px`;
      drag.ghost.style.top = `${e.clientY - drag.offsetY}px`;

      drag.ghost.style.display = 'none';
      const target = document.elementFromPoint(e.clientX, e.clientY);
      drag.ghost.style.display = '';

      if (drag.hoveredSlot) {
        drag.hoveredSlot.classList.remove('drag-over');
        drag.hoveredSlot = null;
      }

      const slotEl = target?.closest?.('.rack-slot');
      if (slotEl) {
        slotEl.classList.add('drag-over');
        drag.hoveredSlot = slotEl;
      }
    }
  });

  tileEl.addEventListener('pointerup', (e) => {
    const drag = uiState.drag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const wasActive = drag.active;
    const draggedTile = drag.tile;
    const fromSlot = drag.fromSlot;
    cleanupDrag();

    if (!wasActive) {
      // Single tap: toggle selection
      sound.playTileClick(1.1);
      if (uiState.selectedTileIds.has(draggedTile.id)) {
        uiState.selectedTileIds.delete(draggedTile.id);
      } else {
        uiState.selectedTileIds.add(draggedTile.id);
      }
      render();
      return;
    }

    const dropTarget = document.elementFromPoint(e.clientX, e.clientY);
    const discardEl = dropTarget?.closest?.('#discard-seat-0');
    if (discardEl && uiState.bus) {
      const state = uiState.bus.getState();
      if (state.currentTurn === 0 && state.phase === TURN_PHASES.PLAY) {
        uiState.bus.discardTile(0, draggedTile.id);
        return;
      }
    }

    const slotEl = dropTarget?.closest?.('.rack-slot');
    if (slotEl && uiState.bus) {
      const toSlot = Number(slotEl.dataset.slotIndex);
      if (!Number.isNaN(toSlot) && toSlot !== fromSlot) {
        sound.playTileClick(0.98);
        uiState.bus.moveRackTile(0, fromSlot, toSlot);
      }
    }
  });

  tileEl.addEventListener('pointercancel', (e) => {
    if (uiState.drag?.pointerId === e.pointerId) {
      cleanupDrag();
    }
  });

  tileEl.addEventListener('lostpointercapture', (e) => {
    if (uiState.drag?.pointerId === e.pointerId) {
      cleanupDrag();
    }
  });
}

// --- Render ---
function render() {
  if (!uiState.bus) return;
  cleanupDrag();
  const state = uiState.bus.getState();
  const is101 = state.mode === GAME_MODES.OKEY_101;
  const myTurn = state.currentTurn === 0;

  // HUD
  els.hudModeBadge.textContent = is101
    ? `101 Okey (${state.variant === OKEY101_VARIANTS.FOLDING ? 'Katlamalı' : 'Düz'})`
    : 'Klasik Okey';
  els.hudRoundBadge.textContent = `El ${state.round} / ${state.totalRounds}`;
  els.hudThresholdBadge.classList.toggle('hidden', !is101);
  if (is101) {
    els.hudThresholdBadge.textContent = `Baraj: ${state.highestOpeningScore}`;
  }

  // Turn banner
  els.turnBanner.classList.toggle('my-turn', myTurn);
  if (state.phase === TURN_PHASES.ROUND_OVER) {
    els.turnBanner.textContent = 'El Bitti';
  } else if (state.phase === TURN_PHASES.MATCH_OVER) {
    els.turnBanner.textContent = 'Oyun Bitti';
  } else if (myTurn) {
    els.turnBanner.textContent =
      state.phase === TURN_PHASES.DRAW ? 'Sıra Sizde: Taş Çekin' : 'Sıra Sizde: Taş Atın';
  } else {
    els.turnBanner.textContent = `${state.players[state.currentTurn].name} oynuyor...`;
  }

  // Deck & Indicator
  els.deckCount.textContent = String(state.deck.length);
  els.btnDrawDeck.classList.toggle('can-draw', myTurn && state.phase === TURN_PHASES.DRAW);

  els.indicatorSlot.innerHTML = '';
  if (state.indicator) {
    els.indicatorSlot.appendChild(createTileElement(state.indicator, state.okeySpec, { mini: true }));
  }
  if (state.okeySpec) {
    els.okeyHint.textContent = `Okey: ${COLOR_LABELS_TR[state.okeySpec.color]} ${state.okeySpec.number}`;
  }

  // Opponents & Discards
  for (let seat = 1; seat <= 3; seat++) {
    const p = state.players[seat];
    const oppContainer = document.querySelector(`.opponent[data-seat="${seat}"]`);
    oppContainer.classList.toggle('active-turn', state.currentTurn === seat);
    document.getElementById(`opp-name-${seat}`).textContent = p.name;
    document.getElementById(`opp-score-${seat}`).textContent = `${p.score} p`;
    document.getElementById(`opp-tiles-${seat}`).textContent = `${getRackTiles(p.rack).length} taş`;

    const openBadge = document.getElementById(`opp-open-${seat}`);
    openBadge.classList.toggle('hidden', !(is101 && p.hasOpened));

    const discardEl = document.getElementById(`discard-seat-${seat}`);
    discardEl.innerHTML = '';
    if (p.discards.length > 0) {
      const topTile = p.discards[p.discards.length - 1];
      discardEl.appendChild(createTileElement(topTile, state.okeySpec, { mini: true }));
    } else if (seat === 3) {
      const hint = document.createElement('span');
      hint.className = 'discard-hint';
      hint.textContent = 'Yandan';
      discardEl.appendChild(hint);
    }

    if (seat === 3) {
      discardEl.classList.toggle(
        'can-draw',
        myTurn && state.phase === TURN_PHASES.DRAW && p.discards.length > 0
      );
    }
  }

  // Player Discard Zone
  const p0 = state.players[0];
  const p0DiscardEl = document.getElementById('discard-seat-0');
  p0DiscardEl.innerHTML = '';
  if (p0.discards.length > 0) {
    p0DiscardEl.appendChild(
      createTileElement(p0.discards[p0.discards.length - 1], state.okeySpec, { mini: true })
    );
  } else {
    const hint = document.createElement('span');
    hint.className = 'discard-hint';
    hint.textContent = 'Taş At';
    p0DiscardEl.appendChild(hint);
  }
  p0DiscardEl.classList.toggle('drop-ready', myTurn && state.phase === TURN_PHASES.PLAY);

  // 101 Melds Area
  els.meldsArea.classList.toggle('hidden', !is101);
  if (is101) {
    els.meldsList.innerHTML = '';
    for (const setObj of state.tableSets) {
      const groupEl = document.createElement('div');
      groupEl.className = 'meld-group';
      groupEl.title = 'Taş işlemek veya Okey çalmak için dokunun';
      for (const t of setObj.tiles) {
        groupEl.appendChild(createTileElement(t, state.okeySpec, { mini: true }));
      }
      groupEl.addEventListener('click', () => handleMeldGroupClick(setObj));
      els.meldsList.appendChild(groupEl);
    }
  }

  // Player Info & Buttons
  els.playerNameLabel.textContent = p0.name;
  els.playerScoreLabel.textContent = `${p0.score} p`;
  els.btnOpen101.classList.toggle('hidden', !is101);
  els.btnOpenPairs101.classList.toggle('hidden', !is101);
  els.btnDiscardSelected.disabled = !(
    myTurn &&
    state.phase === TURN_PHASES.PLAY &&
    uiState.selectedTileIds.size === 1
  );
  els.btnFinishHand.disabled = !(myTurn && state.phase === TURN_PHASES.PLAY);

  // Selected tiles point sum
  if (uiState.selectedTileIds.size > 0 && state.okeySpec) {
    const rackTiles = getRackTiles(p0.rack);
    let sum = 0;
    for (const t of rackTiles) {
      if (uiState.selectedTileIds.has(t.id)) {
        sum += getTilePointValue(t, state.okeySpec);
      }
    }
    els.playerSelectedSum.textContent = `Seçili: ${sum} p`;
    els.playerSelectedSum.classList.remove('hidden');
  } else {
    els.playerSelectedSum.classList.add('hidden');
  }

  // Wooden Rack
  els.playerRack.classList.toggle('rack-101', is101);
  els.playerRack.innerHTML = '';
  p0.rack.slots.forEach((tile, idx) => {
    const slot = document.createElement('div');
    slot.className = 'rack-slot';
    slot.dataset.slotIndex = String(idx);
    if (tile) {
      const tileEl = createTileElement(tile, state.okeySpec);
      if (uiState.selectedTileIds.has(tile.id)) {
        tileEl.classList.add('selected');
      }
      attachTilePointerHandlers(tileEl, tile, idx);
      slot.appendChild(tileEl);
    }
    els.playerRack.appendChild(slot);
  });
}

function handleMeldGroupClick(setObj) {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast('Sıranızda ve taş çektikten sonra taş işleyebilirsiniz.');
    return;
  }
  if (uiState.selectedTileIds.size !== 1) {
    showToast('İşlemek için ıstakadan 1 taş seçin.');
    return;
  }
  const [tileId] = Array.from(uiState.selectedTileIds);
  const res = uiState.bus.meldTile(0, tileId, setObj.id, 'auto');
  if (!res.ok) {
    // Try stealing okey if the set contains an okey
    const hasOkey = setObj.tiles.some((t) => isOkeyTile(t, state.okeySpec));
    if (hasOkey) {
      uiState.bus.stealOkey(0, setObj.id, tileId);
    }
  }
}

// --- Score Modal ---
function openScoreModal(viewOnly) {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  const isMatchOver = state.phase === TURN_PHASES.MATCH_OVER;

  if (viewOnly) {
    els.modalTitle.textContent = 'Puan Tablosu';
    els.modalSubtitle.textContent = `El ${state.round} / ${state.totalRounds}`;
    els.btnModalClose.classList.remove('hidden');
    els.btnNextRound.classList.add('hidden');
  } else {
    els.btnModalClose.classList.add('hidden');
    els.btnNextRound.classList.remove('hidden');
    els.modalTitle.textContent = isMatchOver ? 'Oyun Bitti!' : `El ${state.round} Sonucu`;
    els.btnNextRound.textContent = isMatchOver ? 'Yeni Oyun' : 'Sonraki El';

    if (state.winnerIndex !== null && state.winnerIndex !== undefined) {
      const winner = state.players[state.winnerIndex];
      els.modalSubtitle.textContent = `${winner.name} eli kazandı!`;
    } else {
      els.modalSubtitle.textContent = 'Deste bitti, el berabere tamamlandı.';
    }
  }

  els.modalScoreBody.innerHTML = '';
  const deltas = state.roundSummary?.deltas || [0, 0, 0, 0];
  state.players.forEach((p, idx) => {
    const tr = document.createElement('tr');
    const tdName = document.createElement('td');
    tdName.textContent = p.name;
    const tdDelta = document.createElement('td');
    const d = deltas[idx] || 0;
    tdDelta.textContent = d > 0 ? `+${d}` : String(d);
    const tdTotal = document.createElement('td');
    tdTotal.textContent = String(p.score);
    tr.append(tdName, tdDelta, tdTotal);
    els.modalScoreBody.appendChild(tr);
  });

  els.roundModal.classList.remove('hidden');
}

// --- Service Worker Registration (PWA) ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

syncSoundButtons();
