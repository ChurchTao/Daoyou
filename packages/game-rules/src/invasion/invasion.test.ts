import { evalExpr } from '@daoyou/combat-core/expr';
import type { LineupUnit } from '@daoyou/combat-core/types';
import { effectiveSpeed } from '@daoyou/combat-core/units';
import {
  INVASION_CARD_SKILLS,
  INVASION_CARD_STATUSES,
  INVASION_ENEMY_REVISION,
  invasionEnemyCatalog,
} from '@daoyou/game-content/invasion';
import { ENEMY_TRAINING_STATS } from '@daoyou/game-domain/combat/enemies';
import { INVASION_CARDS } from '@daoyou/game-domain/invasion';
import { describe, expect, it } from 'vitest';
import { planBaixiaoClearRewards } from '../baixiao/meet.js';
import { arenaBattle } from '../combat/arena.js';
import { chooseEnemyCommand } from '../combat/enemies/commands.js';
import { generateEnemy } from '../combat/enemies/generator.js';
import { compileExorcismEncounter } from '../dungeon/exorcism/encounter.js';
import { exorcismGradeExperience } from '../dungeon/exorcism/rewards.js';
import { huntEnemyAttrs } from '../hunts/balance.js';
import { invasionAttackMultiplier, invasionHpMultiplier } from './encounter.js';
import {
  compileInvasionEncounter,
  invasionBossRewardGrade,
  invasionBossWave,
  invasionCardDrop,
  invasionDifficulty,
  invasionFirstClear,
  invasionFormation,
  invasionNextWave,
  invasionRewardThrough,
  invasionWaveName,
  invasionWeek,
  planInvasionReward,
} from './index.js';

const PREVIOUS_REVISION = 'invasion-enemies.v2';

function invasionEnemies(
  realm: Parameters<typeof compileInvasionEncounter>[0],
  wave: number,
  formation: number,
) {
  return compileInvasionEncounter(realm, wave, 1, {
    legacyFormation: formation,
    revision: PREVIOUS_REVISION,
  }).units;
}

describe('古魔入侵', () => {
  it('新版独立生成同一模板的身份与变体，保留技能档及面板特色', () => {
    const { catalog } = invasionEnemyCatalog(INVASION_ENEMY_REVISION);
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
    expect(ordinary.unit.name).toBe('高速·封咒魔卒');
    expect(leader.unit.name).toBe('厚血·封咒魔卒');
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
    const bounds = [
      [1, 1, 0],
      [6, 1, 0],
      [7, 2, 0],
      [15, 2, 0],
      [16, 3, 2],
      [30, 3, 2],
      [31, 3, 2],
    ] as const;
    for (const [wave, elites, bursts] of bounds) {
      const distinct = new Set<string>();
      for (let seed = 1; seed <= 24; seed++) {
        const encounter = compileInvasionEncounter('金丹', wave, seed);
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
        expect(withTag('burst')).toBeLessThanOrEqual(bursts);
        expect(withTag('control')).toBeLessThanOrEqual(1);
        expect(withTag('healing')).toBeLessThanOrEqual(wave < 16 ? 1 : 2);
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
      expect(distinct.size).toBeGreaterThan(18);
    }
    const w1 = compileInvasionEncounter('金丹', 1, 7);
    for (const week of ['2026-11-30', '2026-12-07', '2026-12-14'])
      expect(
        compileInvasionEncounter('金丹', 1, 7, {
          week,
          revision: INVASION_ENEMY_REVISION,
        }),
      ).toEqual(w1);
    expect(w1).toMatchObject({
      waveScale: { hp: 1, attack: 1, speed: 1, defense: 1 },
    });
    for (const wave of [30, 31, 60])
      expect(compileInvasionEncounter('金丹', wave, 7)).toMatchObject({
        waveScale: { hp: 6, attack: 4, speed: 1.24, defense: 1.26 },
      });
    const w30 = compileInvasionEncounter('金丹', 30, 7);
    const main = w30.units[0];
    const source = w30.sources[main.id];
    if (source.kind !== 'template') throw new Error('主怪应来自模板');
    const { catalog } = invasionEnemyCatalog(INVASION_ENEMY_REVISION);
    const base = generateEnemy(catalog, {
      templateId: source.id,
      rank: source.rank,
      variantId: source.variantId,
      level: 50,
      seed: 7,
      unitId: main.id,
      spawnKey: source.spawnKey,
      side: 1,
      slot: 0,
      explain: true,
    });
    const panel = base.statsTrace!.sampled;
    expect(main.attrs.maxHp).toBe(Math.round(panel.maxHp! * 6));
    expect(main.attrs.physicalAtk).toBe(
      Math.round(430 + (panel.physicalAtk! - 430) * 4),
    );
    expect(main.attrs.magicAtk).toBe(
      Math.round(510 + (panel.magicAtk! - 510) * 4),
    );
    expect(main.attrs.speed).toBe(Math.round(panel.speed! * 1.24));
    expect(main.attrs.physicalDef).toBe(Math.round(panel.physicalDef! * 1.26));
    expect(main.attrs.magicDef).toBe(Math.round(panel.magicDef! * 1.26));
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

  it('同组三波依次使用先锋、头目和大王，旧版按期次恢复编排', () => {
    for (const week of ['2026-11-23', '2026-11-30', '2026-12-07']) {
      for (const first of [1, 4, 7, 13, 19, 28, 31]) {
        const waves = [first, first + 1, first + 2];
        const formation = invasionFormation(week, first);
        expect(waves.map((wave) => invasionFormation(week, wave))).toEqual([
          formation,
          formation,
          formation,
        ]);
        expect(waves.map((wave) => invasionWaveName(wave))).toEqual([
          '先锋',
          '头目',
          '大王',
        ]);
        expect(waves.map((wave) => invasionBossWave(wave))).toEqual([
          false,
          false,
          true,
        ]);
        for (const wave of waves) {
          const units = invasionEnemies('金丹', wave, formation);
          expect(units).toHaveLength(8);
          expect(
            compileInvasionEncounter('金丹', wave, 1, {
              week,
              revision: PREVIOUS_REVISION,
            }).units,
          ).toEqual(units);
        }
      }
    }
  });

  it('气血按单怪增长，增减其他怪的气血不会摊给喽啰', () => {
    const roster = invasionEnemies('筑基', 1, 0);
    const mixed = invasionEnemies('筑基', 1, 2);
    expect(mixed[4].attrs.hp).toBeGreaterThan(roster[4].attrs.hp);
    expect(mixed[7].attrs.hp).toBe(roster[7].attrs.hp);
    expect(mixed.reduce((sum, unit) => sum + unit.attrs.hp, 0)).toBeGreaterThan(
      roster.reduce((sum, unit) => sum + unit.attrs.hp, 0),
    );
    const [source] = compileExorcismEncounter({
      realm: '筑基',
      tier: 'normal',
      stage: 1,
      bossId: 'withered_vine',
      lineageId: 'demonic',
    }).units;
    expect(roster[7].attrs.hp).toBe(source.attrs.hp);
    expect(roster[0].attrs.hp).toBe(Math.round((source.attrs.hp * 4) / 3));
    // 法系精英的物攻沿用底板，法攻应用对应特色。
    expect(roster[4].attrs).toMatchObject({
      physicalAtk: source.attrs.physicalAtk,
      magicAtk: Math.round((source.attrs.magicAtk ?? 0) * 1.08),
      hp: Math.round(source.attrs.hp * 1.2),
    });
    expect(invasionEnemies('筑基', 4, 0)[7].attrs.hp).toBe(
      Math.round(source.attrs.hp * 1.24),
    );
    expect(invasionHpMultiplier(6)).toBe(1.4);
    expect(invasionHpMultiplier(30)).toBeCloseTo(3.32);
    expect(invasionAttackMultiplier(30)).toBeCloseTo(1.08 ** 29);
  });

  it('金丹以上用固定讨伐精英面板定标第六波的单怪成长', () => {
    const elite = huntEnemyAttrs(50, 'elite', 3);
    const sixth = invasionEnemies('金丹', 6, 2);
    const first = invasionEnemies('金丹', 1, 2);
    const later = invasionEnemies('金丹', 33, 2);
    expect(sixth[4].attrs).toMatchObject({
      physicalAtk: Math.round(430 + (elite.physicalAtk - 430) * 1.15),
      magicAtk: Math.round((510 + (elite.magicAtk! - 510) * 1.15) * 1.08),
      physicalDef: elite.physicalDef,
      magicDef: elite.magicDef,
      sealResist: elite.sealResist,
    });
    expect(sixth[7].attrs.hp).toBe(Math.round(elite.hp * 0.6));
    expect(sixth[7].attrs.hp / first[7].attrs.hp).toBeCloseTo(1.4, 3);
    expect(later[7].attrs.hp / first[7].attrs.hp).toBeCloseTo(3.56, 3);
  });

  it('主怪与随从共用面板特色倍率，攻防方向分别计算', () => {
    const reference = huntEnemyAttrs(50, 'elite', 3);
    const first = compileInvasionEncounter('金丹', 1, 1, {
      legacyFormation: 2,
      revision: PREVIOUS_REVISION,
    });
    expect(first.units[0].attrs).toMatchObject({
      physicalDef: reference.physicalDef,
      magicDef: Math.round(reference.magicDef * 1.3),
    });
    expect(first.units[2].attrs).toMatchObject({
      physicalDef: Math.round(reference.physicalDef * 1.3),
      magicDef: reference.magicDef,
    });
    expect(first.sources[first.units[0].id]).toMatchObject({
      traits: ['physical-striker', 'physical-training', 'spell-resistant'],
    });
    const second = compileInvasionEncounter('金丹', 2, 1, {
      legacyFormation: 2,
      revision: PREVIOUS_REVISION,
    });
    expect(second.units[0].attrs).toMatchObject({
      physicalDef: Math.round(reference.physicalDef * 1.2),
      magicDef: Math.round(reference.magicDef * 1.2),
      speed: Math.round(reference.speed * 1.2),
    });
    expect(second.units[3].attrs.physicalAtk).toBe(
      Math.round(
        (430 + ((reference.physicalAtk - 430) * 1.15) / 1.08 ** 4) * 1.16,
      ),
    );
    expect(second.units[3].attrs.magicAtk).toBe(
      Math.round(510 + ((reference.magicAtk! - 510) * 1.15) / 1.08 ** 4),
    );
    expect(first.skills.filter(({ id }) => id.includes('.ward.'))).toEqual([]);
  });

  it('新版按站位与专精生成修炼，旧内容版本保留原修炼底板', () => {
    const current = compileInvasionEncounter('金丹', 1, 1, {
      legacyFormation: 2,
      revision: PREVIOUS_REVISION,
      explain: true,
    });
    const legacy = compileInvasionEncounter('金丹', 1, 1, {
      legacyFormation: 2,
      revision: 'invasion-enemies.v1',
    });
    expect(current.units.map(({ attrs }) => attrs.defenseCultivate)).toEqual([
      17, 16, 16, 15, 15, 13, 13, 13,
    ]);
    expect(current.units[0].attrs).toMatchObject({
      attackCultivate: 18,
      spellCultivate: 15,
    });
    expect(current.units[7].attrs).toMatchObject({
      attackCultivate: 12,
      spellCultivate: 15,
    });
    expect(current.statsTraces?.[current.units[0].id]?.training).toMatchObject({
      profile: 'leader',
      baseline: 15,
      offset: 0,
    });
    expect(legacy.statsTraces).toBeUndefined();
    for (const { attrs, slot } of legacy.units) {
      for (const stat of ENEMY_TRAINING_STATS) expect(attrs[stat]).toBe(15);
      for (const [stat, value] of Object.entries(attrs)) {
        const key = stat as keyof typeof attrs;
        if (ENEMY_TRAINING_STATS.some((training) => training === key)) continue;
        expect(current.units[slot!].attrs[key]).toBe(value);
      }
    }
  });

  it('防御特色改变对应伤害结算', () => {
    const encounter = compileInvasionEncounter('金丹', 1, 1, {
      legacyFormation: 2,
      revision: PREVIOUS_REVISION,
    });
    const damage = (channel: 'physical' | 'spell', boosted: boolean) => {
      const target = encounter.units[channel === 'physical' ? 2 : 0];
      const reference = huntEnemyAttrs(50, 'elite', 3);
      const battle = arenaBattle({
        seed: 5,
        skills: encounter.skills,
        statusDefs: encounter.statusDefs,
        units: [
          {
            ...target,
            side: 0,
            slot: 0,
            id: 'attacker',
            kind: 'player',
            attrs: {
              ...target.attrs,
              hit: 10_000,
              physicalAtk: 750,
              magicAtk: 750,
            },
            skills: ['hunt.bolt'],
            passives: [],
          },
          boosted
            ? target
            : {
                ...target,
                attrs: {
                  ...target.attrs,
                  physicalDef: reference.physicalDef,
                  magicDef: reference.magicDef,
                },
              },
        ],
      });
      battle.submit(target.id, { type: 'defend' });
      battle.submit(
        'attacker',
        channel === 'physical'
          ? { type: 'attack', target: target.id }
          : { type: 'skill', skillId: 'hunt.bolt', targets: [target.id] },
      );
      battle.lockAndResolve();
      const hit = battle
        .log()
        .find(
          (event) => event.type === 'damage' && event.targetId === target.id,
        );
      if (hit?.type !== 'damage') throw new Error('预期伤害命中');
      return hit.amount;
    };
    expect(damage('physical', true)).toBeLessThan(damage('physical', false));
    expect(damage('spell', true)).toBeLessThan(damage('spell', false));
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
    const encounter = compileInvasionEncounter('金丹', 2, 1, {
      legacyFormation: 1,
      revision: PREVIOUS_REVISION,
    });
    const [sealer] = encounter.units;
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
      skills: encounter.skills,
      statusDefs: encounter.statusDefs,
    });
    const enemy = sealer.id!;
    const npc = () =>
      chooseEnemyCommand(
        battle.state,
        battle.unit(enemy),
        encounter.plans[enemy],
        battle.queryCommands(enemy),
      )!;
    const group = 'enemy.triple-seal';
    const isSealed = (id: string) =>
      battle.state.units
        .find((u) => u.id === id)!
        .statuses.some((s) => s.id === 'enemy.seal');
    expect(npc()).toEqual({
      type: 'skill',
      skillId: group,
      targets: ['clear', 'ally', 'pet'],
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
      skills: [{ ready: false }],
    });
    expect(
      battle.queryCommands(enemy).skills.find((s) => s.skillId === group)
        ?.cooldownRemaining,
    ).toBe(2);
    expect(npc()).toEqual({
      type: 'skill',
      skillId: 'enemy.seal',
      targets: ['clear'],
    });
    battle.submit(enemy, npc());
    battle.lockAndResolve();
    expect(isSealed('clear')).toBe(true);
    expect(isSealed('ally')).toBe(false);
    battle.submit(enemy, { type: 'defend' });
    battle.lockAndResolve();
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
    const [mob] = invasionEnemies('金丹', 2, 1);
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
