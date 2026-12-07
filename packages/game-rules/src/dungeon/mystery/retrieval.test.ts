import { getMysteryTemplate } from '@daoyou/game-content/dungeon/scenarios';
import type {
  MysteryCaseFile,
  MysteryRunState,
} from '@daoyou/game-domain/dungeon/mystery';
import { describe, expect, it } from 'vitest';
import {
  applyMysteryAction,
  applyMysteryGuardBattle,
  createMysteryRun,
  mysteryGuardChallenge,
} from './engine.js';
import { projectMysteryView } from './projection.js';
import { mysteryConfrontationTarget } from './scoring.js';
import { buildMysterySkeleton } from './skeleton.js';
import {
  computeMysteryReachability,
  estimateMysteryMinimumActions,
  validateMysteryCase,
} from './validate.js';

const template = getMysteryTemplate('lost_relic')!;

const seeds = Array.from({ length: 32 }, (_, i) => i * 7919 + 1);
const SOLVED = { where: 'place_true', how: 'method_true', owner: 'npc_owner' };

function caseWithGuards(count: number): MysteryCaseFile {
  for (const seed of seeds) {
    const { caseFile } = buildMysterySkeleton(template, seed);
    if ((caseFile.guards?.length ?? 0) === count) return caseFile;
  }
  throw new Error(`没有 ${count} 个守卫的种子`);
}

/** 拿到全部可达线索与标记、停在守卫房间隔壁的运行态。 */
function readyRun(caseFile: MysteryCaseFile, guardIndex = 0): MysteryRunState {
  const reach = computeMysteryReachability(caseFile);
  const guard = caseFile.guards![guardIndex]!;
  const parent = caseFile.rooms.find((r) => r.exits.includes(guard.roomId))!;
  return {
    ...createMysteryRun(caseFile, template.scale.action_budget),
    location: parent.id,
    visited: [...reach.rooms].filter((r) => r !== guard.roomId),
    clues: [...reach.clues],
    items: [...reach.items],
    flags: [...reach.flags],
  };
}

describe('retrieval skeleton', () => {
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

describe('guards', () => {
  it('enters on a won battle and stays put on a lost one', () => {
    const caseFile = caseWithGuards(2);
    const run = readyRun(caseFile, 1);
    const guard = caseFile.guards![1]!;
    expect(mysteryGuardChallenge(caseFile, run, guard.id)).toMatchObject({
      ok: true,
    });
    const lost = applyMysteryGuardBattle(caseFile, run, guard.id, false);
    expect(lost.ok && lost.run).toMatchObject({
      location: run.location,
      actionsLeft: run.actionsLeft - 1,
    });
    expect(lost.ok && lost.run.passedGuards).toBeUndefined();
    const won = applyMysteryGuardBattle(caseFile, run, guard.id, true);
    expect(won.ok && won.run).toMatchObject({
      location: guard.roomId,
      passedGuards: [guard.id],
    });
    expect(
      mysteryGuardChallenge(caseFile, won.ok ? won.run : run, guard.id),
    ).toMatchObject({ ok: false });
  });
});

describe('retrieval scoring', () => {
  it('brings out the rival only when both the place and the method are right', () => {
    const { caseFile } = buildMysterySkeleton(template, 7);
    expect(mysteryConfrontationTarget(caseFile, template, SOLVED)?.role).toBe(
      'rival',
    );
    expect(
      mysteryConfrontationTarget(caseFile, template, {
        ...SOLVED,
        how: 'method_force',
      }),
    ).toBeNull();
  });
});

describe('timed events', () => {
  const look = (caseFile: MysteryCaseFile, run: MysteryRunState) => {
    const result = applyMysteryAction(caseFile, run, {
      type: 'search',
      objectId: 'obj_entrance',
    });
    if (!result.ok) throw new Error(result.error);
    return result.run;
  };

  it('warns first, then erases the true-place traces and sends the decoy away', () => {
    const { caseFile } = buildMysterySkeleton(template, 11);
    const erase = caseFile.events!.find((e) => e.id === 'evt_erase')!;
    const leave = caseFile.events!.find((e) => e.id === 'evt_leave')!;
    let run = createMysteryRun(caseFile, template.scale.action_budget);
    run = look(caseFile, {
      ...run,
      actionsLeft: run.actionBudget - erase.warnAt,
    });
    expect(run.events).toEqual(['warn:evt_erase']);
    expect(run.log.at(-1)).toMatchObject({ kind: 'omen' });
    run = look(caseFile, { ...run, actionsLeft: run.actionBudget - leave.at });
    expect(run.events).toEqual(
      expect.arrayContaining(['evt_erase', 'evt_leave']),
    );
    expect(run.destroyed).toEqual(['obj_place']);
    expect(run.departed).toEqual(['npc_decoy']);

    const decoy = caseFile.npcs.find((n) => n.id === 'npc_decoy')!;
    const there = { ...run, location: decoy.roomId };
    expect(
      applyMysteryAction(caseFile, there, { type: 'talk', npcId: decoy.id }),
    ).toEqual({ ok: false, error: '此人不在这里' });
    const view = projectMysteryView(
      { templateId: template.id, caseSource: 'fallback', caseFile, run: there },
      template,
    );
    expect(view.npcsHere.some((n) => n.id === decoy.id)).toBe(false);
  });
});
