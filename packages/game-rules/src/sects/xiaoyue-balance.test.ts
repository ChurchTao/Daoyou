import { statusesOf } from '@daoyou/combat-core/units';
import { createBattle } from '@daoyou/combat-core/session';
import type { Command, CreateBattleInput } from '@daoyou/combat-core/types';
import { XIAOYUE_V6_DEFINITION, XIAOYUE_SKILL_ID } from '@daoyou/game-content/sects/xiaoyue';
import { BEAST_SKILLS } from '@daoyou/game-content/beasts';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { createDaoyouRuleset, daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

type Path = 'blood' | 'bond';
type Scenario = 'single' | 'three' | 'six';
type Loadout = 'baseline' | 'matched-healing';

function makeBattle(path: Path, scenario: Scenario, level: number, seed: number, loadout: Loadout, guaranteedCombo = false, withPet = true) {
  const pathId = `xiaoyue.path.${path}`;
  const progress = createEmptySectCombatProgressV6('xiaoyue', pathId,
    Object.fromEntries(XIAOYUE_V6_DEFINITION.methods.map(method => [method.id, level])));
  progress.meridianDepth = loadout === 'baseline' ? 0 : level >= 170 ? 6 : level >= 90 ? 3 : 1;
  const pathDefinition = XIAOYUE_V6_DEFINITION.paths.find(entry => entry.id === pathId)!;
  progress.meridianLoadouts.find(loadout => loadout.pathId === pathId)!.nodeIds =
    pathDefinition.nodes.filter(node => node.slot === 2 && node.layer <= progress.meridianDepth).map(node => node.id);
  const compiled = compileSectDefinitionV6({ definition: XIAOYUE_V6_DEFINITION, progress, characterLevel: level });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const content = compiled.projection;
  const enemyCount = scenario === 'single' ? 1 : scenario === 'three' ? 3 : 6;
  const input: CreateBattleInput = {
    seed,
    versions,
    ruleset: { ...daoyouRulesetV6, formulas: createDaoyouRuleset({ formulas: {
      normalAttackHitChance: () => 1,
      fluctuationMin: 1, fluctuationMax: 1,
      physicalFluctuationMin: 1, physicalFluctuationMax: 1,
    } }).formulas },
    skills: guaranteedCombo
      ? [...content.skills, ...BEAST_SKILLS.filter(skill => skill.id === 'beast.advanced-combo').map(skill => ({
        ...skill,
        hooks: skill.hooks?.map(hook => hook.on === 'afterHit' ? { ...hook, chance: 1 } : hook),
      }))]
      : content.skills,
    statusDefs: content.statusDefs,
    units: [
      { id: 'owner', name: '主人', side: 0, kind: 'player', level,
        attrs: { hp: 10000, maxHp: 10000, mp: 10000, maxMp: 10000, speed: 1000,
          physicalAtk: 500 + level * 6, physicalDef: 100 },
        tags: content.unitTags, skills: content.activeSkillIds, passives: content.passiveSkillIds,
        skillLevels: content.skillLevels, skillOverrides: content.skillOverrides,
        combatFacts: {} },
      { id: 'pet', name: '本宠', side: 0, kind: 'pet', ownerId: 'owner', level, benched: !withPet,
        attrs: { hp: 10000, maxHp: 10000, speed: 500,
          physicalAtk: 250 + level * 4, physicalDef: 100 },
        passives: guaranteedCombo ? ['beast.advanced-combo'] : [] },
      ...Array.from({ length: enemyCount }, (_, index) => ({
        id: `enemy${index}`, name: '木桩', side: 1 as const, kind: 'npc' as const, level,
        attrs: { hp: 1000000, maxHp: 1000000, speed: 10, physicalAtk: 0,
          physicalDef: 120 + level * 2 },
      })),
    ],
  };
  return createBattle(input);
}

function simulate(path: Path, scenario: Scenario, level: number, seed: number, loadout: Loadout, guaranteedCombo = false, withPet = true, opening: 'lion' | 'transform' = 'lion') {
  const battle = makeBattle(path, scenario, level, seed, loadout, guaranteedCombo, withPet);
  const enemyIds = battle.state.units.filter(unit => unit.side === 1).map(unit => unit.id);
  for (let turn = 0; turn < 6; turn++) {
    const owner = battle.unit('owner');
    const available = (skillId: string) => battle.queryCommands('owner').skills.some(skill =>
      skill.skillId === skillId && skill.canExecuteNow);
    let command: Command;
    if (turn === 0 && opening === 'lion' && available(XIAOYUE_SKILL_ID.LionStrike))
      command = { type: 'skill', skillId: XIAOYUE_SKILL_ID.LionStrike, targets: ['enemy0'] };
    else if (!owner.flags.skipNextAction && !statusesOf(owner).some(status => status.kind === "xiaoyue.status.transform") && available(XIAOYUE_SKILL_ID.Transform))
      command = { type: 'skill', skillId: XIAOYUE_SKILL_ID.Transform, targets: ['owner'] };
    else if (!owner.flags.skipNextAction && scenario !== 'single' && available(XIAOYUE_SKILL_ID.EagleStrike))
      command = { type: 'skill', skillId: XIAOYUE_SKILL_ID.EagleStrike, targets: ['enemy0'] };
    else if (!owner.flags.skipNextAction && available(XIAOYUE_SKILL_ID.LionStrike))
      command = { type: 'skill', skillId: XIAOYUE_SKILL_ID.LionStrike, targets: ['enemy0'] };
    else command = { type: 'defend' };
    battle.submit('owner', command);
    if (withPet) battle.submit('pet', { type: 'attack', target: 'enemy0' });
    for (const id of enemyIds) battle.submit(id, { type: 'defend' });
    battle.lockAndResolve();
  }
  const damage = Object.fromEntries(['owner', 'pet'].map(id => [id, battle.log()
    .filter(event => event.type === 'damage' && event.sourceId === id && enemyIds.includes(event.targetId))
    .reduce((sum, event) => sum + event.amount, 0)])) as Record<'owner' | 'pet', number>;
  return {
    damage,
    total: damage.owner + damage.pet,
    petActions: battle.log().filter(event => event.type === 'actionStart' && event.unitId === 'pet').length,
    petHits: battle.log().filter(event => event.type === 'damage' && event.sourceId === 'pet').length,
    lionActions: battle.log().filter(event => event.type === 'actionStart' && event.unitId === 'owner' &&
      event.command.type === 'skill' && event.command.skillId === XIAOYUE_SKILL_ID.LionStrike).length,
    failedOwnerActions: battle.log().filter(event => event.type === 'actionFailed' && event.unitId === 'owner').length,
  };
}

describe('百兽崖同属性六回合伤害边界', () => {
  // 首版评审预算保留为主动兽形起手的历史轮转对照，不代表现行默认战术的强度验收。

  it('高级连击仍只消耗本宠一次行动，不由同契生成额外行动', () => {
    const bond = simulate('bond', 'single', 90, 11, 'matched-healing', true);
    expect(bond.petActions).toBe(6);
    expect(bond.petHits).toBe(12);
    expect(bond.failedOwnerActions).toBe(0);
  });
});
