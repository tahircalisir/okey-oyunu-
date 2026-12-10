/**
 * 60 FPS diff-rendering tile & rack view module + single-source-of-truth 101 rack analyzer.
 */

import { isOkeyTile } from '../engine/deck.js';
import { validatePair, validateSet } from '../engine/okey101-rules.js';

export const COLOR_LABELS_TR = Object.freeze({
  red: 'Kırmızı',
  black: 'Siyah',
  blue: 'Mavi',
  yellow: 'Sarı',
});

/**
 * Creates a tile DOM element.
 * - Real Okey tiles render as plain smooth white/ivory flipped tiles (unless `forceFaceUp` is true).
 * - Fake Jokers render with a purple star (★).
 * - Standard tiles render cleanly on ivory-white melamine with vivid 4-color numbers & dots.
 */
export function createTileElement(tile, okeySpec, { mini = false, forceFaceUp = false } = {}) {
  const el = document.createElement('div');
  el.className = 'tile';
  el.dataset.tileId = tile.id;

  const isRealOkey = !forceFaceUp && Boolean(okeySpec && isOkeyTile(tile, okeySpec));

  if (isRealOkey) {
    el.classList.add('is-okey', 'tile-flipped');
    const colorLabel = COLOR_LABELS_TR[tile.color] || tile.color || '';
    el.title = `Okey (Ters Çevrilmiş - ${colorLabel} ${tile.number})`;
  } else if (tile.isFakeJoker) {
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

  if (mini) {
    el.style.cursor = 'default';
  }
  return el;
}

/**
 * Analyzes contiguous groups within each row of a 101 Okey rack.
 * Single source of truth for rack point badges, live `Per Toplamı`, and smart `Yere Aç` / `Çift Aç`.
 *
 * @param {object} rack
 * @param {object} okeySpec
 */
export function analyze101Rack(rack, okeySpec) {
  const slotClassMap = new Map();
  const slotBadgeMap = new Map();
  const validSets = [];
  const validPairs = [];
  let setSum = 0;
  let pairCount = 0;

  if (!rack || !okeySpec) {
    return { setSum, pairCount, validSets, validPairs, slotClassMap, slotBadgeMap };
  }

  for (let r = 0; r < rack.rows; r++) {
    let c = 0;
    while (c < rack.cols) {
      const startSlot = r * rack.cols + c;
      if (!rack.slots[startSlot]) {
        c++;
        continue;
      }

      const groupTiles = [];
      const groupSlots = [];
      while (c < rack.cols) {
        const slotIdx = r * rack.cols + c;
        const tile = rack.slots[slotIdx];
        if (!tile) break;
        groupTiles.push(tile);
        groupSlots.push(slotIdx);
        c++;
      }

      if (groupTiles.length >= 3) {
        const res = validateSet({ tiles: groupTiles }, okeySpec);
        if (res.ok) {
          setSum += res.points;
          validSets.push({
            type: res.type || 'set',
            tiles: groupTiles,
            points: res.points,
            slots: groupSlots,
          });
          for (const sIdx of groupSlots) {
            slotClassMap.set(sIdx, 'valid-group-slot');
          }
          const midOffset = Math.floor((groupSlots.length - 1) / 2);
          slotBadgeMap.set(groupSlots[midOffset], {
            text: `${res.points}`,
            isPair: false,
            isEven: groupSlots.length % 2 === 0,
          });
        }
      } else if (groupTiles.length === 2) {
        const res = validatePair(groupTiles, okeySpec);
        if (res.ok) {
          pairCount += 1;
          validPairs.push({
            type: 'pair',
            tiles: groupTiles,
            slots: groupSlots,
          });
          for (const sIdx of groupSlots) {
            slotClassMap.set(sIdx, 'valid-pair-slot');
          }
          slotBadgeMap.set(groupSlots[0], {
            text: 'Çift',
            isPair: true,
            isEven: true,
          });
        }
      }
    }
  }

  return { setSum, pairCount, validSets, validPairs, slotClassMap, slotBadgeMap };
}

/**
 * Diff-renders the player's wooden rack in place without destroying unchanged `.rack-slot`
 * or `.tile` DOM nodes.
 */
export function patchRack({
  rackEl,
  rack,
  okeySpec,
  is101 = false,
  selectedTileId = null,
  justDrawnTileId = null,
  analysis = null,
  attachTileHandlers = null,
}) {
  if (!rackEl || !rack) return;

  rackEl.classList.toggle('rack-101', Boolean(is101));

  // Create fixed slot containers only when slot count changes (e.g. Classic 28 <-> 101 30)
  if (rackEl.children.length !== rack.totalSlots) {
    rackEl.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let idx = 0; idx < rack.totalSlots; idx++) {
      const slot = document.createElement('div');
      slot.className = 'rack-slot';
      slot.dataset.slotIndex = String(idx);
      slot._tileKey = null;
      slot._tileEl = null;
      slot._badgeKey = null;
      slot._badgeEl = null;
      frag.appendChild(slot);
    }
    rackEl.appendChild(frag);
  }

  const okeySig = okeySpec ? `${okeySpec.color}:${okeySpec.number}` : '';

  for (let idx = 0; idx < rack.totalSlots; idx++) {
    const slot = rackEl.children[idx];
    const tile = rack.slots[idx];

    // 1. Slot validity highlight classes
    const extraCls = analysis?.slotClassMap?.get(idx) || null;
    slot.classList.toggle('valid-group-slot', extraCls === 'valid-group-slot');
    slot.classList.toggle('valid-pair-slot', extraCls === 'valid-pair-slot');

    // 2. Tile node diff
    const nextTileKey = tile ? `${tile.id}|${okeySig}` : null;
    if (slot._tileKey !== nextTileKey) {
      if (slot._tileEl) {
        slot._tileEl.remove();
        slot._tileEl = null;
      }
      if (tile) {
        const tileEl = createTileElement(tile, okeySpec);
        tileEl._tileRef = tile;
        if (attachTileHandlers) {
          attachTileHandlers(tileEl, tile);
        }
        slot.insertBefore(tileEl, slot._badgeEl || null);
        slot._tileEl = tileEl;
      }
      slot._tileKey = nextTileKey;
    }

    if (slot._tileEl && tile) {
      slot._tileEl._tileRef = tile;
      slot._tileEl.classList.toggle('selected', selectedTileId === tile.id);
      slot._tileEl.classList.toggle('tile-just-drawn', justDrawnTileId === tile.id);
    }

    // 3. Per / Pair floating badge diff
    const badgeInfo = analysis?.slotBadgeMap?.get(idx) || null;
    const nextBadgeKey = badgeInfo
      ? `${badgeInfo.text}|${badgeInfo.isPair ? 1 : 0}|${badgeInfo.isEven ? 1 : 0}`
      : null;

    if (slot._badgeKey !== nextBadgeKey) {
      if (!badgeInfo) {
        if (slot._badgeEl) {
          slot._badgeEl.remove();
          slot._badgeEl = null;
        }
      } else {
        if (!slot._badgeEl) {
          const badgeEl = document.createElement('span');
          badgeEl.className = 'rack-group-badge';
          slot.appendChild(badgeEl);
          slot._badgeEl = badgeEl;
        }
        slot._badgeEl.classList.toggle('pair-badge', Boolean(badgeInfo.isPair));
        slot._badgeEl.classList.toggle('even-center', Boolean(badgeInfo.isEven));
        slot._badgeEl.textContent = badgeInfo.text;
      }
      slot._badgeKey = nextBadgeKey;
    }
  }
}
