import { describe, expect, it } from 'vitest';
import {
  decideMysteryRestock,
  pickMysteryScenario,
  shouldRetireMysteryScenario,
  type LibraryPlay,
  type LibraryScenario,
} from './library.js';

const first = () => 0;
const scenario = (
  id: string,
  templateId: string,
  playCount = 0,
): LibraryScenario => ({
  id,
  templateId,
  playCount,
});
const play = (
  scenarioId: string,
  templateId: string,
  lastPlayedAt: number,
  completed = true,
): LibraryPlay => ({ scenarioId, templateId, lastPlayedAt, completed });

describe('pickMysteryScenario', () => {
  it('falls back to the longest-unplayed old scenario and marks completed ones as replay', () => {
    const scenarios = [scenario('a', 'murder'), scenario('b', 'murder')];
    expect(
      pickMysteryScenario({
        templateIds: ['murder'],
        scenarios,
        plays: [play('a', 'murder', 200), play('b', 'murder', 100)],
        random: first,
      }),
    ).toEqual({
      kind: 'scenario',
      templateId: 'murder',
      scenarioId: 'b',
      replay: true,
      firstPlay: false,
      unplayedLeft: 0,
    });
    // 中途离开、没看过真相的本再次遇到不算重温。
    expect(
      pickMysteryScenario({
        templateIds: ['murder'],
        scenarios,
        plays: [play('a', 'murder', 200), play('b', 'murder', 100, false)],
        random: first,
      }),
    ).toMatchObject({ scenarioId: 'b', replay: false, firstPlay: false });
  });
});

describe('decideMysteryRestock', () => {
  const ok = {
    activeInSlot: 3,
    pendingInSlot: 0,
    pendingInNode: 0,
    lastFailedAt: null,
    now: 1_000_000_000,
  };

  it('applies slot capacity, failure backoff and per-slot dedup first', () => {
    expect(decideMysteryRestock({ ...ok, activeInSlot: 30 })).toBe('slot_full');
    expect(decideMysteryRestock({ ...ok, lastFailedAt: ok.now - 60_000 })).toBe(
      'backoff',
    );
    expect(
      decideMysteryRestock({ ...ok, lastFailedAt: ok.now - 31 * 60_000 }),
    ).toBe('enqueue');
    expect(decideMysteryRestock({ ...ok, pendingInSlot: 1 })).toBe(
      'slot_pending',
    );
  });
});

describe('shouldRetireMysteryScenario', () => {
  it('waits for enough plays, then retires low completion or low scores', () => {
    expect(
      shouldRetireMysteryScenario({
        playCount: 19,
        completionCount: 0,
        scoreSum: 0,
      }),
    ).toBe(false);
    expect(
      shouldRetireMysteryScenario({
        playCount: 20,
        completionCount: 3,
        scoreSum: 300,
      }),
    ).toBe(true);
    expect(
      shouldRetireMysteryScenario({
        playCount: 20,
        completionCount: 10,
        scoreSum: 250,
      }),
    ).toBe(true);
    expect(
      shouldRetireMysteryScenario({
        playCount: 20,
        completionCount: 10,
        scoreSum: 700,
      }),
    ).toBe(false);
  });
});
