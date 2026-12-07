import { getMysteryTemplate } from '@daoyou/game-content/dungeon/scenarios';
import { describe, expect, it } from 'vitest';
import { mysteryConfrontationTarget } from './scoring.js';
import { buildMysterySkeleton } from './skeleton.js';
import {
  estimateMysteryMinimumActions,
  validateMysteryCase,
} from './validate.js';

const template = getMysteryTemplate('faction_choice')!;
const seeds = Array.from({ length: 32 }, (_, i) => i * 7919 + 7);
const KNOWN = { intent_a: 'intent_a_true', intent_b: 'intent_b_true' };

describe('allegiance skeleton', () => {
  it('produces solvable cases for representative seeds', () => {
    for (const seed of seeds) {
      const { caseFile } = buildMysterySkeleton(template, seed);
      expect(validateMysteryCase(caseFile, template), `seed ${seed}`).toEqual(
        [],
      );
      expect(estimateMysteryMinimumActions(caseFile)).toBeLessThanOrEqual(
        template.scale.action_budget * 0.75,
      );
    }
  });
});

describe('allegiance judgement', () => {
  it('picks the opponent from your choice', () => {
    const { caseFile } = buildMysterySkeleton(template, 11);
    const target = (side: string, flags: string[] = []) =>
      mysteryConfrontationTarget(
        caseFile,
        template,
        { ...KNOWN, side },
        {
          flags,
        },
      )?.role;
    expect(target('side_a')).toBe('envoy_b');
    expect(target('side_b')).toBe('envoy_a');
    expect(target('side_mediate')).toBeUndefined();
    expect(target('side_mediate', ['broker_exposed'])).toBe('broker');
    expect(
      mysteryConfrontationTarget(
        caseFile,
        template,
        { ...KNOWN, intent_a: 'intent_a_claim', side: 'side_a' },
        { flags: [] },
      ),
    ).toBeNull();
  });
});
