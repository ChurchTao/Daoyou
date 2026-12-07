import { getMysteryTemplate } from '@daoyou/game-content/dungeon/scenarios';
import type {
  MysteryCaseFile,
  MysteryRunState,
} from '@daoyou/game-domain/dungeon/mystery';
import { describe, expect, it } from 'vitest';
import {
  applyMysteryAction,
  createMysteryRun,
} from './engine.js';
import {
  mechanismCandidates,
  mechanismSequences,
  pickHintRules,
} from './mechanism.js';
import { projectMysteryView } from './projection.js';
import { mysteryConfrontationTarget, scoreMysteryRun } from './scoring.js';
import { buildMysterySkeleton } from './skeleton.js';
import {
  estimateMysteryMinimumActions,
  validateMysteryCase,
} from './validate.js';

const template = getMysteryTemplate('trial_seal')!;
const seeds = Array.from({ length: 32 }, (_, i) => i * 7919 + 3);

/** 站在机关所在房间的运行态。 */
function atMechanism(caseFile: MysteryCaseFile, n: 1 | 2): MysteryRunState {
  const room = caseFile.objects.find((o) => o.id === `obj_mech_${n}`)!.roomId;
  return {
    ...createMysteryRun(caseFile, template.scale.action_budget),
    location: room,
    visited: [caseFile.startRoomId, room],
  };
}

describe('mechanism rules', () => {
  it('always finds hint rules that pin down exactly one sequence', () => {
    const parts = ['a', 'b', 'c', 'd'];
    let x = 1;
    const random = () => (x = (x * 48271) % 2147483647) / 2147483647;
    for (const solution of mechanismSequences(parts)) {
      const rules = pickHintRules(parts, solution, random);
      expect(rules.length).toBeLessThanOrEqual(3);
      expect(mechanismCandidates(parts, rules)).toEqual([solution]);
    }
  });
});

describe('unlock skeleton', () => {
  it('produces solvable cases for representative seeds', () => {
    for (const seed of seeds) {
      const { caseFile, sequences } = buildMysterySkeleton(template, seed);
      expect(validateMysteryCase(caseFile, template), `seed ${seed}`).toEqual(
        [],
      );
      expect(estimateMysteryMinimumActions(caseFile)).toBeLessThanOrEqual(
        template.scale.action_budget * 0.75,
      );
      const order = caseFile.questions.find((q) => q.id === 'order')!;
      expect(
        order.options!.map((o) => sequences![o.id]!.join()).sort(),
      ).toEqual(
        [
          ...new Set(order.options!.map((o) => sequences![o.id]!.join())),
        ].sort(),
      );
    }
  });
});

describe('operating a mechanism', () => {
  it('backlashes on a wrong sequence and locks after three failures', () => {
    const { caseFile } = buildMysterySkeleton(template, 17);
    const mech = caseFile.mechanisms!.find((m) => m.id === 'mech_1')!;
    const wrong = mechanismSequences(mech.parts.map((p) => p.id)).find(
      (s) => s.join() !== mech.solution.join(),
    )!;
    let run = atMechanism(caseFile, 1);
    for (let i = 0; i < 3; i++) {
      const result = applyMysteryAction(caseFile, run, {
        type: 'operate',
        mechanismId: 'mech_1',
        sequence: wrong,
      });
      if (!result.ok) throw new Error(result.error);
      run = result.run;
    }
    expect(run.actionsLeft).toBe(template.scale.action_budget - 6);
    expect(run.mechanisms!.mech_1).toEqual({
      failures: 3,
      solved: false,
      locked: true,
    });
    expect(
      applyMysteryAction(caseFile, run, {
        type: 'operate',
        mechanismId: 'mech_1',
        sequence: mech.solution,
      }),
    ).toEqual({ ok: false, error: '这处机关已经锁死' });
    const view = projectMysteryView(
      { templateId: template.id, caseSource: 'fallback', caseFile, run },
      template,
    );
    expect(
      view.objects.find((o) => o.id === 'obj_mech_1')?.mechanism,
    ).toMatchObject({
      locked: true,
      failures: 3,
      maxFailures: 3,
    });
  });
});

describe('unlock finale', () => {
  it('brings out the warden when order and catalyst are right', () => {
    const { caseFile } = buildMysterySkeleton(template, 5);
    const solved = {
      order: 'order_true',
      catalyst: 'catalyst_true',
      cause: 'cause_true',
    };
    expect(mysteryConfrontationTarget(caseFile, template, solved)?.role).toBe(
      'warden',
    );
    expect(
      mysteryConfrontationTarget(caseFile, template, {
        ...solved,
        order: 'order_rival',
      }),
    ).toBeNull();
    const run = createMysteryRun(caseFile, template.scale.action_budget);
    expect(
      scoreMysteryRun(caseFile, template, run, solved, 'won').breakdown.combat,
    ).toBe(caseFile.guards?.length ? 10 : 15);
  });
});
