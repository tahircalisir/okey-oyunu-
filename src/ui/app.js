/**
 * Thin UI Orchestrator for Turkish Classic Okey & 101 Okey.
 * Connects GameBus, modular UI views, GPU tile flights, Canvas 2D FX, and paced bots.
 */

import {
  DISCARD_DRAW_RULES,
  GAME_MODES,
  OKEY101_VARIANTS,
  TURN_PHASES,
} from '../engine/types.js';
import { getRackTiles } from '../engine/rack.js';
import { createGameBus } from '../engine/game-bus.js';
import { classicRuleEngine, findGostergeInHand } from '../engine/classic-rules.js';
import {
  canStealOkeyFromSet,
  getRequiredOpeningPairs,
  getRequiredOpeningScore,
  okey101RuleEngine,
} from '../engine/okey101-rules.js';
import { executeClassicBotStep, findBestFinishMove } from '../ai/classic-bot.js';
import { executeBotStep101 } from '../ai/okey101-bot.js';
import { sound } from './sound.js';
import { loadSettings, saveSettings } from './storage.js';
import {
  clearAllBotBubbles,
  closeHelpModal,
  closeScoreModal,
  formatLiveScore,
  getDomRefs,
  openHelpModal,
  openScoreModal,
  showBotBubble,
  showToast,
} from './dom.js';
import {
  analyze101Rack,
  COLOR_LABELS_TR,
  createTileElement,
  patchRack,
} from './tile-view.js';
import { createTileAnimator } from './animator.js';
import { createFxCanvas } from './fx-canvas.js';
import { createDragDropController } from './drag-drop.js';

const BOT_TURN_START_MS = 420;
const BOT_STEP_DELAY_MS = 310;
const GOSTERGE_GRACE_MS = 2500;

const els = getDomRefs();
const animator = createTileAnimator(createTileElement);
const fxCanvas = createFxCanvas(els.fxCanvas);

const saved = loadSettings();

const uiState = {
  selectedMode: saved.mode,
  selectedVariant: saved.variant,
  selectedDiscardRule: saved.discardDrawRule,
  bus: null,
  unsubscribe: null,
  botTimer: null,
  botForceDeckDraw: false,
  selectedTileId: null,
  justDrawnTileId: null,
  justDiscardedSeat: null,
  justOpenedSetIds: new Set(),
  animTimer: null,
  modalTimer: null,
};

// --- Drag & Drop Controller ---
const dragDrop = createDragDropController({
  getState: () => uiState.bus?.getState() || null,
  onClickSound: (pitch) => sound.playTileClick(pitch),
  onSelectTile: (tileId) => {
    uiState.selectedTileId = uiState.selectedTileId === tileId ? null : tileId;
    render();
  },
  onFastDiscard: (tileId) => {
    if (!uiState.bus) return;
    uiState.selectedTileId = null;
    uiState.bus.discardTile(0, tileId);
  },
  onMoveTile: (fromSlot, toSlot) => uiState.bus?.moveRackTile(0, fromSlot, toSlot),
  onDiscardTile: (tileId) => uiState.bus?.discardTile(0, tileId),
  onMeldTile: (tileId, setId) => meldOrStealTile(tileId, setId),
  onClassicFinish: (tileId) => uiState.bus?.finishHand(0, tileId),
});

// --- Helpers ---
function syncSoundButtons() {
  const on = sound.enabled;
  els.btnMenuSound.textContent = on ? '🔊 Açık' : '🔇 Kapalı';
  els.btnMenuSound.classList.toggle('active', on);
  els.btnMenuSound.setAttribute('aria-pressed', String(on));
  els.btnGameSound.textContent = on ? '🔊' : '🔇';
}

function syncMenuSelections() {
  els.inputPlayerName.value = saved.playerName;
  els.selectRounds.value = String(saved.totalRounds);

  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === uiState.selectedMode);
  });
  document.querySelectorAll('[data-variant]').forEach((b) => {
    b.classList.toggle('active', b.dataset.variant === uiState.selectedVariant);
  });
  document.querySelectorAll('[data-discard-rule]').forEach((b) => {
    b.classList.toggle('active', b.dataset.discardRule === uiState.selectedDiscardRule);
  });

  const is101 = uiState.selectedMode === GAME_MODES.OKEY_101;
  els.row101Variant.classList.toggle('hidden', !is101);
  els.row101DiscardRule?.classList.toggle('hidden', !is101);
}

function clearTimers() {
  if (uiState.botTimer) {
    clearTimeout(uiState.botTimer);
    uiState.botTimer = null;
  }
  if (uiState.animTimer) {
    clearTimeout(uiState.animTimer);
    uiState.animTimer = null;
  }
  if (uiState.modalTimer) {
    clearTimeout(uiState.modalTimer);
    uiState.modalTimer = null;
  }
}

function clearTransientAnimations() {
  if (uiState.animTimer) {
    clearTimeout(uiState.animTimer);
    uiState.animTimer = null;
  }
  uiState.justDrawnTileId = null;
  uiState.justDiscardedSeat = null;
  uiState.justOpenedSetIds.clear();
}

function scheduleAnimationReset() {
  if (uiState.animTimer) clearTimeout(uiState.animTimer);
  uiState.animTimer = setTimeout(() => {
    uiState.justDrawnTileId = null;
    uiState.justDiscardedSeat = null;
    uiState.justOpenedSetIds.clear();
    uiState.animTimer = null;
  }, 360);
}

function seatElement(seat) {
  return seat === 0
    ? els.playerRack
    : document.querySelector(`.opponent[data-seat="${seat}"]`);
}

function sparkleElementCenter(el, color = '#f5c451') {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.width > 0 && r.height > 0) {
    fxCanvas.sparkleAt(r.left + r.width / 2, r.top + r.height / 2, color);
  }
}

// --- Menu & Modal Listeners ---
document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playButton();
    uiState.selectedMode = btn.dataset.mode;
    saveSettings({ mode: uiState.selectedMode });
    document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    const is101 = uiState.selectedMode === GAME_MODES.OKEY_101;
    els.row101Variant.classList.toggle('hidden', !is101);
    els.row101DiscardRule?.classList.toggle('hidden', !is101);
  });
});

document.querySelectorAll('[data-variant]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playButton();
    uiState.selectedVariant = btn.dataset.variant;
    saveSettings({ variant: uiState.selectedVariant });
    document.querySelectorAll('[data-variant]').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

document.querySelectorAll('[data-discard-rule]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.playButton();
    uiState.selectedDiscardRule = btn.dataset.discardRule;
    saveSettings({ discardDrawRule: uiState.selectedDiscardRule });
    document.querySelectorAll('[data-discard-rule]').forEach((b) => b.classList.toggle('active', b === btn));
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

els.btnHelp?.addEventListener('click', () => {
  sound.playButton();
  openHelpModal(els);
});

els.btnHelpClose?.addEventListener('click', () => {
  sound.playButton();
  closeHelpModal(els);
});

els.helpModal?.addEventListener('click', (e) => {
  if (e.target === els.helpModal) closeHelpModal(els);
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (els.helpModal && !els.helpModal.classList.contains('hidden')) {
    closeHelpModal(els);
  } else if (
    els.roundModal &&
    !els.roundModal.classList.contains('hidden') &&
    !els.btnModalClose.classList.contains('hidden')
  ) {
    closeScoreModal(els);
  }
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
  closeScoreModal(els);
  returnToMenu();
});

els.btnModalClose.addEventListener('click', () => {
  sound.playButton();
  closeScoreModal(els);
});

els.btnScores.addEventListener('click', () => {
  sound.playButton();
  if (!uiState.bus) return;
  openScoreModal(els, uiState.bus.getState(), true);
});

els.btnNextRound.addEventListener('click', () => {
  sound.playButton();
  closeScoreModal(els);
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.phase === TURN_PHASES.MATCH_OVER) {
    startNewMatch();
  } else {
    uiState.selectedTileId = null;
    uiState.botForceDeckDraw = false;
    fxCanvas.clear();
    uiState.bus.startRound();
  }
});

// --- Match Lifecycle ---
function startNewMatch() {
  clearTimers();
  clearAllBotBubbles();
  clearTransientAnimations();
  fxCanvas.clear();
  dragDrop.cleanup();

  if (uiState.unsubscribe) {
    uiState.unsubscribe();
    uiState.unsubscribe = null;
  }

  uiState.selectedTileId = null;
  uiState.botForceDeckDraw = false;

  const playerName = (els.inputPlayerName.value || '').trim().slice(0, 14) || 'Oyuncu';
  const totalRounds = Number(els.selectRounds.value) || 5;
  saveSettings({
    playerName,
    totalRounds,
    mode: uiState.selectedMode,
    variant: uiState.selectedVariant,
    discardDrawRule: uiState.selectedDiscardRule,
  });

  const bus = createGameBus({
    mode: uiState.selectedMode,
    variant: uiState.selectedVariant,
    discardDrawRule: uiState.selectedDiscardRule,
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
  closeScoreModal(els);
  closeHelpModal(els);

  bus.startRound({ starterIndex: 0 });
}

function returnToMenu() {
  clearTimers();
  clearAllBotBubbles();
  clearTransientAnimations();
  fxCanvas.clear();
  dragDrop.cleanup();

  if (uiState.unsubscribe) {
    uiState.unsubscribe();
    uiState.unsubscribe = null;
  }
  uiState.bus = null;
  uiState.selectedTileId = null;
  uiState.botForceDeckDraw = false;
  els.gameScreen.classList.remove('screen-active');
  els.mainMenu.classList.add('screen-active');
}

// --- GameBus Event Handling ---
function handleBusEvent(event) {
  if (event.type === 'actionError') {
    if (event.penalty > 0) {
      fxCanvas.penaltyFlash();
      render();
    }
    if (uiState.bus?.getState().currentTurn === 0) {
      sound.playPenalty();
      const suffix = event.penalty > 0 ? ` (+${event.penalty} ceza)` : '';
      showToast(els, `${event.error || 'Geçersiz hamle.'}${suffix}`);
    }
    return;
  }

  if (event.type !== 'stateChange') return;

  const state = event.state;
  const actionType = event.action?.type;
  const actorIdx = event.action?.playerIndex;
  const isBot = typeof actorIdx === 'number' && actorIdx >= 1 && actorIdx <= 3;
  let customBotDelay = null;

  if (actionType === 'startRound') {
    dragDrop.cleanup();
    clearAllBotBubbles();
    clearTransientAnimations();
    uiState.selectedTileId = null;
    uiState.botForceDeckDraw = false;

    if (
      state.mode === GAME_MODES.CLASSIC &&
      state.currentTurn !== 0 &&
      !state.gostergeClaimed &&
      findGostergeInHand(state.players[0].rack, state.indicator)
    ) {
      customBotDelay = GOSTERGE_GRACE_MS;
      showToast(els, '✨ Gösterge elinizde! Süre dolmadan basabilirsiniz.', GOSTERGE_GRACE_MS);
    }
  } else if (actionType === 'drawFromDeck' || actionType === 'drawFromDiscard') {
    sound.playTileDraw();
    if (actorIdx === 0 && event.result?.tile) {
      uiState.justDrawnTileId = event.result.tile.id;
      scheduleAnimationReset();
    }
    if (isBot) {
      showBotBubble(actorIdx, actionType === 'drawFromDiscard' ? 'Yandan aldı' : 'Desteden çekti');
    }
    const prevSeat = (actorIdx + 3) % 4;
    animator.fly({
      fromEl: actionType === 'drawFromDeck' ? els.btnDrawDeck : document.getElementById(`discard-seat-${prevSeat}`),
      toEl: seatElement(actorIdx),
      tile: event.result?.tile,
      okeySpec: state.okeySpec,
      faceDownBack: actionType === 'drawFromDeck' && actorIdx !== 0,
      durationMs: 220,
    });
  } else if (actionType === 'undoDiscardDraw') {
    sound.playTileClick(0.88);
    uiState.selectedTileId = null;
    const prevSeat = (actorIdx + 3) % 4;
    animator.fly({
      fromEl: seatElement(actorIdx),
      toEl: document.getElementById(`discard-seat-${prevSeat}`),
      tile: event.result?.tile,
      okeySpec: state.okeySpec,
      durationMs: 210,
    });
    if (actorIdx === 0) {
      showToast(els, '↩ Yandan alınan taş geri bırakıldı. Desteden çekebilirsiniz.');
    } else if (isBot) {
      showBotBubble(actorIdx, 'Geri bıraktı');
    }
  } else if (actionType === 'discardTile') {
    sound.playTileDiscard();
    uiState.selectedTileId = null;
    if (typeof actorIdx === 'number') {
      uiState.justDiscardedSeat = actorIdx;
      scheduleAnimationReset();
      animator.fly({
        fromEl: seatElement(actorIdx),
        toEl: document.getElementById(`discard-seat-${actorIdx}`),
        tile: event.result?.tile,
        okeySpec: state.okeySpec,
        durationMs: 210,
      });
    }
    if (event.result?.penalty > 0) {
      sound.playPenalty();
      fxCanvas.penaltyFlash();
      if (actorIdx === 0) {
        const msg =
          event.result.penaltyReason === 'okey_discard'
            ? '⚠️ Okey attınız! +101 ceza puanı yazıldı.'
            : '⚠️ İşler taş attınız! +101 ceza puanı yazıldı.';
        showToast(els, msg, 3400);
      } else {
        const botName = state.players?.[actorIdx]?.name || 'Bot';
        if (isBot) showBotBubble(actorIdx, `+${event.result.penalty} Ceza!`);
        showToast(els, `${botName} +${event.result.penalty} ceza puanı aldı!`, 3000);
      }
    }
  } else if (actionType === 'openSets') {
    sound.playOpenSet();
    uiState.selectedTileId = null;
    if (Array.isArray(event.result?.addedTableSets)) {
      for (const s of event.result.addedTableSets) {
        uiState.justOpenedSetIds.add(s.id);
      }
      scheduleAnimationReset();
    }
    if (isBot) {
      const msg =
        event.action?.openType === 'pairs'
          ? 'Çift açtı!'
          : `${event.result?.openScore || ''} p açtı`.trim();
      showBotBubble(actorIdx, msg);
    }
  } else if (actionType === 'meldTile' || actionType === 'stealOkey') {
    sound.playMeld();
    uiState.selectedTileId = null;
    if (actionType === 'stealOkey') {
      sparkleElementCenter(els.meldsArea, '#f5c451');
      if (actorIdx === 0) {
        showToast(els, '✨ Yerdeki Okey taşını çaldınız!');
      }
    }
    if (isBot) {
      showBotBubble(actorIdx, actionType === 'stealOkey' ? 'Okey çaldı!' : 'Taş işledi');
    }
  } else if (actionType === 'claimGosterge') {
    sound.playGosterge();
    sparkleElementCenter(els.indicatorPile, '#f5c451');
    if (actorIdx === 0) {
      showToast(els, '✨ Gösterge gösterildi! Rakiplerden 1 puan düşüldü.');
    } else if (isBot) {
      const botName = state.players?.[actorIdx]?.name || 'Bot';
      showBotBubble(actorIdx, 'Gösterge! -1');
      showToast(els, `✨ ${botName} gösterge gösterdi (-1 p)!`);
    }
  } else if (actionType === 'finishHand') {
    uiState.selectedTileId = null;
    if (isBot) showBotBubble(actorIdx, 'Bitti!');
  }

  render();

  const roundEnded =
    state.phase === TURN_PHASES.ROUND_OVER || state.phase === TURN_PHASES.MATCH_OVER;
  const isRackOnly =
    actionType === 'moveRackTile' ||
    actionType === 'sortRackRuns' ||
    actionType === 'sortRackPairs';
  if (roundEnded && actionType !== 'startRound') {
    dragDrop.cleanup();
    if (uiState.botTimer) {
      clearTimeout(uiState.botTimer);
      uiState.botTimer = null;
    }
    if (state.winnerIndex !== null && state.winnerIndex !== undefined) {
      sound.playWin();
      if (state.winnerIndex === 0) {
        fxCanvas.celebrateWin();
      }
    }
    if (uiState.modalTimer) clearTimeout(uiState.modalTimer);
    uiState.modalTimer = setTimeout(() => {
      if (uiState.bus) openScoreModal(els, uiState.bus.getState(), false);
    }, 380);
  } else if (!roundEnded && !isRackOnly) {
    scheduleBotIfNeeded(customBotDelay);
  }
}

// --- Paced Step-by-Step Bot Runner ---
function scheduleBotIfNeeded(overrideDelayMs = null) {
  if (uiState.botTimer) {
    clearTimeout(uiState.botTimer);
    uiState.botTimer = null;
  }
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (
    (state.phase === TURN_PHASES.DRAW || state.phase === TURN_PHASES.PLAY) &&
    state.currentTurn !== 0
  ) {
    const botIndex = state.currentTurn;
    const delay =
      overrideDelayMs !== null
        ? overrideDelayMs
        : state.phase === TURN_PHASES.DRAW
          ? BOT_TURN_START_MS
          : BOT_STEP_DELAY_MS;

    uiState.botTimer = setTimeout(() => {
      uiState.botTimer = null;
      if (!uiState.bus) return;
      const current = uiState.bus.getState();
      if (
        current.currentTurn !== botIndex ||
        current.phase === TURN_PHASES.ROUND_OVER ||
        current.phase === TURN_PHASES.MATCH_OVER
      ) {
        return;
      }

      if (current.mode === GAME_MODES.CLASSIC) {
        executeClassicBotStep(uiState.bus, botIndex);
      } else {
        const stepRes = executeBotStep101(uiState.bus, botIndex, {
          forceDeckDraw: uiState.botForceDeckDraw,
        });
        if (stepRes.undidDiscard) {
          uiState.botForceDeckDraw = true;
        } else if (
          stepRes.actionTaken === 'drawFromDeck' ||
          stepRes.actionTaken === 'drawFromDiscard' ||
          stepRes.done
        ) {
          uiState.botForceDeckDraw = false;
        }
      }
    }, delay);
  }
}

// --- Human Player Actions ---
els.btnDrawDeck.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.DRAW) {
    showToast(els, 'Şu an yerden taş çekemezsiniz.');
    return;
  }
  uiState.bus.drawFromDeck(0);
});

document.getElementById('discard-seat-3').addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.DRAW) return;
  uiState.bus.drawFromDiscard(0);
});

document.getElementById('discard-seat-0').addEventListener('click', discardSelectedTile);
els.btnDiscardSelected.addEventListener('click', discardSelectedTile);

function discardSelectedTile() {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast(els, 'Taş atmak için sıranızın gelmesini bekleyin.');
    return;
  }
  if (!uiState.selectedTileId) {
    showToast(els, 'Atmak için ıstakadan 1 taş seçin (veya taşa çift dokunun).');
    return;
  }
  uiState.bus.discardTile(0, uiState.selectedTileId);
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

els.btnClaimGosterge.addEventListener('click', () => {
  uiState.bus?.claimGosterge(0);
});

els.btnUndoDiscard?.addEventListener('click', () => {
  uiState.bus?.undoDiscardDraw(0);
});

els.btnOpen101.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast(els, 'Sıranızda ve taş çektikten sonra el açabilirsiniz.');
    return;
  }
  const p0 = state.players[0];
  if (p0.hasOpened && p0.openedType === 'pairs') {
    showToast(els, 'Çift açtığınız için seri/per açamazsınız.');
    return;
  }
  const analysis = analyze101Rack(p0.rack, state.okeySpec);
  if (analysis.validSets.length === 0) {
    showToast(els, 'Istakada boşluklarla ayrılmış geçerli (3+ taş) per bulunamadı.');
    return;
  }
  if (!p0.hasOpened) {
    const required = getRequiredOpeningScore(state);
    if (analysis.setSum < required) {
      showToast(els, `El açmak için en az ${required} puan gerekli (Geçerli perler: ${analysis.setSum} p).`);
      return;
    }
  }
  const totalTiles = getRackTiles(p0.rack).length;
  const usedTiles = analysis.validSets.reduce((sum, s) => sum + s.tiles.length, 0);
  if (totalTiles - usedTiles < 1) {
    showToast(els, 'Elde hiç taş kalmıyor; elden bitmek için Bitir butonunu kullanın.');
    return;
  }
  uiState.bus.openSets(0, analysis.validSets, 'sets');
});

els.btnOpenPairs101.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast(els, 'Sıranızda ve taş çektikten sonra çift açabilirsiniz.');
    return;
  }
  const p0 = state.players[0];
  if (p0.hasOpened && p0.openedType === 'sets') {
    showToast(els, 'Seri açtığınız için çift açamazsınız.');
    return;
  }
  const analysis = analyze101Rack(p0.rack, state.okeySpec);
  const reqPairs = p0.hasOpened ? 1 : getRequiredOpeningPairs(state);
  if (analysis.validPairs.length < reqPairs) {
    showToast(
      els,
      `Çift açmak için en az ${reqPairs} geçerli çift dizin (Mevcut: ${analysis.validPairs.length}).`
    );
    return;
  }
  uiState.bus.openSets(0, analysis.validPairs, 'pairs');
});

els.btnFinishHand.addEventListener('click', () => {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast(els, 'Bitirmek için sıranızın gelmesini bekleyin.');
    return;
  }

  const p0 = state.players[0];
  const tiles = getRackTiles(p0.rack);

  if (state.mode === GAME_MODES.CLASSIC) {
    if (uiState.selectedTileId) {
      uiState.bus.finishHand(0, uiState.selectedTileId);
      return;
    }
    const best = findBestFinishMove(tiles, state.okeySpec);
    if (best) {
      uiState.bus.finishHand(0, best.discardTile.id, best.sets);
      return;
    }
    showToast(els, 'Bitirmek için atacağınız taşı seçin veya elinizi tamamlayın.');
    return;
  }

  // 101 Okey Finish (Normal 1-tile, Final 2-tile pair, Elden 11-pair, or Elden sets)
  const analysis = analyze101Rack(p0.rack, state.okeySpec);
  if (p0.hasOpened) {
    if (tiles.length === 1) {
      uiState.bus.finishHand(0, tiles[0].id);
      return;
    }
    if (p0.openedType === 'pairs' && tiles.length === 2 && analysis.validPairs.length === 1) {
      uiState.bus.openSets(0, analysis.validPairs, 'pairs');
      return;
    }
    showToast(els, 'Bitirmek için tüm taşlarınızı işleyip son 1 taş (çiftte son 1 çift) bırakın.');
    return;
  }

  const reqPairs = getRequiredOpeningPairs(state);
  if (analysis.validPairs.length >= reqPairs && analysis.validPairs.length * 2 === tiles.length) {
    uiState.bus.finishHand(0, null, analysis.validPairs);
    return;
  }

  if (analysis.validSets.length > 0) {
    const usedIds = new Set(analysis.validSets.flatMap((s) => s.tiles.map((t) => t.id)));
    const leftovers = tiles.filter((t) => !usedIds.has(t.id));
    if (leftovers.length === 1) {
      uiState.bus.finishHand(0, leftovers[0].id, analysis.validSets);
      return;
    }
  }

  showToast(els, 'Elden bitmek için tüm perleri dizip 1 atılacak taş bırakın veya önce elinizi açın.');
});

function meldOrStealTile(tileId, setId) {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  const setObj = state.tableSets.find((s) => s.id === setId);
  if (!setObj) return;

  const p0 = state.players[0];
  const tile = getRackTiles(p0.rack).find((t) => t.id === tileId);
  if (tile && p0.hasOpened && p0.openedType !== 'pairs' && canStealOkeyFromSet(tile, setObj, state.okeySpec).ok) {
    uiState.bus.stealOkey(0, setObj.id, tileId);
    return;
  }
  uiState.bus.meldTile(0, tileId, setObj.id, 'auto');
}

function handleMeldGroupClick(setObj) {
  if (!uiState.bus) return;
  const state = uiState.bus.getState();
  if (state.currentTurn !== 0 || state.phase !== TURN_PHASES.PLAY) {
    showToast(els, 'Sıranızda ve taş çektikten sonra taş işleyebilirsiniz.');
    return;
  }
  if (!uiState.selectedTileId) {
    showToast(els, 'İşlemek için ıstakadan 1 taş seçin veya taşı doğrudan pere sürükleyin.');
    return;
  }
  meldOrStealTile(uiState.selectedTileId, setObj.id);
}

// --- Render ---
function render() {
  if (!uiState.bus) return;

  const state = uiState.bus.getState();
  const is101 = state.mode === GAME_MODES.OKEY_101;
  const myTurn = state.currentTurn === 0;
  const p0 = state.players[0];
  const p0Tiles = getRackTiles(p0.rack);

  // Clear stale selection if selected tile left the rack
  if (uiState.selectedTileId && !p0Tiles.some((t) => t.id === uiState.selectedTileId)) {
    uiState.selectedTileId = null;
  }

  // HUD
  els.hudModeBadge.textContent = is101
    ? `101 Okey (${state.variant === OKEY101_VARIANTS.FOLDING ? 'Katlamalı' : 'Düz'})`
    : 'Klasik Okey';
  els.hudRoundBadge.textContent = `El ${state.round} / ${state.totalRounds}`;
  els.hudThresholdBadge.classList.toggle('hidden', !is101);
  if (is101) {
    const reqScore = getRequiredOpeningScore(state);
    const reqPairs = getRequiredOpeningPairs(state);
    els.hudThresholdBadge.textContent =
      reqPairs > 5 ? `Baraj: ${reqScore} • ${reqPairs} Çift` : `Baraj: ${reqScore}`;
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
    els.indicatorSlot.appendChild(
      createTileElement(state.indicator, state.okeySpec, { mini: true, forceFaceUp: true })
    );
  }
  if (state.okeySpec) {
    els.okeyHint.textContent = `Okey: ${COLOR_LABELS_TR[state.okeySpec.color]} ${state.okeySpec.number}`;
  }

  // Opponents & Discards
  for (let seat = 1; seat <= 3; seat++) {
    const p = state.players[seat];
    document.querySelector(`.opponent[data-seat="${seat}"]`)?.classList.toggle('active-turn', state.currentTurn === seat);
    document.getElementById(`opp-name-${seat}`).textContent = p.name;
    document.getElementById(`opp-score-${seat}`).textContent = formatLiveScore(p, state);
    document.getElementById(`opp-tiles-${seat}`).textContent = `${getRackTiles(p.rack).length} taş`;
    document.getElementById(`opp-open-${seat}`).classList.toggle('hidden', !(is101 && p.hasOpened));

    const discardEl = document.getElementById(`discard-seat-${seat}`);
    discardEl.innerHTML = '';
    if (p.discards.length > 0) {
      const topTile = p.discards[p.discards.length - 1];
      const discardTileEl = createTileElement(topTile, state.okeySpec, { mini: true });
      if (uiState.justDiscardedSeat === seat) {
        discardTileEl.classList.add('tile-just-discarded');
      }
      discardEl.appendChild(discardTileEl);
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
  const p0DiscardEl = document.getElementById('discard-seat-0');
  p0DiscardEl.innerHTML = '';
  if (p0.discards.length > 0) {
    const p0DiscardTileEl = createTileElement(p0.discards[p0.discards.length - 1], state.okeySpec, { mini: true });
    if (uiState.justDiscardedSeat === 0) {
      p0DiscardTileEl.classList.add('tile-just-discarded');
    }
    p0DiscardEl.appendChild(p0DiscardTileEl);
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
      if (uiState.justOpenedSetIds.has(setObj.id)) {
        groupEl.classList.add('meld-just-opened');
      }
      groupEl.dataset.setId = setObj.id;
      groupEl.title = 'Taş işlemek veya Okey çalmak için taşı sürükleyin ya da seçip dokunun';
      for (const t of setObj.tiles) {
        groupEl.appendChild(createTileElement(t, state.okeySpec, { mini: true }));
      }
      groupEl.addEventListener('click', () => handleMeldGroupClick(setObj));
      els.meldsList.appendChild(groupEl);
    }
  }

  // Player Status & Action Buttons
  els.playerNameLabel.textContent = p0.name;
  els.playerScoreLabel.textContent = formatLiveScore(p0, state);

  const canClaimGosterge =
    !is101 &&
    !state.gostergeClaimed &&
    (state.phase === TURN_PHASES.DRAW || state.phase === TURN_PHASES.PLAY) &&
    state.players.every((p) => p.discards.length === 0) &&
    Boolean(findGostergeInHand(p0.rack, state.indicator));
  els.btnClaimGosterge.classList.toggle('hidden', !canClaimGosterge);

  const canUndoDiscard =
    is101 &&
    myTurn &&
    state.phase === TURN_PHASES.PLAY &&
    Boolean(state.turnSnapshotBeforeDiscardDraw) &&
    !state.usedDiscardTileThisTurn;
  els.btnUndoDiscard?.classList.toggle('hidden', !canUndoDiscard);

  els.btnOpen101.classList.toggle('hidden', !is101);
  els.btnOpenPairs101.classList.toggle('hidden', !is101);
  els.btnDiscardSelected.disabled = !(
    myTurn &&
    state.phase === TURN_PHASES.PLAY &&
    Boolean(uiState.selectedTileId)
  );
  els.btnFinishHand.disabled = !(myTurn && state.phase === TURN_PHASES.PLAY);

  // 101 Live Rack Analysis & Classic Finish Readiness
  const analysis = is101 ? analyze101Rack(p0.rack, state.okeySpec) : null;
  if (is101 && analysis) {
    els.playerSelectedSum.textContent =
      analysis.pairCount > 0 && analysis.setSum === 0
        ? `Geçerli Çift: ${analysis.pairCount}`
        : analysis.pairCount > 0
          ? `Per Toplamı: ${analysis.setSum} p • ${analysis.pairCount} Çift`
          : `Per Toplamı: ${analysis.setSum} p`;
    els.playerSelectedSum.classList.remove('hidden');
  } else {
    els.playerSelectedSum.classList.add('hidden');
  }

  let finishReady = false;
  if (myTurn && state.phase === TURN_PHASES.PLAY) {
    if (!is101) {
      finishReady = Boolean(findBestFinishMove(p0Tiles, state.okeySpec));
    } else if (p0.hasOpened) {
      finishReady =
        p0Tiles.length === 1 ||
        (p0.openedType === 'pairs' && p0Tiles.length === 2 && analysis?.validPairs.length === 1);
    }
  }
  els.btnFinishHand.classList.toggle('btn-finish-ready', finishReady);

  // 60 FPS Diff-Rendered Wooden Rack
  patchRack({
    rackEl: els.playerRack,
    rack: p0.rack,
    okeySpec: state.okeySpec,
    is101,
    selectedTileId: uiState.selectedTileId,
    justDrawnTileId: uiState.justDrawnTileId,
    analysis,
    attachTileHandlers: (tileEl, tile) => dragDrop.attachTile(tileEl, tile),
  });
  dragDrop.cleanupIfDetached();
}

// --- Service Worker Registration (PWA) ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

syncMenuSelections();
syncSoundButtons();
