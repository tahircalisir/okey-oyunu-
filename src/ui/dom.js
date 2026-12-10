/**
 * DOM references, toast notifications, bot speech bubbles, and modals.
 */

import { GAME_MODES, TURN_PHASES } from '../engine/types.js';

const FINISH_LABELS_TR = {
  normal: 'Normal Bitiş',
  pairs: 'Çifte Bitiş (2×)',
  okey: 'Okey Atarak Bitiş (2×)',
  elden: 'Elden Bitme (2×)',
};

const bubbleTimers = {};

/**
 * Collects all main UI element references once at startup.
 */
export function getDomRefs() {
  return {
    portraitWarning: document.getElementById('portrait-warning'),
    btnDismissPortrait: document.getElementById('btn-dismiss-portrait'),
    mainMenu: document.getElementById('main-menu'),
    gameScreen: document.getElementById('game-screen'),
    menuForm: document.getElementById('menu-form'),
    row101Variant: document.getElementById('row-101-variant'),
    row101DiscardRule: document.getElementById('row-101-discard-rule'),
    inputPlayerName: document.getElementById('input-player-name'),
    selectRounds: document.getElementById('select-rounds'),
    btnMenuSound: document.getElementById('btn-menu-sound'),
    btnBackMenu: document.getElementById('btn-back-menu'),
    btnHelp: document.getElementById('btn-help'),
    btnGameSound: document.getElementById('btn-game-sound'),
    btnScores: document.getElementById('btn-scores'),
    hudModeBadge: document.getElementById('hud-mode-badge'),
    hudRoundBadge: document.getElementById('hud-round-badge'),
    hudThresholdBadge: document.getElementById('hud-threshold-badge'),
    turnBanner: document.getElementById('turn-banner'),
    btnDrawDeck: document.getElementById('btn-draw-deck'),
    deckCount: document.getElementById('deck-count'),
    indicatorPile: document.getElementById('indicator-pile'),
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
    btnClaimGosterge: document.getElementById('btn-claim-gosterge'),
    btnUndoDiscard: document.getElementById('btn-undo-discard'),
    btnOpen101: document.getElementById('btn-open-101'),
    btnOpenPairs101: document.getElementById('btn-open-pairs-101'),
    btnDiscardSelected: document.getElementById('btn-discard-selected'),
    btnFinishHand: document.getElementById('btn-finish-hand'),
    toastContainer: document.getElementById('toast-container'),
    fxCanvas: document.getElementById('fx-canvas'),
    roundModal: document.getElementById('round-modal'),
    modalTitle: document.getElementById('modal-title'),
    modalSubtitle: document.getElementById('modal-subtitle'),
    modalScoreBody: document.getElementById('modal-score-body'),
    btnModalClose: document.getElementById('btn-modal-close'),
    btnNextRound: document.getElementById('btn-next-round'),
    btnModalMenu: document.getElementById('btn-modal-menu'),
    helpModal: document.getElementById('help-modal'),
    btnHelpClose: document.getElementById('btn-help-close'),
  };
}

/**
 * Displays a transient toast notification.
 */
export function showToast(els, message, durationMs = 2600) {
  if (!els.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, durationMs);
}

/**
 * Shows a brief action bubble next to an opponent bot seat (1..3).
 */
export function showBotBubble(seat, text) {
  if (seat < 1 || seat > 3) return;
  const el = document.getElementById(`opp-bubble-${seat}`);
  if (!el) return;

  if (bubbleTimers[seat]) {
    clearTimeout(bubbleTimers[seat]);
  }
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';

  bubbleTimers[seat] = setTimeout(() => {
    el.classList.add('hidden');
    delete bubbleTimers[seat];
  }, 1900);
}

/**
 * Hides and clears all active bot speech bubbles.
 */
export function clearAllBotBubbles() {
  for (let seat = 1; seat <= 3; seat++) {
    if (bubbleTimers[seat]) {
      clearTimeout(bubbleTimers[seat]);
      delete bubbleTimers[seat];
    }
    const el = document.getElementById(`opp-bubble-${seat}`);
    if (el) el.classList.add('hidden');
  }
}

/**
 * Computes a player's live score including active in-round penalties.
 */
export function getLiveScore(player, state) {
  if (
    state.phase !== TURN_PHASES.ROUND_OVER &&
    state.phase !== TURN_PHASES.MATCH_OVER
  ) {
    return player.score + (player.penaltyPoints || 0);
  }
  return player.score;
}

/**
 * Formats a player's live score label.
 */
export function formatLiveScore(player, state) {
  const liveScore = getLiveScore(player, state);
  const inRound =
    state.phase !== TURN_PHASES.ROUND_OVER &&
    state.phase !== TURN_PHASES.MATCH_OVER;
  if (inRound && player.penaltyPoints > 0) {
    return `${liveScore} p (+${player.penaltyPoints} ceza)`;
  }
  return `${liveScore} p`;
}

/**
 * Opens the detailed round result or live scoreboard modal.
 */
export function openScoreModal(els, state, viewOnly) {
  if (!els.roundModal || !state) return;
  const isMatchOver = state.phase === TURN_PHASES.MATCH_OVER;
  const is101 = state.mode === GAME_MODES.OKEY_101;
  const summary = state.roundSummary || {};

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

    els.modalSubtitle.innerHTML = '';
    if (state.winnerIndex !== null && state.winnerIndex !== undefined) {
      const winner = state.players[state.winnerIndex];
      const textNode = document.createTextNode(`${winner.name} eli kazandı!`);
      els.modalSubtitle.appendChild(textNode);

      const finishKey =
        summary.discardedOkey && summary.finishType === 'pairs'
          ? 'Çifte + Okey (4×)'
          : summary.discardedOkey
            ? FINISH_LABELS_TR.okey
            : FINISH_LABELS_TR[summary.finishType] || FINISH_LABELS_TR.normal;

      const badge = document.createElement('span');
      badge.className = 'round-finish-badge';
      badge.textContent = finishKey;
      els.modalSubtitle.appendChild(badge);
    } else {
      els.modalSubtitle.textContent = 'Deste bitti, el berabere tamamlandı.';
    }
  }

  els.modalScoreBody.innerHTML = '';
  const deltas = summary.deltas || [0, 0, 0, 0];
  const inActiveRound =
    viewOnly &&
    state.phase !== TURN_PHASES.ROUND_OVER &&
    state.phase !== TURN_PHASES.MATCH_OVER;

  state.players.forEach((p, idx) => {
    const tr = document.createElement('tr');

    const tdName = document.createElement('td');
    tdName.textContent = p.name;
    if (!viewOnly && is101 && state.winnerIndex !== null && state.winnerIndex !== idx) {
      const note = document.createElement('span');
      note.className = 'score-note';
      note.textContent = !p.hasOpened
        ? 'Açmamış (202)'
        : p.penaltyPoints > 0
          ? `El içi ceza: +${p.penaltyPoints}`
          : 'Açtı';
      tdName.appendChild(note);
    }

    const tdDelta = document.createElement('td');
    const d = inActiveRound ? (p.penaltyPoints || 0) : (deltas[idx] || 0);
    tdDelta.textContent = d > 0 ? `+${d}` : String(d);

    const tdTotal = document.createElement('td');
    tdTotal.textContent = String(getLiveScore(p, state));

    tr.append(tdName, tdDelta, tdTotal);
    els.modalScoreBody.appendChild(tr);
  });

  els.roundModal.classList.remove('hidden');
}

export function closeScoreModal(els) {
  els.roundModal?.classList.add('hidden');
}

export function openHelpModal(els) {
  els.helpModal?.classList.remove('hidden');
}

export function closeHelpModal(els) {
  els.helpModal?.classList.add('hidden');
}
