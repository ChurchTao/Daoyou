import { evalExpr } from '@daoyou/combat-core/expr';
import type { LineupUnit } from '@daoyou/combat-core/types';
import { effectiveSpeed } from '@daoyou/combat-core/units';
import {
  INVASION_CARD_SKILLS,
  INVASION_CARD_STATUSES,
  INVASION_ENEMY_CONTENT,
} from '@daoyou/game-content/invasion';
import { INVASION_CARDS } from '@daoyou/game-domain/invasion';
import { describe, expect, it } from 'vitest';
import { planBaixiaoClearRewards } from '../baixiao/meet.js';
import { arenaBattle } from '../combat/arena.js';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';
import { generateEnemy } from '../combat/enemies/generator.js';
import { exorcismGradeExperience } from '../dungeon/exorcism/rewards.js';
import {
  compileInvasionEncounter,
  invasionBossRewardGrade,
  invasionBossWave,
  invasionCardDrop,
  invasionDifficulty,
  invasionFirstClear,
  invasionNextWave,
  invasionRewardThrough,
  invasionWaveName,
  invasionWeek,
  planInvasionReward,
} from './index.js';

const { catalog, roster } = INVASION_ENEMY_CONTENT;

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

  it('随机编队按阶段增加精英和强行动，并保留攻血速防的波次锚点', () => {
    const encounterAt = (wave: number, seed: number) =>
      compileInvasionEncounter('金丹', wave, seed);
    const bounds = [
      [1, 1],
      [9, 1],
      [10, 2],
      [18, 2],
      [19, 3],
      [30, 3],
      [34, 4],
      [41, 4],
    ] as const;
    for (const [wave, elites] of bounds) {
      const stage = roster.stages.findLast(({ fromWave }) => fromWave <= wave)!;
      const distinct = new Set<string>();
      const threatKinds = new Set<number>();
      for (let seed = 1; seed <= 48; seed++) {
        const encounter = encounterAt(wave, seed);
        expect(encounter.units).toHaveLength(8);
        const sources = Object.values(encounter.sources);
        expect(
          sources.filter(
            (source) => source.kind === 'template' && source.rank === 'elite',
          ),
        ).toHaveLength(elites);
        expect(
          sources.filter(
            (source) => source.kind === 'template' && source.rank === 'leader',
          ),
        ).toHaveLength(1);
        const withTag = (tag: string) =>
          Object.values(encounter.plans).filter((plan) =>
            plan.actions.some((action) => action.tags?.includes(tag)),
          ).length;
        for (const [tag, cap] of Object.entries(stage.maxWithActionTag ?? {}))
          expect(withTag(tag)).toBeLessThanOrEqual(cap);
        for (const [tag, minimum] of Object.entries(
          stage.minWithActionTag ?? {},
        ))
          expect(withTag(tag)).toBeGreaterThanOrEqual(minimum);
        threatKinds.add(withTag('offensive-tempo'));
        expect(
          Object.values(encounter.plans).every(
            (plan) => !Object.keys(plan.bindings).length,
          ),
        ).toBe(true);
        distinct.add(
          JSON.stringify(
            sources.map(
              (source) =>
                source.kind === 'template' && [source.id, source.variantId],
            ),
          ),
        );
      }
      expect(distinct.size).toBeGreaterThan(36);
      if (wave === 19) expect(threatKinds.has(0)).toBe(true);
    }
    const w1 = encounterAt(1, 7);
    expect(encounterAt(1, 7)).toEqual(w1);
    expect(w1).toMatchObject({
      waveScale: { hp: 1, attack: 1, speed: 1, defense: 1 },
    });
    const w30 = encounterAt(30, 7);
    const ordinary = w30.units[7];
    const source = w30.sources[ordinary.id];
    if (source.kind !== 'template') throw new Error('普通怪应来自模板');
    const base = generateEnemy(catalog, {
      templateId: source.id,
      rank: source.rank,
      variantId: source.variantId,
      level: 50,
      seed: 7,
      unitId: ordinary.id,
      spawnKey: source.spawnKey,
      side: 1,
      slot: 7,
      explain: true,
    });
    const panel = base.statsTrace!.sampled;
    expect(ordinary.attrs.maxHp).toBe(Math.round(panel.maxHp! * 6));
    expect(ordinary.attrs.physicalAtk).toBe(
      Math.round(430 + (panel.physicalAtk! - 430) * 4),
    );
    expect(ordinary.attrs.magicAtk).toBe(
      Math.round(510 + (panel.magicAtk! - 510) * 4),
    );
    expect(ordinary.attrs.speed).toBe(Math.round(panel.speed! * 1.24));
    expect(ordinary.attrs.physicalDef).toBe(
      Math.round(panel.physicalDef! * 1.26),
    );
    expect(ordinary.attrs.magicDef).toBe(Math.round(panel.magicDef! * 1.26));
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

  it('以北京时间周一 00:00 开启新一期', () => {
    const boundary = Date.parse('2026-11-30T00:00:00+08:00');
    expect(invasionWeek(boundary - 1)).toMatchObject({
      week: '2026-11-23',
      closesAt: boundary,
    });
    expect(invasionWeek(boundary)).toMatchObject({
      week: '2026-11-30',
      opensAt: boundary,
      closesAt: Date.parse('2026-12-07T00:00:00+08:00'),
    });
    expect(invasionWeek(boundary, -1).week).toBe('2026-11-23');
  });

  it('同组三波依次使用先锋、头目和大王', () => {
    for (const first of [1, 4, 7, 13, 19, 28, 31, 40]) {
      const waves = [first, first + 1, first + 2];
      expect(waves.map(invasionWaveName)).toEqual(['先锋', '头目', '大王']);
      expect(waves.map(invasionBossWave)).toEqual([false, false, true]);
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

  it('群封按冷却选取不同目标，明心只抵消首次命中，禁术下仍可普攻', () => {
    const { unit: sealer, plan } = generateEnemy(catalog, {
      templateId: 'seal',
      rank: 'leader',
      variantId: 'wide-seal',
      side: 1,
      slot: 0,
      level: 50,
      seed: 1,
      unitId: 'sealer',
      spawnKey: 'sealer',
    });
    const allies = ['clear', 'ally', 'pet'].map((id, slot): LineupUnit => ({
      ...sealer,
      side: 0,
      id,
      slot,
      kind: id === 'pet' ? 'pet' : 'player',
      ownerId: id === 'pet' ? 'ally' : undefined,
      attrs: { ...sealer.attrs, hp: 50000, maxHp: 50000, speed: 30 },
      skills: ['enemy.volley'],
      passives: id === 'clear' ? ['invasion.card.clarity'] : [],
    }));
    const battle = arenaBattle({
      seed: 1,
      units: [
        ...allies,
        {
          ...sealer,
          attrs: { ...sealer.attrs, hp: 50000, maxHp: 50000, sealHit: 10000 },
        },
      ],
      skills: [...catalog.skillDefs.values(), ...INVASION_CARD_SKILLS],
      statusDefs: [...catalog.statusDefs.values(), ...INVASION_CARD_STATUSES],
    });
    const enemy = sealer.id!;
    const npc = () =>
      chooseEnemyCommand(
        battle.state,
        battle.unit(enemy),
        plan,
        battle.queryCommands(enemy),
      )!;
    const group = 'enemy.triple-seal';
    const isSealed = (id: string) =>
      battle.state.units
        .find((u) => u.id === id)!
        .statuses.some((s) => s.id === 'enemy.seal');
    const defend = () => {
      for (const unit of battle.state.units)
        battle.submit(unit.id, { type: 'defend' });
      battle.lockAndResolve();
    };
    defend();
    expect(npc()).toMatchObject({ type: 'skill', skillId: 'enemy.seal' });
    defend();
    expect(npc()).toEqual({
      type: 'skill',
      skillId: group,
      targets: expect.arrayContaining(['clear', 'ally', 'pet']),
    });
    battle.submit(enemy, npc());
    for (const ally of allies)
      battle.submit(ally.id!, {
        type: 'skill',
        skillId: 'enemy.volley',
        targets: [enemy],
      });
    battle.lockAndResolve();
    expect(isSealed('clear')).toBe(false);
    expect(isSealed('ally')).toBe(true);
    expect(isSealed('pet')).toBe(true);
    expect(battle.log()).toContainEqual(
      expect.objectContaining({
        type: 'actionStart',
        unitId: 'ally',
        command: { type: 'attack', target: enemy },
      }),
    );
    expect(battle.queryCommands('ally')).toMatchObject({
      canDefend: false,
      canFlee: false,
      attackTargetIds: [enemy],
      skills: [{ canExecuteNow: false }],
    });
    expect(
      battle.queryCommands(enemy).skills.find((s) => s.skillId === group)
        ?.cooldownRemaining,
    ).toBe(2);
    expect(npc()).not.toMatchObject({ type: 'skill', skillId: group });
    defend();
    battle.submit(enemy, {
      type: 'skill',
      skillId: 'enemy.seal',
      targets: ['clear'],
    });
    battle.lockAndResolve();
    expect(isSealed('clear')).toBe(true);
    expect(isSealed('ally')).toBe(false);
    defend();
    expect(npc()).toMatchObject({ type: 'skill', skillId: group });
  });

  it('疾行只加速前三回合', () => {
    const encounter = compileInvasionEncounter('金丹', 1, 1);
    const [unit] = encounter.units;
    const battle = arenaBattle({
      seed: 1,
      units: [
        unit,
        { ...unit, side: 0, id: 'ally', passives: ['invasion.card.haste'] },
      ],
      skills: encounter.skills,
      statusDefs: encounter.statusDefs,
    });
    for (let round = 1; round <= 4; round++) {
      const ally = battle.state.units.find((u) => u.id === 'ally')!;
      expect(effectiveSpeed(ally)).toBe(
        ally.attrs.speed +
          (round <= 3 ? Math.floor(ally.attrs.speed * 0.2) : 0),
      );
      for (const u of battle.state.units)
        battle.submit(u.id, { type: 'defend' });
      battle.lockAndResolve();
    }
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

  it('普通波保持掉卡概率，首领必掉卡', () => {
    expect(invasionCardDrop(0.5, 0.02, 4)).toBeUndefined();
    expect(invasionCardDrop(0.9, 0.02, 3)).toBe('assault');
    expect(
      INVASION_CARDS.map((_, i) =>
        invasionCardDrop(0.4, (i + 0.5) / INVASION_CARDS.length, 4),
      ),
    ).toEqual(INVASION_CARDS);
  });

  it('大王波一次结算同境界普通 S 级除祟资源', () => {
    const realm = '筑基';
    const seed = 19;
    const planned = planInvasionReward(realm, seed, 'S');
    const { spiritStones, insight, plans } = planBaixiaoClearRewards(
      realm,
      20,
      seed,
    );
    expect(planned).toMatchObject({ spiritStones, insight, plans });
    expect(planned.cultivationExp).toBe(
      exorcismGradeExperience('S', {
        mapRealm: realm,
        playerRealm: realm,
        difficultyTier: 'normal',
      }),
    );

    expect([0, 1, 2, 3, 4, 6, 29, 30].map(invasionRewardThrough)).toEqual([
      0, 0, 0, 3, 3, 6, 27, 30,
    ]);
  });

  it('首领道具按 B、A、A、S 分档，之后的首领沿用 S', () => {
    const realm = '筑基';
    const seed = 19;
    const groups = [
      [3, 'B', 18],
      [6, 'A', 19],
      [9, 'A', 19],
      [12, 'S', 20],
      [15, 'S', 20],
      [30, 'S', 20],
    ] as const;
    for (const [wave, grade, correct] of groups) {
      expect(invasionBossRewardGrade(wave)).toBe(grade);
      expect(planInvasionReward(realm, seed, grade).plans).toEqual(
        planBaixiaoClearRewards(realm, correct, seed).plans,
      );
    }
    for (const wave of [0, 1, 4, 5, 19, 20]) {
      expect(invasionBossRewardGrade(wave)).toBeNull();
    }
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
