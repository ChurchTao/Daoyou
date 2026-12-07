import { createBattle } from '@daoyou/combat-core/session';
import { SeededRng } from '@daoyou/combat-core/rng';
import { BEAST_SKILLS } from '@daoyou/game-content/beasts';
import type { Command, CreateBattleInput, LineupUnit, StatusDef } from '@daoyou/combat-core/types';
import { XIAOYUE_V6_DEFINITION, XIAOYUE_SKILL_ID } from '@daoyou/game-content/sects/xiaoyue';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

const definition = structuredClone(XIAOYUE_V6_DEFINITION);
for (const path of definition.paths) path.requiresConnectedNodes = false;
const lionSoul = 'xiaoyue.status.lion_soul';
const partnerMark = 'xiaoyue.status.best_partner_mark';
const partnerPet = 'xiaoyue.status.best_partner_pet';
const groupSpell = 'beast.thunderstorm';
const spellRepeat = 'beast.spell-combo';
const fixedAttack = 'beast.wind-strike';

function setup(pathId = 'xiaoyue.path.bond', nodes: string[] = [], withPet = true, extraStatuses: StatusDef[] = [], petSpellHitChance?: () => number, options: { reflection?: boolean } = {}) {
  const progress = createEmptySectCombatProgressV6('xiaoyue', pathId,
    Object.fromEntries(definition.methods.map(method => [method.id, 180])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(loadout => loadout.pathId === pathId)!.nodeIds = nodes.map(node => `xiaoyue.node.${pathId.endsWith('bond') ? 'bond' : 'blood'}.${node}`);
  const result = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const content = result.projection;
  const units: LineupUnit[] = [
    { id: 's', name: '啸岳', side: 0, kind: 'player', level: 180,
      attrs: { hp: 10000, maxHp: 10000, mp: 10000, maxMp: 10000, speed: 1000, physicalAtk: 1000, physicalDef: 100 },
      tags: content.unitTags, skills: content.activeSkillIds, passives: content.passiveSkillIds,
      skillLevels: content.skillLevels, skillOverrides: content.skillOverrides },
    { id: 'ally', name: '队友', side: 0, kind: 'player', attrs: { hp: 10000, maxHp: 10000, speed: 100 } },
    { id: 'ownPet', name: '本宠', side: 0, kind: 'pet', ownerId: 's', benched: !withPet,
      ...(petSpellHitChance ? { level: 180, skills: [groupSpell, fixedAttack], passives: [spellRepeat] } : {}),
      attrs: { hp: 10000, maxHp: 10000, speed: 500, physicalAtk: 500, physicalDef: 100, magicDef: 100,
        ...(petSpellHitChance ? { mp: 1000, maxMp: 1000, magicAtk: 500 } : {}) } },
    { id: 'reserve', name: '替补', side: 0, kind: 'pet', ownerId: 's', benched: true,
      attrs: { hp: 10000, maxHp: 10000, speed: 450, physicalAtk: 500, physicalDef: 100, magicDef: 100 } },
    { id: 'allyPet', name: '队友宠', side: 0, kind: 'pet', ownerId: 'ally',
      attrs: { hp: 10000, maxHp: 10000, speed: 400, physicalAtk: 500, physicalDef: 100, magicDef: 100 } },
    { id: 't0', name: '敌人', side: 1, kind: 'player',
      passives: options.reflection ? ['beast.advanced-reflection'] : [],
      attrs: { hp: 100000, maxHp: 100000, speed: 50, physicalAtk: 100, physicalDef: 100 } },
    { id: 'guard', name: '护卫', side: 1, kind: 'player',
      attrs: { hp: 100000, maxHp: 100000, speed: 40, physicalAtk: 100, physicalDef: 100 } },
    { id: 'enemyPet', name: '敌宠', side: 1, kind: 'pet', ownerId: 't0',
      attrs: { hp: 100000, maxHp: 100000, speed: 30, physicalAtk: 100, physicalDef: 100 } },
    { id: 'guardPet', name: '护卫宠', side: 1, kind: 'pet', ownerId: 'guard',
      attrs: { hp: 100000, maxHp: 100000, speed: 20, physicalAtk: 100, physicalDef: 100 } },
  ];
  const input: CreateBattleInput = {
    seed: 43,
    versions,
    ruleset: { ...createDaoyouRuleset({ formulas: {
      physicalHitChance: () => 1, sealHitChance: () => 1,
      ...(petSpellHitChance ? { spellHitChance: petSpellHitChance } : {}),
      fluctuationMin: 1, fluctuationMax: 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    } }), deferredPlayerCommands: true },
    skills: [...(petSpellHitChance ? [...content.skills, ...BEAST_SKILLS.filter(skill =>
      [groupSpell, fixedAttack, spellRepeat].includes(skill.id)).map(skill =>
      skill.id === spellRepeat ? { ...skill, innate: { spellRepeat: { chance: 1, factor: 0.5 } } } : skill)] : content.skills),
      ...BEAST_SKILLS.filter(skill => options.reflection && skill.id === 'beast.advanced-reflection')],
    statusDefs: [...content.statusDefs, ...extraStatuses],
    units,
  };
  return createBattle(input);
}

type Battle = ReturnType<typeof setup>;
const setupSpellPet = (nodes: string[] = [], spellHitChance = () => 1) => setup('xiaoyue.path.bond', nodes, true, [], spellHitChance);
const cast = (skillId: string, targets = ['t0']): Command => ({ type: 'skill', skillId, targets });
function round(battle: Battle, commands: Record<string, Command> = {}) {
  for (const unit of battle.state.units) {
    if (unit.flags.dead || unit.flags.downed || unit.flags.benched) continue;
    battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
  }
  battle.lockAndResolve();
}
const hits = (battle: Battle, sourceId: string) => battle.log()
  .filter(event => event.type === 'damage')
  .filter(event => event.sourceId === sourceId);

afterEach(() => vi.restoreAllMocks());

describe('啸岳岭同契与真实灵兽', () => {
  it('狮魂只给本宠，收回时清除，替补换入不继承', () => {
    const battle = setup();
    round(battle, { s: cast(XIAOYUE_SKILL_ID.Transform, ['s']) });
    round(battle, { s: cast(XIAOYUE_SKILL_ID.LionStrike) });
    expect(battle.unit('t0').attrs.hp).toBeGreaterThan(0);
    expect(battle.unit('ownPet').statuses.some(status => status.id === lionSoul)).toBe(true);
    expect(battle.unit('allyPet').statuses.some(status => status.id === lionSoul)).toBe(false);
    round(battle, { s: { type: 'summon', petId: 'reserve' } });
    expect(battle.unit('ownPet').flags.benched).toBe(true);
    expect(battle.unit('ownPet').statuses.some(status => status.id === lionSoul)).toBe(false);
    expect(battle.unit('reserve').statuses.some(status => status.id === lionSoul)).toBe(false);
  });

  it('狮搏命中护盾或敌宠也赋予狮魂；被拦截或无在场本宠时没有狮魂', () => {
    const shielded = setup();
    const petTarget = setup();
    const guard = { id: 'hostile-guard', kind: 'hostile-guard', name: '拦截', interceptHostileAction: true };
    const intercepted = setup('xiaoyue.path.bond', [], true, [guard]);
    const noPet = setup('xiaoyue.path.bond', [], false);
    for (const battle of [shielded, petTarget, intercepted, noPet])
      round(battle, { s: cast(XIAOYUE_SKILL_ID.Transform, ['s']) });
    shielded.unit('t0').barriers.push({ id: 'test.shield', kind: 'shield', name: '护盾', current: 100000,
      remainingRounds: 3, appliedRound: shielded.state.round, sourceId: 't0' });
    round(shielded, { s: cast(XIAOYUE_SKILL_ID.LionStrike) });
    round(petTarget, { s: cast(XIAOYUE_SKILL_ID.LionStrike, ['enemyPet']) });
    intercepted.applyStatus('t0', guard.id, 1, 't0');
    round(intercepted, { s: cast(XIAOYUE_SKILL_ID.LionStrike) });
    round(noPet, { s: cast(XIAOYUE_SKILL_ID.LionStrike) });
    expect(shielded.unit('t0').attrs.hp).toBe(100000);
    for (const battle of [shielded, petTarget])
      expect(battle.unit('ownPet').statuses.some(status => status.id === lionSoul)).toBe(true);
    for (const battle of [intercepted, noPet])
      expect(battle.log().some(event => event.type === 'statusApplied' && event.statusId === lionSoul)).toBe(false);
  });

  it('主人狮搏被反震击倒时不给狮魂，队友同名狮搏也不能替本人触发', () => {
    vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(probability => probability >= 0.3);
    const reflected = setup('xiaoyue.path.bond', [], true, [], undefined, { reflection: true });
    round(reflected, { s: cast(XIAOYUE_SKILL_ID.Transform, ['s']) });
    reflected.unit('s').attrs.hp = 1;
    round(reflected, { s: cast(XIAOYUE_SKILL_ID.LionStrike) });
    expect(reflected.unit('s').flags.downed).toBe(true);
    expect(reflected.unit('ownPet').statuses.some(status => status.id === lionSoul)).toBe(false);

    const ally = setup();
    ally.unit('ally').skills.push(XIAOYUE_SKILL_ID.LionStrike);
    ally.applyStatus('ally', 'xiaoyue.status.transform', 4, 'ally');
    round(ally, { ally: cast(XIAOYUE_SKILL_ID.LionStrike) });
    expect(hits(ally, 'ally')).toHaveLength(1);
    expect(ally.unit('ownPet').statuses.some(status => status.id === lionSoul)).toBe(false);
    expect(ally.unit('allyPet').statuses.some(status => status.id === lionSoul)).toBe(false);
  });

  it('狮魂只增强群法的首个命中，不强化其他目标或法连', () => {
    vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(probability => probability >= 1);
    const baseline = setupSpellPet();
    const enhanced = setupSpellPet();
    enhanced.applyStatus('ownPet', lionSoul, 99, 's');
    for (const battle of [baseline, enhanced]) round(battle, { ownPet: cast(groupSpell) });

    const baselineHits = hits(baseline, 'ownPet');
    expect(baselineHits.map(hit => hit.targetId)).toEqual(['t0', 'guard', 'enemyPet', 't0', 'guard', 'enemyPet']);
    expect(hits(enhanced, 'ownPet').map(hit => [hit.targetId, hit.amount])).toEqual(
      baselineHits.map((hit, index) => [hit.targetId, index === 0 ? Math.floor(hit.amount * 1.08) : hit.amount]),
    );
    expect(enhanced.unit('ownPet').statuses.some(status => status.id === lionSoul)).toBe(false);
  });

  it('最佳搭档只合并主人和本宠的正常行动，标记目标的两次攻击都在保护前结算', () => {
    vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(probability => probability >= 1);
    const battle = setup('xiaoyue.path.bond', ['7.2']);
    expect(battle.queryCommands('s').skills.find(skill => skill.skillId === XIAOYUE_SKILL_ID.BestPartners)?.cooldownRemaining).toBe(4);
    round(battle, { s: cast(XIAOYUE_SKILL_ID.Transform, ['s']) });
    battle.unit('s').cooldowns![XIAOYUE_SKILL_ID.BestPartners] = 0;
    round(battle, {
      s: cast(XIAOYUE_SKILL_ID.BestPartners),
      ownPet: { type: 'attack', target: 't0' },
      guard: { type: 'protect', target: 't0' },
    });
    expect(hits(battle, 's')).toHaveLength(1);
    expect(hits(battle, 'ownPet')).toHaveLength(1);
    expect(hits(battle, 's')[0]).toMatchObject({ targetId: 't0' });
    expect(hits(battle, 'ownPet')[0]).toMatchObject({ targetId: 't0' });
    expect(battle.unit('s').attrs.mp).toBe(10000 - 60 - 80);
    expect(battle.unit('guard').attrs.hp).toBe(100000);
    expect(battle.log().filter(event => event.type === 'protectTrigger')).toHaveLength(0);
  });

  it('本宠击倒标记目标后消耗旧狮魂并获得新狮魂', () => {
    for (const [_kind, command, expectedHits] of [
      ['物理', { type: 'attack', target: 't0' }, 1],
      ['法术', cast(groupSpell), 5],
    ] as const) {
      vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(
        (probability) => probability >= 1,
      );
      const battle = setupSpellPet(['7.2']);
      battle.applyStatus('t0', partnerMark, 2, 's');
      battle.applyStatus('ownPet', partnerPet, 2, 's');
      battle.applyStatus('ownPet', lionSoul, 99, 's');
      battle.unit('t0').attrs.hp = 1;
      const logStart = battle.log().length;
      round(battle, { ownPet: command });

      expect(battle.unit('t0').flags.downed).toBe(true);
      expect(hits(battle, 'ownPet')).toHaveLength(expectedHits);
      const events = battle.log().slice(logStart);
      const soulEvents = events.filter(
        (event) => 'statusId' in event && event.statusId === lionSoul,
      );
      expect(soulEvents.map((event) => event.type)).toEqual([
        'statusRemoved',
        'statusApplied',
      ]);
      expect(events.indexOf(soulEvents[1])).toBeGreaterThan(
        events.findLastIndex(
          (event) => event.type === 'damage' && event.sourceId === 'ownPet',
        ),
      );
      expect(
        battle.unit('ownPet').statuses.some((status) => status.id === lionSoul),
      ).toBe(true);

      round(battle, { ownPet: { type: 'attack', target: 'guard' } });
      expect(
        battle.unit('ownPet').statuses.some((status) => status.id === lionSoul),
      ).toBe(false);
    }
  });

  it('最佳搭档在无本宠时不可施放；出手前本宠倒地不扣 500 法力', () => {
    const noPet = setup('xiaoyue.path.bond', ['7.2'], false);
    round(noPet, { s: cast(XIAOYUE_SKILL_ID.Transform, ['s']) });
    noPet.unit('s').cooldowns![XIAOYUE_SKILL_ID.BestPartners] = 0;
    expect(noPet.queryCommands('s').skills.find(skill => skill.skillId === XIAOYUE_SKILL_ID.BestPartners)?.executionReasons)
      .toContain('skill-condition');

    const battle = setup('xiaoyue.path.bond', ['7.2']);
    round(battle, { s: cast(XIAOYUE_SKILL_ID.Transform, ['s']) });
    battle.unit('s').cooldowns![XIAOYUE_SKILL_ID.BestPartners] = 0;
    battle.unit('t0').attrs.speed = 2000;
    battle.unit('ownPet').attrs.hp = 1;
    const beforeMp = battle.unit('s').attrs.mp;
    round(battle, {
      s: cast(XIAOYUE_SKILL_ID.BestPartners),
      t0: { type: 'attack', target: 'ownPet' },
    });
    expect(battle.unit('ownPet').flags.dead).toBe(true);
    expect(battle.unit('s').attrs.mp).toBe(beforeMp);
    expect(hits(battle, 's')).toHaveLength(0);
  });

  it('救主只在本宠足额且无禁复活时精确支付气血，每场不重复触发', () => {
    vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(probability => probability >= 0.5);
    const battle = setup('xiaoyue.path.bond', ['6.3']);
    battle.unit('s').attrs.hp = 0;
    battle.unit('s').flags.downed = true;
    battle.unit('ownPet').attrs.hp = 3001;
    round(battle);
    expect(battle.unit('s').flags.downed).toBe(false);
    expect(battle.unit('s').attrs.hp).toBe(1000);
    expect(battle.unit('ownPet').attrs.hp).toBe(1);
    expect(battle.log().filter(event => event.type === 'hpCost')).toHaveLength(1);
    battle.unit('s').attrs.hp = 0;
    battle.unit('s').flags.downed = true;
    round(battle);
    expect(battle.unit('s').flags.downed).toBe(true);
    expect(battle.log().filter(event => event.type === 'hpCost')).toHaveLength(1);

    const blocked = setup('xiaoyue.path.bond', ['6.3'], true,
      [{ id: 'test.revive-block', name: '禁复活', kind: 'test.revive-block', blocksRevive: true, persistWhenDowned: true }]);
    blocked.applyStatus('s', 'test.revive-block', 3);
    blocked.unit('s').attrs.hp = 0;
    blocked.unit('s').flags.downed = true;
    blocked.unit('ownPet').attrs.hp = 3001;
    round(blocked);
    expect(blocked.unit('s').flags.downed).toBe(true);
    expect(blocked.unit('ownPet').attrs.hp).toBe(3001);
  });
});
