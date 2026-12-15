import { createBattle } from '@daoyou/combat-core';
import type { Command, LineupUnit } from '@daoyou/combat-core/types';
import { BEAST_SKILLS, BEAST_STATUS_DEFS } from '@daoyou/game-content/beasts';
import { DAO_RAGE_RESOURCE_ID } from '@daoyou/game-content/equipment/special';
import { XIAOYUE_V6_DEFINITION as definition } from '@daoyou/game-content/sects/xiaoyue';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';
import { createDaoyouRuleset, daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

export function xiaoyueProgress(level = 180, branch = 0, slots: number[] = []) {
  const path = definition.paths[branch];
  const progress = createEmptySectCombatProgressV6('xiaoyue', path.id,
    Object.fromEntries(definition.methods.map(method => [method.id, level])));
  progress.meridianDepth = slots.length as typeof progress.meridianDepth;
  progress.meridianLoadouts[branch].nodeIds = slots.map((slot, index) =>
    path.nodes.find(node => node.layer === index + 1 && node.slot === slot)!.id);
  return progress;
}

export function xiaoyueBattle({ level = 180, branch = 0, slots = [], enemyCount = 1, petPassives = [],
  extraUnits = [], includePet = true, seed = 34 }: {
  level?: number; branch?: number; slots?: number[]; enemyCount?: number; petPassives?: string[];
  extraUnits?: LineupUnit[]; includePet?: boolean; seed?: number;
} = {}) {
  const progress = xiaoyueProgress(level, branch, slots);
  const compiled = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const content = compiled.projection;
  const rules = createDaoyouRuleset({ formulas: {
    normalAttackHitChance: () => 1, physicalFluctuationMin: 1, physicalFluctuationMax: 1,
  } });
  const input = {
    seed,
    versions: { ...COMBAT_V6_CHARACTER_BUILD_VERSIONS, autoPolicyVersion: AUTO_POLICY_VERSION },
    ruleset: { ...daoyouRulesetV6, formulas: rules.formulas },
    skills: [...content.skills, ...BEAST_SKILLS],
    statusDefs: [...content.statusDefs, ...BEAST_STATUS_DEFS],
    units: [
      { id: 's', name: '百兽弟子', side: 0 as const, kind: 'player' as const, level,
        attrs: { hp: 10000, maxHp: 10000, mp: 1000, maxMp: 1000, speed: 1000, physicalAtk: 1000, physicalDef: 100, critRate: 0 },
        tags: content.unitTags, skills: content.activeSkillIds, passives: content.passiveSkillIds,
        skillLevels: content.skillLevels, skillOverrides: content.skillOverrides,
        resources: [{ id: DAO_RAGE_RESOURCE_ID, name: '战意', max: 150, current: 130 }] },
      ...(includePet ? [{ id: 'pet', name: '本宠', side: 0 as const, kind: 'pet' as const, ownerId: 's',
        attrs: { hp: 10000, maxHp: 10000, speed: 500, physicalAtk: 400, physicalDef: 100 }, passives: petPassives }] : []),
      ...Array.from({ length: enemyCount }, (_, index) => ({ id: 't' + index, name: '木桩', side: 1 as const,
        kind: 'npc' as const, slot: index, attrs: { hp: 100000, maxHp: 100000, speed: 10, physicalAtk: 0, physicalDef: 100 } })),
      ...extraUnits,
    ],
  };
  return { battle: createBattle(input), input };
}

export const cast = (skillId: string, target = 't0'): Command => ({ type: 'skill', skillId, targets: [target] });
export function playRound(battle: ReturnType<typeof createBattle>, owner: Command = { type: 'defend' }, extra: Record<string, Command> = {}) {
  for (const unit of battle.state.units) {
    if (unit.flags.dead || unit.flags.downed || unit.flags.benched) continue;
    battle.submit(unit.id, unit.id === 's' ? owner : extra[unit.id] ?? { type: 'defend' });
  }
  battle.lockAndResolve();
}
