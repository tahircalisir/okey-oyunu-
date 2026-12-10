/**
 * Local settings persistence for Okey & 101 Okey.
 * Safe against restricted/private storage environments.
 */

import { DISCARD_DRAW_RULES, GAME_MODES, OKEY101_VARIANTS } from '../engine/types.js';

const SETTINGS_KEY = 'okey_101_settings_v1';

export const DEFAULT_SETTINGS = Object.freeze({
  playerName: 'Oyuncu',
  mode: GAME_MODES.CLASSIC,
  variant: OKEY101_VARIANTS.FLAT,
  discardDrawRule: DISCARD_DRAW_RULES.STRICT,
  totalRounds: 5,
});

/**
 * Loads saved settings merged with defaults.
 * @returns {{ playerName: string, mode: string, variant: string, discardDrawRule: string, totalRounds: number }}
 */
export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      playerName:
        typeof parsed.playerName === 'string' && parsed.playerName.trim()
          ? parsed.playerName.trim().slice(0, 14)
          : DEFAULT_SETTINGS.playerName,
      mode:
        parsed.mode === GAME_MODES.OKEY_101 ? GAME_MODES.OKEY_101 : GAME_MODES.CLASSIC,
      variant:
        parsed.variant === OKEY101_VARIANTS.FOLDING
          ? OKEY101_VARIANTS.FOLDING
          : OKEY101_VARIANTS.FLAT,
      discardDrawRule:
        parsed.discardDrawRule === DISCARD_DRAW_RULES.FREE
          ? DISCARD_DRAW_RULES.FREE
          : DISCARD_DRAW_RULES.STRICT,
      totalRounds:
        [1, 3, 5, 7].includes(Number(parsed.totalRounds))
          ? Number(parsed.totalRounds)
          : DEFAULT_SETTINGS.totalRounds,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Saves a partial or full settings update to localStorage.
 * @param {Partial<typeof DEFAULT_SETTINGS>} partial
 */
export function saveSettings(partial) {
  try {
    const merged = { ...loadSettings(), ...partial };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return { ...DEFAULT_SETTINGS, ...partial };
  }
}
