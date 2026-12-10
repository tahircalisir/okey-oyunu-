/**
 * GPU-composited flying tile animator (Web Animations API with reduced-motion fallback).
 */

function prefersReducedMotion() {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

export function createTileAnimator(createTileElement) {
  /**
   * Flies a visual tile clone along a slight arc from `fromEl` to `toEl`.
   * Resolves immediately if elements are offscreen or reduced motion is requested.
   */
  function fly({
    fromEl,
    toEl,
    tile,
    okeySpec,
    forceFaceUp = false,
    faceDownBack = false,
    durationMs = 240,
  }) {
    if (!fromEl || !toEl || prefersReducedMotion()) {
      return Promise.resolve();
    }

    const fromRect = fromEl.getBoundingClientRect();
    const toRect = toEl.getBoundingClientRect();
    if (!fromRect.width || !toRect.width) {
      return Promise.resolve();
    }

    let ghost;
    if (faceDownBack) {
      ghost = document.createElement('div');
      ghost.className = 'tile tile-back';
    } else if (tile && createTileElement) {
      ghost = createTileElement(tile, okeySpec, { mini: true, forceFaceUp });
    } else {
      return Promise.resolve();
    }

    ghost.classList.add('tile-flight-ghost');
    ghost.style.left = `${fromRect.left}px`;
    ghost.style.top = `${fromRect.top}px`;
    ghost.style.width = `${Math.max(24, Math.min(44, toRect.width))}px`;
    ghost.style.height = `${Math.max(32, Math.min(62, toRect.height))}px`;
    document.body.appendChild(ghost);

    const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
    const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
    const arcY = Math.min(0, dy * 0.5) - 24;

    if (typeof ghost.animate !== 'function') {
      ghost.remove();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;
      const anim = ghost.animate(
        [
          { transform: 'translate3d(0px, 0px, 0) scale(0.92)', opacity: 0.92 },
          { transform: `translate3d(${dx * 0.5}px, ${arcY}px, 0) scale(1.08)`, opacity: 1, offset: 0.52 },
          { transform: `translate3d(${dx}px, ${dy}px, 0) scale(1)`, opacity: 0.95 },
        ],
        {
          duration: durationMs,
          easing: 'cubic-bezier(0.22, 0.85, 0.32, 1)',
          fill: 'forwards',
        }
      );

      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        try {
          if (anim.playState !== 'finished') anim.cancel();
        } catch {
          // Ignore cancel errors on already finished animations
        }
        ghost.remove();
        resolve();
      };

      anim.onfinish = finish;
      anim.oncancel = finish;
      timerId = setTimeout(finish, durationMs + 120);
    });
  }

  return { fly };
}
