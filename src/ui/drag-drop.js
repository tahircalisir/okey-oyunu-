/**
 * Unified Pointer Events touch/mouse drag-drop + single-tap select + double-tap fast discard controller.
 */

import { GAME_MODES, TURN_PHASES } from '../engine/types.js';

const DOUBLE_TAP_WINDOW_MS = 320;
const DRAG_THRESHOLD_PX = 6;

export function createDragDropController({
  getState,
  onSelectTile,
  onFastDiscard,
  onMoveTile,
  onDiscardTile,
  onMeldTile,
  onClassicFinish,
  onClickSound,
}) {
  let activeDrag = null;
  let lastTap = { tileId: null, time: 0 };

  function clearDragHighlights(drag) {
    if (!drag) return;
    if (drag.hoveredSlot) {
      drag.hoveredSlot.classList.remove('drag-over');
      drag.hoveredSlot = null;
    }
    if (drag.hoveredMeld) {
      drag.hoveredMeld.classList.remove('meld-drop-over');
      drag.hoveredMeld = null;
    }
    if (drag.hoveredDiscard) {
      drag.hoveredDiscard.classList.remove('discard-drop-over');
      drag.hoveredDiscard = null;
    }
    if (drag.hoveredIndicator) {
      drag.hoveredIndicator.classList.remove('finish-drop-over');
      drag.hoveredIndicator = null;
    }
  }

  function cleanup() {
    const drag = activeDrag;
    activeDrag = null;

    if (drag) {
      clearDragHighlights(drag);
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
          // Pointer capture may already be released
        }
      }
    }

    document.querySelectorAll('.tile-drag-ghost').forEach((el) => el.remove());
    document.querySelectorAll('.rack-slot.drag-over').forEach((el) => el.classList.remove('drag-over'));
    document.querySelectorAll('.meld-group.meld-drop-over').forEach((el) => el.classList.remove('meld-drop-over'));
    document.querySelectorAll('.discard-player.discard-drop-over').forEach((el) => el.classList.remove('discard-drop-over'));
    document.querySelectorAll('.indicator-pile.finish-drop-over').forEach((el) => el.classList.remove('finish-drop-over'));
  }

  window.addEventListener('blur', cleanup);
  window.addEventListener('pointercancel', cleanup);

  function attachTile(tileEl, tile) {
    tileEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();

      cleanup();

      const slotParent = tileEl.closest('.rack-slot');
      const fromSlot = slotParent ? Number(slotParent.dataset.slotIndex) : -1;
      const rect = tileEl.getBoundingClientRect();
      const liveTile = tileEl._tileRef || tile;

      activeDrag = {
        pointerId: e.pointerId,
        tile: liveTile,
        fromSlot,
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
        hoveredMeld: null,
        hoveredDiscard: null,
        hoveredIndicator: null,
      };

      try {
        tileEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
    });

    tileEl.addEventListener('pointermove', (e) => {
      const drag = activeDrag;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.active && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        drag.active = true;
        lastTap = { tileId: null, time: 0 };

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

        clearDragHighlights(drag);

        const state = getState?.();
        const canPlay = state && state.currentTurn === 0 && state.phase === TURN_PHASES.PLAY;
        const is101 = state?.mode === GAME_MODES.OKEY_101;

        const slotEl = target?.closest?.('.rack-slot');
        if (slotEl) {
          slotEl.classList.add('drag-over');
          drag.hoveredSlot = slotEl;
          return;
        }

        if (canPlay) {
          const discardEl = target?.closest?.('#discard-seat-0');
          if (discardEl) {
            discardEl.classList.add('discard-drop-over');
            drag.hoveredDiscard = discardEl;
            return;
          }

          if (is101) {
            const meldEl = target?.closest?.('.meld-group');
            if (meldEl) {
              meldEl.classList.add('meld-drop-over');
              drag.hoveredMeld = meldEl;
              return;
            }
          } else {
            const indEl = target?.closest?.('#indicator-pile');
            if (indEl) {
              indEl.classList.add('finish-drop-over');
              drag.hoveredIndicator = indEl;
              return;
            }
          }
        }
      }
    });

    tileEl.addEventListener('pointerup', (e) => {
      const drag = activeDrag;
      if (!drag || drag.pointerId !== e.pointerId) return;

      const wasActive = drag.active;
      const draggedTile = drag.tile;
      const fromSlot = drag.fromSlot;
      cleanup();

      const state = getState?.();
      const canPlay = state && state.currentTurn === 0 && state.phase === TURN_PHASES.PLAY;

      if (!wasActive) {
        const now = performance.now();
        if (canPlay && lastTap.tileId === draggedTile.id && now - lastTap.time <= DOUBLE_TAP_WINDOW_MS) {
          lastTap = { tileId: null, time: 0 };
          onFastDiscard?.(draggedTile.id);
          return;
        }
        lastTap = { tileId: draggedTile.id, time: now };
        onClickSound?.(1.1);
        onSelectTile?.(draggedTile.id);
        return;
      }

      const dropTarget = document.elementFromPoint(e.clientX, e.clientY);
      if (!state) return;

      const discardEl = dropTarget?.closest?.('#discard-seat-0');
      if (discardEl && canPlay) {
        onDiscardTile?.(draggedTile.id);
        return;
      }

      if (canPlay && state.mode === GAME_MODES.OKEY_101) {
        const meldEl = dropTarget?.closest?.('.meld-group');
        if (meldEl?.dataset?.setId) {
          onMeldTile?.(draggedTile.id, meldEl.dataset.setId);
          return;
        }
      }

      if (canPlay && state.mode === GAME_MODES.CLASSIC) {
        const indEl = dropTarget?.closest?.('#indicator-pile');
        if (indEl) {
          onClassicFinish?.(draggedTile.id);
          return;
        }
      }

      const slotEl = dropTarget?.closest?.('.rack-slot');
      if (slotEl) {
        const toSlot = Number(slotEl.dataset.slotIndex);
        if (!Number.isNaN(toSlot) && fromSlot >= 0 && toSlot !== fromSlot) {
          onClickSound?.(0.98);
          onMoveTile?.(fromSlot, toSlot);
        }
      }
    });

    tileEl.addEventListener('pointercancel', (e) => {
      if (activeDrag?.pointerId === e.pointerId) {
        cleanup();
      }
    });

    tileEl.addEventListener('lostpointercapture', (e) => {
      if (activeDrag?.pointerId === e.pointerId) {
        cleanup();
      }
    });
  }

  function cleanupIfDetached() {
    if (activeDrag && (!activeDrag.tileEl || !activeDrag.tileEl.isConnected)) {
      cleanup();
    }
  }

  function destroy() {
    cleanup();
    window.removeEventListener('blur', cleanup);
    window.removeEventListener('pointercancel', cleanup);
  }

  return { attachTile, cleanup, cleanupIfDetached, destroy };
}
