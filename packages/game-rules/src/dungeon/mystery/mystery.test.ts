import {
  getMysteryFallbackCase,
  getMysteryTemplate,
  listMysteryTemplates,
} from '@daoyou/game-content/dungeon/scenarios';
import {
  type MysteryAction,
  type MysteryCaseFile,
  type MysteryRunState,
} from '@daoyou/game-domain/dungeon/mystery';
import { describe, expect, it } from 'vitest';
import {
  applyMysteryAction,
  applyMysteryDialogue,
  createMysteryRun,
  MYSTERY_HINT_LIMIT,
  mysteryHintsLeft,
  mysteryRevealableSecrets,
} from './engine.js';
import { projectMysteryView } from './projection.js';
import { scoreMysteryRun } from './scoring.js';
import { validateMysteryCase } from './validate.js';

const template = getMysteryTemplate('inheritance_murder')!;

/** 每道题选一条真正支撑它的关键线索作为证据。 */
const aptEvidence = (caseFile: MysteryCaseFile) =>
  Object.fromEntries(
    caseFile.questions.map((q) => [
      q.id,
      caseFile.clues
        .filter((c) => c.key && c.supports.includes(q.id))
        .slice(0, 1)
        .map((c) => c.id),
    ]),
  );

function fallback(): MysteryCaseFile {
  return getMysteryFallbackCase('inheritance_murder')!;
}

function play(
  caseFile: MysteryCaseFile,
  actions: MysteryAction[],
  from?: MysteryRunState,
) {
  let run = from ?? createMysteryRun(caseFile, template.scale.action_budget);
  for (const action of actions) {
    const result = applyMysteryAction(caseFile, run, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error}`);
    run = result.run;
  }
  return run;
}

const SOLVE: MysteryAction[] = [
  { type: 'move', roomId: 'stone_hall' },
  { type: 'search', objectId: 'remains' },
  { type: 'move', roomId: 'alchemy' },
  { type: 'search', objectId: 'shelf' },
  { type: 'use', itemId: 'fire_tongs', targetId: 'furnace' },
  { type: 'move', roomId: 'stone_hall' },
  { type: 'move', roomId: 'quiet_room' },
  { type: 'search', objectId: 'bookcase' },
  { type: 'search', objectId: 'stone_door' },
  { type: 'present', npcId: 'su', evidenceId: 'seal_pattern' },
  { type: 'move', roomId: 'tunnel' },
  { type: 'search', objectId: 'escape_pack' },
  { type: 'move', roomId: 'quiet_room' },
  { type: 'move', roomId: 'stone_hall' },
  { type: 'present', npcId: 'han', evidenceId: 'roster_page' },
];

const CORRECT = { who: 'han', how: 'poison_incense', heir: 'su' };

describe('mystery scenario content', () => {
  it('ships a fallback case for every template that passes validation', () => {
    for (const t of listMysteryTemplates()) {
      const caseFile = getMysteryFallbackCase(t.id);
      expect(caseFile, t.id).toBeDefined();
      expect(validateMysteryCase(caseFile!, t)).toEqual([]);
    }
  });
});

describe('mystery case validation', () => {
  it('reports a key clue that can never be obtained', () => {
    const caseFile = fallback();
    caseFile.interactions = [];
    expect(validateMysteryCase(caseFile, template)).toContain(
      '关键线索 poison_ash 无法获得',
    );
  });

  it('rejects dangling references and wrong answer kinds', () => {
    const caseFile = fallback();
    caseFile.rooms[0]!.exits.push('nowhere');
    caseFile.questions[1]!.answer = 'claw_marks';
    const issues = validateMysteryCase(caseFile, template);
    expect(issues).toContain('房间 waterfall 的出口 nowhere 不存在');
    expect(issues).toContain('结案问题 how 的答案不在选项中');
  });
});

describe('mystery engine', () => {
  it('unlocks secrets and reactions through conditions and evidence', () => {
    const caseFile = fallback();
    const run = play(caseFile, SOLVE);
    expect(new Set(run.clues)).toEqual(
      new Set([
        'finger_mark',
        'spilled_pills',
        'poison_ash',
        'roster_page',
        'seal_pattern',
        'pendant_match',
        'han_pack',
      ]),
    );
    expect(run.flags).toEqual(['heir_trusted', 'han_exposed']);
    expect(run.items).toEqual(['bronze_key', 'fire_tongs']);

    const talked = applyMysteryAction(caseFile, run, {
      type: 'talk',
      npcId: 'han',
    });
    expect(talked.ok && talked.newClues).toEqual(['han_claim']);
  });

  it('refuses further actions once the budget is spent', () => {
    const caseFile = fallback();
    const run: MysteryRunState = {
      ...createMysteryRun(caseFile, 24),
      actionsLeft: 0,
    };
    expect(
      applyMysteryAction(caseFile, run, { type: 'move', roomId: 'stone_hall' }),
    ).toEqual({ ok: false, error: '行动力已用完，只能提交推理了' });
  });
});

describe('mystery scoring', () => {
  it('awards S for a thorough correct deduction', () => {
    const caseFile = fallback();
    const run = play(caseFile, SOLVE);
    const result = scoreMysteryRun(
      caseFile,
      template,
      run,
      CORRECT,
      'won',
      aptEvidence(caseFile),
    );
    expect(result.correct).toEqual({ who: true, how: true, heir: true });
    expect(result.branches).toEqual(['lies_exposed', 'heir_trusted']);
    expect(result.keyCluesFound).toBe(result.keyCluesTotal);
    expect(result.breakdown).toEqual({
      truth: 50,
      coverage: 15,
      efficiency: 15,
      branch: 10,
      combat: 10,
    });
    expect(result.confrontation).toBe('won');
    expect(result.tier).toBe('S');
  });

  it('awards combat points only when the exposed culprit is defeated', () => {
    const caseFile = fallback();
    const run = play(caseFile, SOLVE);
    for (const outcome of ['lost', 'spared'] as const) {
      const result = scoreMysteryRun(
        caseFile,
        template,
        run,
        CORRECT,
        outcome,
        aptEvidence(caseFile),
      );
      expect(result.breakdown.combat).toBe(0);
      expect(result.total).toBe(90);
      expect(result.confrontation).toBe(outcome);
    }
  });
});

describe('mystery projection', () => {
  it('resolves clue answers from historical cases after the template moved to choices', () => {
    const caseFile = fallback();
    const run = play(caseFile, SOLVE);
    const result = scoreMysteryRun(caseFile, template, run, CORRECT);
    const question = caseFile.questions.find((q) => q.id === 'how')!;
    const clue = caseFile.clues[0]!;
    delete question.options;
    question.answer = clue.id;
    const view = projectMysteryView(
      {
        templateId: template.id,
        caseSource: 'fallback',
        caseFile,
        run,
        result,
      },
      template,
    );
    expect(
      view.result?.explanations.find((q) => q.questionId === 'how')
        ?.answerLabel,
    ).toBe(clue.name);
  });

  it('hides truth and unrevealed clues until the case is closed', () => {
    const caseFile = fallback();
    const run = play(caseFile, [{ type: 'move', roomId: 'stone_hall' }]);
    const view = projectMysteryView(
      { templateId: template.id, caseSource: 'fallback', caseFile, run },
      template,
    );
    const json = JSON.stringify(view);
    expect(json).not.toContain(caseFile.truth);
    expect(json).not.toContain('断魂香');
    expect(view.result).toBeUndefined();
    expect(view.npcsHere.map((n) => n.id)).toEqual(['han']);
    expect(view.exits.map((e) => e.id).sort()).toEqual(
      ['alchemy', 'quiet_room', 'waterfall'].sort(),
    );

    const solved = play(caseFile, SOLVE);
    const closed = projectMysteryView(
      {
        templateId: template.id,
        caseSource: 'fallback',
        caseFile,
        run: solved,
        result: scoreMysteryRun(caseFile, template, solved, CORRECT),
      },
      template,
    );
    expect(closed.result?.truth).toBe(caseFile.truth);
    expect(closed.result?.explanations[0]).toMatchObject({
      prompt: '谁害死了洞府主人',
      answerLabel: '韩老三',
    });
  });
});

describe('mystery dialogue', () => {
  it('drops clues the model tries to reveal before their conditions are met', () => {
    const caseFile = fallback();
    const run = play(caseFile, [{ type: 'move', roomId: 'stone_hall' }]);
    // 尚未到过丹房，韩老三的说法还不能透露；也不能借他之口拿到别处的线索。
    expect(mysteryRevealableSecrets(caseFile, run, 'han')).toEqual([]);
    const result = applyMysteryDialogue(caseFile, run, {
      npcId: 'han',
      question: '你兄长是怎么死的？',
      reply: '兽潮。',
      reveal: ['han_claim', 'poison_ash'],
    });
    expect(result.ok && result.newClues).toEqual([]);
  });
});

describe('mystery hints', () => {
  it('allows three hints per run, and repeats stay free after that', () => {
    const caseFile = fallback();
    const run = {
      ...createMysteryRun(caseFile, template.scale.action_budget),
      location: 'stone_hall',
      visited: ['waterfall', 'stone_hall'],
    };
    const used = applyMysteryAction(
      caseFile,
      { ...run, hintsUsed: MYSTERY_HINT_LIMIT },
      { type: 'reflect' },
    );
    expect(used).toEqual({ ok: false, error: '本局的提示已经用完了' });
    const second = applyMysteryAction(
      caseFile,
      { ...run, hintsUsed: MYSTERY_HINT_LIMIT - 1 },
      { type: 'reflect' },
    );
    if (!second.ok) throw new Error(second.error);
    expect(mysteryHintsLeft(second.run)).toBe(0);
    const repeat = applyMysteryAction(caseFile, second.run, {
      type: 'reflect',
    });
    expect(repeat.ok).toBe(true);
  });
});
