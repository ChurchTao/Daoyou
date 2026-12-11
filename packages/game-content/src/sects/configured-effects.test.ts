import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { isInvokableAttackSkill } from '@daoyou/combat-core';
import { createBattle } from '@daoyou/combat-core/session';
import type { Ruleset } from '@daoyou/combat-core/types';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { expect, it, vi } from 'vitest';
import { COMBAT_V6_SECT_DEFINITIONS } from './registry.js';

const fixture = vi.hoisted(() => {
  const sectors = ['bailu', 'daleiyin', 'jiujie', 'lingxiao', 'tianyan', 'wanqiao', 'wuxiang', 'xiaoyue', 'youdu'] as const;
  const skillId = (sect: string) => `${sect}.skill.practice_spell`;
  const passiveId = (sect: string) => `${sect}.passive.practice_finish`;
  const statusId = (sect: string) => `${sect}.status.practice_seal`;
  const healingId = (sect: string) => `${sect}.status.practice_heal`;

  async function combat(importOriginal: () => Promise<unknown>, sect: string) {
    const { default: raw } = await importOriginal() as {
      default: { baseSkillIds?: string[]; skills: unknown[]; statuses: unknown[] };
    };
    const skill = {
      id: skillId(sect), school: sect, name: '试式', description: '按抽样扩充法术目标，法术命中组结束后为伤员治疗和施盾。',
      costMp: 1, countsAsAttack: false, tags: ['spell'], targeting: { side: 'enemy' },
      effects: [{
        type: 'chooseEffects', choices: [
          { when: { invokedSkill: true }, effects: [{ type: 'strike', kind: 'fixed', power: 10 }] },
          { when: { invokedSkill: false }, effects: [{ type: 'strike', kind: 'fixed', targetHpFraction: { basis: 'max', ratio: 0.05 },
            afterStrike: [{ type: 'applyStatus', statusId: statusId(sect), duration: 2, afterApplied: [
              { type: 'modifyFact', scope: 'action', key: 'practice_seal', value: 1 },
            ] }] }] },
          { effects: [{ type: 'strike', kind: 'fixed', power: 100 }] },
        ],
      }, {
        type: 'sampleCount', trials: 2, chance: 1, snapshots: { power: 5 },
        effects: [{
          type: 'strike', kind: 'spell', power: 'sampleValue.power', expandTargets: { count: 'sampleCount' },
          beforeImpact: { changes: [{
            selection: { match: { categories: ['buff'], dispellable: true, temporary: true, excludeClasses: ['art'] }, order: 'longest', maxCount: 1 },
            change: { operation: 'remove', matchReplacement: true }, report: true,
          }] },
          beforeAttack: [{ type: 'emitMechanic', mechanicId: `${sect}.mechanic.practice`, name: '试式起手' }],
          afterStrike: [{ type: 'splashDamage', kind: 'spell', power: '1 + strikeOverkill', when: { targetSlot: 'primary' } }],
          afterAttempt: [{ type: 'emitMechanic', mechanicId: `${sect}.mechanic.practice_complete`, name: '试式收势',
            when: { expression: 'attackHitCount == 2' } }],
          afterAttack: [{
            type: 'withTargets', select: { side: 'ally', mode: 'lowestHp', count: 1, recoveryTarget: 'injured' },
            additional: { side: 'ally', mode: 'lowestHp', count: 1, recoveryTarget: 'injured' },
            snapshots: { startingHp: 'target.hp' },
            effects: [
              { type: 'heal', power: 75, includeHealPower: false },
              { type: 'applyBarrier', id: `${sect}.barrier.practice`, kind: `${sect}.barrier.practice`, name: '试盾',
                power: 'targetGroupValue.startingHp / 4', duration: 2, damageKinds: ['physical', 'spell'] },
              { type: 'applyStatus', statusId: healingId(sect), duration: 2,
                applicationLevel: 'if(targetGroupIndex == 0, 40, 20)' },
            ],
          }],
        }],
      }, {
        type: 'withTargets',
        when: { expression: 'actionFact.practice_seal' },
        select: { side: 'enemy', mode: 'all', count: 1, rankBy: 'target.hp' },
        excludeInherited: true,
        effects: [{
          type: 'changeStatuses', guard: 'group', fallbackSelf: true,
          selection: { match: { categories: ['buff'], dispellable: true }, order: 'category' },
          change: { operation: 'remove', matchReplacement: true, chance: 0, chanceByClass: { art: '1' } },
          afterStatusGroup: [{
            type: 'emitMechanic', mechanicId: `${sect}.mechanic.practice_dispel`, name: '试式驱散',
            when: { expression: '(changedStatusCount == 1) * (targetChangedStatusCount == 1)' },
          }],
        }],
      }],
    };
    const status = {
      id: statusId(sect), kind: statusId(sect), school: sect, name: '试印',
      description: '新盾减量。', category: 'debuff', reduceNewBarrier: { percent: 10, consume: true },
    };
    return { default: {
      ...raw,
      ...(raw.baseSkillIds ? { baseSkillIds: [...raw.baseSkillIds, skill.id] } : {}),
      skills: [...raw.skills, skill],
      statuses: [...raw.statuses, status, {
        id: healingId(sect), kind: healingId(sect), school: sect, name: '试息', description: '在回合结束后治疗。',
        category: 'buff', dispelClass: 'art', periodicHeal: { power: 'skillLevel' },
      }],
    } };
  }

  async function paths(importOriginal: () => Promise<unknown>, sect: string) {
    const { default: source } = await importOriginal() as {
      default: { passives: unknown[]; paths: { nodes: { passives?: string[] }[] }[] };
    };
    const raw = structuredClone(source);
    raw.passives.push({
      id: passiveId(sect), name: '试脉', description: '灵兽协防，轮末给自己施加试印。',
      ...(sect === 'daleiyin' ? { kind: 'passive' } : {}),
      resultModifiers: [{ phase: 'strike', holder: 'source', factor: 1.20, when: { expression: 'targetIsNpc' } }],
      ownedPetProtection: { chance: 1, branchId: `${sect}.practice_protect`, roundFactKey: 'practice:protect' },
      hooks: [{
        on: 'onRoundEnd', aim: 'self',
        effects: [{ type: 'applyStatus', statusId: statusId(sect), duration: 2 }],
      }],
    });
    (raw.paths[0].nodes[0].passives ??= []).push(passiveId(sect));
    return { default: raw };
  }

  async function learning(importOriginal: () => Promise<unknown>) {
    const { default: source } = await importOriginal() as {
      default: { skills: Record<string, { sourceMethodId: string; unlockMethodLevel: number }> };
    };
    const raw = structuredClone(source);
    for (const sect of sectors) {
      const method = Object.values(source.skills).find(entry => entry.sourceMethodId.startsWith(sect + '.'))!;
      raw.skills[skillId(sect)] = { ...method, unlockMethodLevel: 1 };
      raw.skills[passiveId(sect)] = { ...method, unlockMethodLevel: 0 };
    }
    return { default: raw };
  }

  return { combat, paths, learning, sectors, skillId, passiveId, statusId, healingId };
});

vi.mock('./data/skill-learning.json', fixture.learning);
vi.mock('./data/bailu-combat.json', original => fixture.combat(original, 'bailu'));
vi.mock('./data/bailu-paths.json', original => fixture.paths(original, 'bailu'));
vi.mock('./data/daleiyin-combat.json', original => fixture.combat(original, 'daleiyin'));
vi.mock('./data/daleiyin-paths.json', original => fixture.paths(original, 'daleiyin'));
vi.mock('./data/jiujie-combat.json', original => fixture.combat(original, 'jiujie'));
vi.mock('./data/jiujie-paths.json', original => fixture.paths(original, 'jiujie'));
vi.mock('./data/lingxiao-combat.json', original => fixture.combat(original, 'lingxiao'));
vi.mock('./data/lingxiao-paths.json', original => fixture.paths(original, 'lingxiao'));
vi.mock('./data/tianyan-combat.json', original => fixture.combat(original, 'tianyan'));
vi.mock('./data/tianyan-paths.json', original => fixture.paths(original, 'tianyan'));
vi.mock('./data/wanqiao-combat.json', original => fixture.combat(original, 'wanqiao'));
vi.mock('./data/wanqiao-paths.json', original => fixture.paths(original, 'wanqiao'));
vi.mock('./data/wuxiang-combat.json', original => fixture.combat(original, 'wuxiang'));
vi.mock('./data/wuxiang-paths.json', original => fixture.paths(original, 'wuxiang'));
vi.mock('./data/xiaoyue-combat.json', original => fixture.combat(original, 'xiaoyue'));
vi.mock('./data/xiaoyue-paths.json', original => fixture.paths(original, 'xiaoyue'));
vi.mock('./data/youdu-combat.json', original => fixture.combat(original, 'youdu'));
vi.mock('./data/youdu-paths.json', original => fixture.paths(original, 'youdu'));

const ruleset: Ruleset = {
  name: 'configured-effects', maxRounds: 3,
  formulas: {
    fluctuationMin: 1, fluctuationMax: 1, defendPhysicalFactor: 1, critMultiplier: 1, furyAtkMultiplier: 1,
    physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    physicalBase: () => 1, spellBase: (_attack, _defense, power) => power, baseDamage: input => input.power,
    physicalHitChance: () => 1, sealHitChance: () => 1, fleeChance: () => 0,
  },
  hpZeroOutcome: () => 'downed',
  decideCommand: () => ({ type: 'defend' }),
};

it.each(fixture.sectors)('%s 只补 JSON 就能注册并结算新神通、状态和经脉触发', sect => {
  const definition = COMBAT_V6_SECT_DEFINITIONS[sect];
  const skill = definition.skills.find(entry => entry.definition.id === fixture.skillId(sect))?.definition;
  const passive = definition.paths[0].nodes[0].passives?.find(entry => entry.definition.id === fixture.passiveId(sect))?.definition;
  const status = definition.statuses.find(entry => entry.id === fixture.statusId(sect));
  if (!skill || !passive || !status) throw new Error('配置未进入正式宗门注册表');
  expect(isInvokableAttackSkill(skill)).toBe(false);
  const attrs = { hp: 1000, maxHp: 1000, mp: 100, maxMp: 100 };
  const battle = createBattle({
    seed: 1024, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset, statusDefs: definition.statuses,
    skills: [skill, passive],
    units: [
      { id: 's', name: '试阵者', side: 0, kind: 'player', attrs, skills: [skill.id], passives: [passive.id] },
      { id: 'a', name: '伤员', side: 0, kind: 'player', attrs: { ...attrs, hp: 400 } },
      { id: 'b', name: '伤员', side: 0, kind: 'player', attrs: { ...attrs, hp: 500 } },
      { id: 'p', name: '灵兽', side: 0, kind: 'pet', ownerId: 's', attrs },
      { id: 't', name: '木人', side: 1, kind: 'npc', attrs },
      { id: 'u', name: '木人', side: 1, kind: 'npc', attrs },
    ],
  });
  battle.applyStatus('u', fixture.healingId(sect), 3);
  battle.submit('s', { type: 'skill', skillId: skill.id, targets: ['t'] });
  battle.submit('t', { type: 'attack', target: 's' });
  battle.lockAndResolve();
  const events = battle.log();
  const opener = events.findIndex(event => event.type === 'mechanicTriggered' && event.mechanicId === `${sect}.mechanic.practice`);
  const lastDamage = events.findLastIndex(event => event.type === 'damage' && event.sourceId === 's');
  const firstHeal = events.findIndex(event => event.type === 'heal');
  const settlement = events.findIndex(event => event.type === 'mechanicTriggered' && event.mechanicId === `${sect}.mechanic.practice_complete`);
  const dispelled = events.findIndex(event => event.type === 'statusRemoved' &&
    event.unitId === 'u' && event.statusId === fixture.healingId(sect) && event.reason === 'dispel');
  const dispelFollowUp = events.findIndex(event => event.type === 'mechanicTriggered' && event.mechanicId === `${sect}.mechanic.practice_dispel`);
  expect(opener).toBeGreaterThanOrEqual(0);
  expect(lastDamage).toBeGreaterThan(opener);
  expect(firstHeal).toBeGreaterThan(lastDamage);
  expect(settlement).toBeGreaterThan(firstHeal);
  expect(dispelled).toBeGreaterThan(settlement);
  expect(dispelFollowUp).toBeGreaterThan(dispelled);
  const protect = events.findIndex(event => event.type === 'chanceResolved' && event.branchId === `${sect}.practice_protect`);
  const incoming = events.findIndex(event => event.type === 'hit' && event.sourceId === 't');
  expect(protect).toBeGreaterThanOrEqual(0);
  expect(incoming).toBeGreaterThan(protect);
  expect(battle.unit('p').attrs.hp).toBe(999);
  expect(battle.unit('t').attrs.hp).toBe(933);
  expect(battle.unit('u').attrs.hp).toBe(994);
  expect(battle.unit('a').attrs.hp).toBe(515);
  expect(battle.unit('b').attrs.hp).toBe(595);
  expect(barriersOf(battle.unit('a'))).toEqual([expect.objectContaining({ current: 100, damageKinds: ['physical', 'spell'] })]);
  expect(statusesOf(battle.unit('s')).some(instance => instance.id === status.id)).toBe(true);
  expect(statusesOf(battle.unit('t')).some(instance => instance.id === status.id)).toBe(true);
});
