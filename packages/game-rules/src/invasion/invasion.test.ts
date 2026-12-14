import { evalExpr } from '@daoyou/combat-core/expr';
import type { Command, LineupUnit, SkillDef } from '@daoyou/combat-core/types';
import {
  INVASION_CARD_SKILLS,
  INVASION_CARD_STATUSES,
  INVASION_ENEMY_CONTENT,
} from '@daoyou/game-content/invasion';
import { INVASION_CARDS } from '@daoyou/game-domain/invasion';
import { describe, expect, it } from 'vitest';
import { arenaBattle } from '../combat/arena.js';
import { generateEnemy } from '../combat/enemies/generator.js';
import {
  compileInvasionEncounter,
  invasionDifficulty,
  invasionFirstClear,
  invasionNextWave,
} from './index.js';

const { catalog } = INVASION_ENEMY_CONTENT;

describe('古魔入侵', () => {
  it('新版独立生成同一模板的身份与变体，保留技能档及面板特色', () => {
    const spawn = {
      templateId: 'seal',
      seed: 51,
      spawnKey: 'test',
      unitId: 'test',
      side: 1 as const,
      slot: 0,
      level: 50,
    };
    const ordinary = generateEnemy(catalog, {
      ...spawn,
      rank: 'ordinary',
      variantId: 'fleet',
    });
    const leader = generateEnemy(catalog, {
      ...spawn,
      rank: 'leader',
      variantId: 'stout',
    });
    expect(ordinary.source).toMatchObject({
      rank: 'ordinary',
      variantId: 'fleet',
    });
    expect(leader.source).toMatchObject({ rank: 'leader', variantId: 'stout' });
    expect(ordinary.unit.name).toBe('封咒魔卒');
    expect(ordinary.appearance.enemyHints?.traits).toEqual([
      { name: '高速', advantage: '容易先一步出手', weakness: '气血偏低' },
    ]);
    expect(ordinary.appearance.enemyHints?.actions).toContain(
      '会寻找尚未被封印的目标',
    );
    expect(leader.unit.name).toBe('封咒魔卒');
    expect(ordinary.unit.attrs.speed).toBeGreaterThan(leader.unit.attrs.speed);
    expect(leader.unit.attrs.maxHp).toBeGreaterThan(ordinary.unit.attrs.maxHp);
    expect(leader.unit.attrs.spellCultivate).toBeGreaterThan(
      ordinary.unit.attrs.spellCultivate,
    );
    expect(() =>
      generateEnemy(catalog, {
        ...spawn,
        rank: 'ordinary',
        variantId: 'wide-seal',
      }),
    ).toThrow('不可用');
    expect(
      generateEnemy(catalog, {
        ...spawn,
        rank: 'leader',
        variantId: 'wide-seal',
      }).unit.skills,
    ).toContain('enemy.triple-seal');
    const guard = generateEnemy(catalog, {
      ...spawn,
      templateId: 'guard',
      rank: 'elite',
    });
    expect(
      guard.plan.actions.find(({ skill }) => skill === 'enemy.damage-share')
        ?.target,
    ).toMatchObject({ side: 'ally', excludeSelf: true, order: 'lowest-hp' });
    expect(guard.plan.bindings).toEqual({});
  });

  it('禁术只封神通，器诀与防御按原指令结算', () => {
    const skill: SkillDef = {
      id: 'spell',
      name: '神通',
      tags: ['spell'],
      targeting: { side: 'self' },
      effects: [],
    };
    const art: SkillDef = { ...skill, id: 'art', name: '器诀', tags: ['art'] };
    const commands: Command[] = [
      { type: 'skill', skillId: skill.id, targets: ['player'] },
      { type: 'skill', skillId: art.id, targets: ['player'] },
      { type: 'defend' },
    ];
    for (const command of commands) {
      const battle = arenaBattle({
        seed: 7,
        units: [
          {
            id: 'player',
            name: '修士',
            kind: 'player',
            side: 0,
            attrs: { hp: 1000 },
            skills: [skill.id, art.id],
          },
          {
            id: 'enemy',
            name: '封咒魔卒',
            kind: 'npc',
            side: 1,
            attrs: { hp: 1000 },
          },
        ],
        skills: [skill, art],
        statusDefs: [catalog.statusDefs.get('enemy.seal')!],
      });
      battle.applyStatus('player', 'enemy.seal', 1, 'enemy');
      battle.submit('player', command);
      battle.submit('enemy', { type: 'defend' });
      battle.lockAndResolve();

      const actions = battle
        .log()
        .filter(
          (event) => event.type === 'actionStart' && event.unitId === 'player',
        );
      if (command.type === 'skill' && command.skillId === skill.id) {
        expect(actions).toEqual([]);
        expect(battle.log()).toContainEqual(
          expect.objectContaining({
            type: 'actionFailed',
            unitId: 'player',
            reason: 'seal-skills',
          }),
        );
      } else {
        expect(actions).toEqual([expect.objectContaining({ command })]);
      }
    }
  });

  it('新版在第 10、19、28 波切换难度，第 40 波后持续增长', () => {
    expect(invasionNextWave(40)).toBe(41);
    expect(compileInvasionEncounter('渡劫', 30, 7).waveScale).toEqual({
      hp: 6,
      attack: 4,
      speed: 1.24,
      defense: 1.26,
    });
    for (let wave = 35; wave <= 45; wave++) {
      const previous = compileInvasionEncounter('渡劫', wave - 1, 7).waveScale;
      const current = compileInvasionEncounter('渡劫', wave, 7).waveScale;
      for (const stat of ['hp', 'attack', 'speed', 'defense'] as const) {
        expect(current[stat]).toBeGreaterThan(previous[stat]);
        expect(current[stat] / previous[stat]).toBeLessThan(1.1);
      }
    }
    for (const [wave, stage, elites] of [
      [9, 1, 1],
      [10, 10, 2],
      [18, 10, 2],
      [19, 19, 3],
      [27, 19, 3],
      [28, 28, 3],
      [34, 34, 4],
      [40, 40, 4],
    ]) {
      const encounter = compileInvasionEncounter('渡劫', wave, 7);
      expect(encounter.stageFrom).toBe(stage);
      expect(encounter.units).toHaveLength(8);
      expect(
        Object.values(encounter.sources).filter(
          (source) => source.kind === 'template' && source.rank === 'elite',
        ),
      ).toHaveLength(elites);
      for (const plan of Object.values(encounter.plans)) {
        for (const action of plan.actions.filter(({ skill }) =>
          skill?.startsWith('enemy.staggered-'),
        ))
          expect(action.fromRound).toBe(2);
      }
    }
    let previous = compileInvasionEncounter('渡劫', 40, 7).waveScale!;
    for (const wave of [41, 43, 50, 51, 60, 100, 10_000]) {
      const encounter = compileInvasionEncounter('渡劫', wave, 7);
      expect(encounter.units).toHaveLength(8);
      expect(encounter.stageFrom).toBe(40);
      const scale = encounter.waveScale!;
      for (const stat of ['hp', 'attack', 'speed', 'defense'] as const) {
        expect(Number.isFinite(scale[stat])).toBe(true);
        expect(scale[stat]).toBeGreaterThan(previous[stat]);
      }
      previous = scale;
    }
  });

  it('古魔第 24 回合预警、第 25 回合起逐回合增伤、第 30 回合终局，其他战局继续收令', () => {
    const encounter = compileInvasionEncounter('金丹', 1, 1);
    const mob = encounter.units[0];
    const units = [
      { ...mob, id: 'ally', side: 0 as const, skills: [], passives: [] },
      mob,
    ];
    const input = {
      seed: 1,
      units,
      skills: encounter.skills,
      statusDefs: encounter.statusDefs,
    };
    const ordinary = arenaBattle(input);
    const current = arenaBattle({
      ...input,
      invasion: { teamId: 'team', wave: 1, endsAt: 0 },
    });
    const pressure = encounter.skills.find(
      ({ id }) => id === 'invasion.pressure',
    );
    const damageFactor = pressure?.modifiers?.[0].damageResultFactor;
    for (let round = 1; round <= 30; round++) {
      const state = current.state;
      expect(state.round).toBe(round);
      const warned = current
        .log()
        .some(
          (event) =>
            event.type === 'statusApplied' &&
            event.statusId === 'invasion.pressure.warning',
        );
      expect(warned).toBe(round >= 24);
      const factor = evalExpr(damageFactor, {
        state,
        source: state.units[1],
        skillLevel: 1,
        targets: 1,
      });
      expect(factor).toBeCloseTo(round < 25 ? 1 : 1.15 + (round - 25) * 0.15);
      for (const battle of [current, ordinary]) {
        for (const unit of units) battle.submit(unit.id!, { type: 'defend' });
        battle.lockAndResolve();
      }
    }
    expect(current.state.result?.reason).toBe('round-limit');
    expect(ordinary.state.round).toBe(31);
    expect(ordinary.finished).toBe(false);
  });

  it('斩邪、背水在指定血线和回合生效，灵兽卡只作用于本人的出战灵兽', () => {
    const [mob] = compileInvasionEncounter('金丹', 2, 1).units;
    const damage = (
      card: (typeof INVASION_CARDS)[number] | null,
      { round = 1, hp = 10000, attacker = 'owner', victim = 'enemy' } = {},
    ) => {
      const units = ['owner', 'pet', 'other', 'other-pet', 'enemy'].map(
        (id, slot): LineupUnit => ({
          ...mob,
          id,
          slot,
          side: id === 'enemy' ? 1 : 0,
          kind: id.includes('pet') ? 'pet' : 'player',
          ownerId:
            id === 'pet' ? 'owner' : id === 'other-pet' ? 'other' : undefined,
          attrs: {
            ...mob.attrs,
            physicalAtk: 1000,
            physicalDef: 100,
            maxHp: 10000,
            hp: id === victim ? hp : 10000,
          },
          skills: [],
          passives: id === 'owner' && card ? [`invasion.card.${card}`] : [],
        }),
      );
      const battle = arenaBattle({
        seed: 1,
        units,
        skills: INVASION_CARD_SKILLS,
        statusDefs: INVASION_CARD_STATUSES,
      });
      for (let turn = 1; turn <= round; turn++) {
        for (const unit of units)
          battle.submit(
            unit.id!,
            turn === round && unit.id === attacker
              ? { type: 'attack', target: victim }
              : { type: 'defend' },
          );
        battle.lockAndResolve();
      }
      const event = battle
        .log()
        .find(
          (e) =>
            e.type === 'damage' &&
            e.sourceId === attacker &&
            e.targetId === victim,
        );
      if (event?.type !== 'damage') throw new Error('预期普通攻击命中');
      return event.amount;
    };
    const expectFactor = (actual: number, base: number, factor: number) =>
      expect(Math.abs(actual - base * factor)).toBeLessThanOrEqual(1);
    expect(damage('execution', { hp: 3000 })).toBe(damage(null, { hp: 3000 }));
    expectFactor(
      damage('execution', { hp: 2999 }),
      damage(null, { hp: 2999 }),
      1.25,
    );
    expect(damage('lastStand', { round: 7 })).toBe(damage(null, { round: 7 }));
    expectFactor(
      damage('lastStand', { round: 8 }),
      damage(null, { round: 8 }),
      1.3,
    );
    expectFactor(
      damage('beastFury', { attacker: 'pet' }),
      damage(null, { attacker: 'pet' }),
      1.2,
    );
    expect(damage('beastFury', { attacker: 'other-pet' })).toBe(
      damage(null, { attacker: 'other-pet' }),
    );
    expect(damage('beastFury')).toBe(damage(null));
    expectFactor(
      damage('beastWard', { attacker: 'enemy', victim: 'pet' }),
      damage(null, { attacker: 'enemy', victim: 'pet' }),
      0.8,
    );
    expect(damage('beastWard', { attacker: 'enemy', victim: 'owner' })).toBe(
      damage(null, { attacker: 'enemy', victim: 'owner' }),
    );
  });

  it('从队长的下一波开打，按最高参战境界定难度，仅连续首通计入个人进度', () => {
    const party = [
      { realm: '筑基', completedWave: 8 },
      { realm: '元婴', completedWave: 5 },
      { realm: '金丹', completedWave: 10 },
      { realm: '筑基', completedWave: 8 },
    ] as const;
    const wave = invasionNextWave(party[0].completedWave);
    expect(wave).toBe(9);
    expect(invasionDifficulty(party)).toBe('元婴');
    expect(
      party.map(({ completedWave }) => invasionFirstClear(completedWave, wave)),
    ).toEqual([true, false, false, true]);
    expect(invasionFirstClear(9, wave)).toBe(false);
  });
});
