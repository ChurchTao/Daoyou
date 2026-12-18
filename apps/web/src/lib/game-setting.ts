import { useSyncExternalStore } from 'react';
import { syncViewportThemeColor } from './viewportColor';

export type ColorScheme = 'system' | 'light' | 'dark';
export type PaperTexture = 'fine' | 'semi-sized' | 'classic' | 'none';

/** Browser-local preferences. Never store credentials or battle progress here. */
export interface GameSettings {
  colorScheme: ColorScheme;
  mapMode: 'atlas' | 'text';
  imageOpacity: number;
  paperTexture: PaperTexture;
  /** Remember the in-battle auto toggle for later battles in this browser. */
  keepCombatAuto: boolean;
  directBeastFusionResult: boolean;
  /** Last in-battle auto choice. Honored only while `keepCombatAuto` is on. */
  combatAutoHeld: boolean;
}

export const GAME_SETTING_STORAGE_KEY = 'game-setting';
const defaults: Readonly<GameSettings> = {
  colorScheme: 'system',
  mapMode: 'atlas',
  imageOpacity: 1,
  paperTexture: 'fine',
  keepCombatAuto: false,
  directBeastFusionResult: false,
  combatAutoHeld: false,
};
let snapshot = defaults;
let initialized = false;
let memoryOnly = false;
const listeners = new Set<() => void>();

function normalizeImageOpacity(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : defaults.imageOpacity;
}

function normalizePaperTexture(value: unknown): PaperTexture {
  if (value === 'semi-sized' || value === 'classic') return value;
  // Preserve the former texture switch's disabled preference.
  if (value === 'none' || value === false) return 'none';
  return defaults.paperTexture;
}

function readSettings(): GameSettings {
  try {
    const stored = JSON.parse(
      localStorage.getItem(GAME_SETTING_STORAGE_KEY) ?? 'null',
    );
    if (stored?.version === 1 || stored?.version === 2) {
      const keepCombatAuto = stored.keepCombatAuto === true;
      return {
        colorScheme:
          stored.colorScheme === 'light' || stored.colorScheme === 'dark'
            ? stored.colorScheme
            : defaults.colorScheme,
        mapMode: ['atlas', 'text'].includes(stored.mapMode)
          ? stored.mapMode
          : defaults.mapMode,
        imageOpacity: normalizeImageOpacity(stored.imageOpacity),
        paperTexture: normalizePaperTexture(stored.paperTexture),
        keepCombatAuto,
        directBeastFusionResult: stored.directBeastFusionResult === true,
        combatAutoHeld: keepCombatAuto && stored.combatAutoHeld === true,
      };
    }
  } catch {
    // Unavailable storage or malformed preferences fall back to defaults.
  }
  return defaults;
}

function sameSettings(left: GameSettings, right: GameSettings) {
  return (
    left.colorScheme === right.colorScheme &&
    left.mapMode === right.mapMode &&
    left.imageOpacity === right.imageOpacity &&
    left.paperTexture === right.paperTexture &&
    left.directBeastFusionResult === right.directBeastFusionResult &&
    left.keepCombatAuto === right.keepCombatAuto &&
    left.combatAutoHeld === right.combatAutoHeld
  );
}

function publish(next: GameSettings) {
  if (sameSettings(snapshot, next)) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function getSnapshot() {
  if (!initialized) {
    snapshot = readSettings();
    initialized = true;
  }
  return snapshot;
}

function onStorage(event: StorageEvent) {
  if (
    event.storageArea === window.localStorage &&
    (event.key === GAME_SETTING_STORAGE_KEY || event.key === null)
  )
    publish(readSettings());
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  // Catch changes between render and subscription (including remounts).
  if (!memoryOnly) publish(readSettings());
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function updateGameSettings(patch: Partial<GameSettings>) {
  const next = { ...getSnapshot(), ...patch };
  next.imageOpacity = normalizeImageOpacity(next.imageOpacity);
  next.paperTexture = normalizePaperTexture(next.paperTexture);
  next.keepCombatAuto = next.keepCombatAuto === true;
  // The held choice is meaningless until the player asks to keep it.
  next.combatAutoHeld = next.keepCombatAuto && next.combatAutoHeld === true;
  if (sameSettings(snapshot, next)) return;
  try {
    localStorage.setItem(
      GAME_SETTING_STORAGE_KEY,
      JSON.stringify({ version: 2, ...next }),
    );
    memoryOnly = false;
  } catch {
    memoryOnly = true;
    // Switching remains usable in this session when persistence is blocked.
  }
  publish(next);
}

export function useGameSettings() {
  return useSyncExternalStore(subscribe, getSnapshot, () => defaults);
}

/** Keep the document in sync for the lifetime of the SPA, across all routes. */
export function initializeGameColorScheme() {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;

  function updateTheme() {
    const { colorScheme } = getSnapshot();
    const systemTheme = system.matches ? 'dark' : 'light';
    const theme = colorScheme === 'system' ? systemTheme : colorScheme;

    if (root.dataset.theme === theme) return;
    root.dataset.theme = theme;
    syncViewportThemeColor();
  }

  subscribe(updateTheme);
  system.addEventListener('change', updateTheme);
  updateTheme();
}
