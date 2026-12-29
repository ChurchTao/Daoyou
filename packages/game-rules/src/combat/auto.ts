import { isResting, statusesOf } from '@daoyou/combat-core/units';


import type { CombatV6CommandGroup } from '@daoyou/game-domain/combat';

import type { BattleState, CombatV6CommandOptions, CommandPolicyView, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { passiveIds, isActiveAttackSkill, isStanding, isHiddenFrom } from '@daoyou/combat-core';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { LINGXIAO_PATH_ID, LINGXIAO_SKILL_ID } from '@daoyou/game-content/sects/lingxiao';
import { XIAOYUE_GATHER_PASSIVE_ID, XIAOYUE_PATH_ID, XIAOYUE_SKILL_ID } from '@daoyou/game-content/sects/xiaoyue';

import { observeAutoBattle } from './auto-observation.js';

import {
  AUTO_POLICY_VERSION,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';


import { chooseStrategyCandidate } from './auto-strategy.js';

import {
  rankAutoActions,
  type AutoCandidate,
  type AutoIntent,
} from './auto-utility.js';

import { actorPolicy, chooseV2Command, smartOptions, type FrozenStrategies, type RuleTrace } from './auto-v2-command.js';
import { PVP_FATIGUE_RULESET_VERSION } from './pvp.js';
import { controlledUnits } from './controlled-commands.js';
import { chooseGuanghanDefault, isGuanghanPolicy } from './auto-guanghan.js';
import { chooseJiujieDefault } from './auto-jiujie.js';
import { isSpellPolicy, refineSpellCommand, spellRetargetSkills } from './auto-spell.js';
import { JIUJIE_PATH_ID } from '@daoyou/game-content/sects/jiujie';
import { chooseYouduDefault } from './auto-youdu.js';
import { chooseDaleiyinDefault } from './auto-daleiyin.js';
import { DALEIYIN_PATH_ID, DALEIYIN_SKILL_ID } from '@daoyou/game-content/sects/daleiyin';
import { YOUDU_PATH_ID } from '@daoyou/game-content/sects/youdu';
import { TIANYAN_PATH_ID } from '@daoyou/game-content/sects/tianyan';
import { chooseTianyanDefault } from './auto-tianyan.js';


export { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

export const AUTO_DELAY_MS = 3000;


export type AutoOptions = {
  statusDefs?: readonly StatusDef[];
  strategies?: FrozenStrategies;
  /** Content rule tables for simulations. Player battle snapshots only carry V2. */
  templates?: Readonly<Record<string, AutoStrategy | undefined>>;
  explainRules?: (trace: RuleTrace) => void;
  /** Internal opt-in diagnostics, never persisted or sent to players by default. */
  explain?: (decision: {
    unitId: string;
    version: typeof AUTO_POLICY_VERSION;
    candidates: AutoCandidate[];
  }) => void;
};


// 仅调整默认战术的收割顺序，保留绝技、护盾和补兽形的优先级。
function prioritizeNpcSweep(
  state: BattleState, unit: Unit, options: CombatV6CommandOptions,
  strategy: AutoStrategy | undefined, policy: string | undefined,
): AutoStrategy | undefined {
  if (!strategy || unit.kind !== 'player') return strategy;
  const bond = policy === XIAOYUE_PATH_ID.Bond;
  if (!bond && policy !== LINGXIAO_PATH_ID.Zhanchen && policy !== LINGXIAO_PATH_ID.Guiyi) return strategy;
  const skillId = bond ? XIAOYUE_SKILL_ID.EagleStrike : LINGXIAO_SKILL_ID.Formation;
  const sweep = options.skills.find(s => s.skillId === skillId);
  if (!sweep?.canExecuteNow || sweep.selectableTargetIds.length < 3 ||
      state.units.some(u => u.side !== unit.side && u.kind !== 'npc' && isStanding(u))) return strategy;
  const rules = [...strategy.rules];
  const index = rules.findIndex(r => r.action.type === 'skill' &&
    (bond ? r.action.skillId === XIAOYUE_SKILL_ID.ChainStrike :
      r.action.skillId === LINGXIAO_SKILL_ID.Triple || r.action.skillId === LINGXIAO_SKILL_ID.LongDrive));
  if (index < 0) return strategy;
  const sweepIndex = rules.findIndex((r, i) => i > index && r.action.type === 'skill' && r.action.skillId === skillId);
  if (sweepIndex < 0) return strategy;
  const [rule] = rules.splice(sweepIndex, 1);
  rules.splice(index, 0, {
    ...rule,
    conditions: rule.conditions.map(c => c.type === 'enemyCountAtLeast' ? { ...c, count: 3 } : c),
  });
  return { ...strategy, rules };
}

function attackableEnemyCount(
  state: BattleState,
  source: Unit,
  visibility: { skills: ReadonlyMap<string, SkillDef>; statusDefs: ReadonlyMap<string, StatusDef> },
): number {
  return state.units.filter(unit => unit.side !== source.side && isStanding(unit) &&
    !isHiddenFrom(visibility, source, unit)).length;
}

export function reselectSectDefaultCommand(view: CommandPolicyView, policy: string) {
  const { source, state, options, skills, statusDefs } = view;
  if (isGuanghanPolicy(policy))
    return chooseGuanghanDefault(state, source, policy, options, [...statusDefs.values()], view.pendingActionIds);
  if (policy === JIUJIE_PATH_ID.Law || policy === JIUJIE_PATH_ID.Thunder)
    return chooseJiujieDefault(state, source, policy, options, statusDefs, skills, view.pendingActionIds);
  if (policy === DALEIYIN_PATH_ID.Mercy || policy === DALEIYIN_PATH_ID.Vigil)
    return chooseDaleiyinDefault(state, source, policy, options, statusDefs, view.pendingActionIds,
      view.statusChangeCounts.get(DALEIYIN_SKILL_ID.Transfer) ?? new Map(), view.turnOrderIds);
  if (policy === YOUDU_PATH_ID.SoulJudge || policy === YOUDU_PATH_ID.PoisonMaster)
    return chooseYouduDefault(state, source, policy, options, skills, statusDefs);
  if (policy === TIANYAN_PATH_ID.Hetu || policy === TIANYAN_PATH_ID.Luoshu)
    return chooseTianyanDefault(state, source, options, skills, statusDefs, view.pendingActionIds);
  if (isSpellPolicy(policy)) {
    const planned = source.command;
    if (planned?.type !== 'skill') return;
    const observation = observeAutoBattle(state, source.id, [...statusDefs.values()]);
    return refineSpellCommand(observation, source.id, policy, options, planned, view);
  }
  if (policy !== XIAOYUE_PATH_ID.Blood && policy !== XIAOYUE_PATH_ID.Bond) return;
  const strategy = prioritizeNpcSweep(state, source, options,
    defaultAutoStrategy(policy, passiveIds(source).includes(XIAOYUE_GATHER_PASSIVE_ID)), policy);
  const skillList = [...skills.values()];
  const statuses = [...statusDefs.values()];
  const observation = observeAutoBattle(state, source.id, statuses);
  const candidates = rankAutoActions(observation, source.id, skillList, statuses, options, []);
  return chooseStrategyCandidate(observation, source.id, candidates, strategy, {
    source, allies: state.units.filter(unit => unit.side === source.side),
    skillOptions: options.skills, skills: skillList, statusDefs: statuses,
    attackableEnemyCount: attackableEnemyCount(state, source, view),
  })?.command ?? { type: 'defend' as const };
}

/** Explicit AUTO only. The core's timeout/default-command semantics stay separate. */
export function automaticCommands(
  state: BattleState,
  ownerId: string,
  skills: readonly SkillDef[],
  query: (id: string) => CombatV6CommandOptions,
  options: AutoOptions = {},
): CombatV6CommandGroup {
  const observation = observeAutoBattle(
    state,
    ownerId,
    options.statusDefs ?? [],
  );
  // Frozen rules from an older policy cannot be replayed under this selector.
  // Keep the battle playable with the ordinary utility fallback.
  const currentPolicy = state.versions.autoPolicyVersion === AUTO_POLICY_VERSION;
  const frozen = currentPolicy ? options.strategies?.[ownerId] : undefined;
  const statusDefs = options.statusDefs ?? [];
  const intents: AutoIntent[] = [];
  return controlledUnits(state, ownerId).map((unit) => {
    // Only the controlled group's own already-submitted commands are inspected.
    if (unit.command)
      return {
        unitId: unit.id,
        command: unit.command as CombatV6CommandGroup[number]['command'],
      };
    const raw = query(unit.id);
    const policy = actorPolicy(frozen?.plan, unit);
    if (policy) {
      const command = chooseV2Command({
        state, options: raw, skills, statusDefs,
        mode: state.versions.rulesetVersion === PVP_FATIGUE_RULESET_VERSION ? 'pvp' : 'pve',
      }, observation, policy, intents, options.explainRules);
      if (command) return { unitId: unit.id, command };
    }
    if (isResting(unit)) return { unitId: unit.id, command: { type: 'defend' as const } };
    const commandOptions = smartOptions(raw, policy?.permissions);
    const path = unit.kind === 'player' && policy?.mode !== 'custom' ? frozen?.pathId : undefined;
    const strategy = path
      ? defaultAutoStrategy(path, passiveIds(unit).includes(XIAOYUE_GATHER_PASSIVE_ID))
      : currentPolicy && !frozen ? options.templates?.[unit.id] : undefined;
    const guanghanPolicy = path && isGuanghanPolicy(path) ? path : undefined;
    if (guanghanPolicy) {
      const command = chooseGuanghanDefault(state, unit, guanghanPolicy, commandOptions, options.statusDefs ?? []);
      return { unitId: unit.id, command: { ...command, reselectPolicy: guanghanPolicy } };
    }
    const jiujiePolicy = Object.values(JIUJIE_PATH_ID).find(id => id === path);
    if (jiujiePolicy) {
      const command = chooseJiujieDefault(state, unit, jiujiePolicy, commandOptions,
        new Map((options.statusDefs ?? []).map(status => [status.id, status])),
        new Map(skills.map(skill => [skill.id, skill])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: jiujiePolicy } };
    }
    const daleiyinPolicy = Object.values(DALEIYIN_PATH_ID).find(id => id === path);
    if (daleiyinPolicy) {
      const command = chooseDaleiyinDefault(state, unit, daleiyinPolicy, commandOptions,
        new Map((options.statusDefs ?? []).map(status => [status.id, status])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: daleiyinPolicy } };
    }
    const youduPolicy = Object.values(YOUDU_PATH_ID).find(id => id === path);
    if (youduPolicy) {
      const command = chooseYouduDefault(state, unit, youduPolicy, commandOptions,
        new Map(skills.map(skill => [skill.id, skill])),
        new Map((options.statusDefs ?? []).map(status => [status.id, status])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: youduPolicy } };
    }
    const tianyanPolicy = Object.values(TIANYAN_PATH_ID).find(id => id === path);
    if (tianyanPolicy) {
      const command = chooseTianyanDefault(state, unit, commandOptions,
        new Map(skills.map(skill => [skill.id, skill])),
        new Map((options.statusDefs ?? []).map(status => [status.id, status])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: tianyanPolicy } };
    }
    const candidates = rankAutoActions(
      observation,
      unit.id,
      skills,
      options.statusDefs ?? [],
      commandOptions,
      intents,
    ).filter((candidate) => {
      if (candidate.command.type !== 'skill') return true;
      const skillId = candidate.command.skillId;
      const skill =
        unit.skillOverrides[skillId] ??
        skills.find((item) => item.id === skillId);
      if (!skill) return true;
      // A transfer skill removes this caster's old status before applying it
      // elsewhere. An absent-status target alone must not trigger recasting.
      const transferredKinds = skill.effects.flatMap((effect) =>
        effect.type === 'changeStatuses' &&
        effect.change?.operation === 'remove' && effect.change.reason === 'consumed' &&
        effect.selection.match?.source === 'caster' &&
        effect.targeting?.side === 'ally' &&
        effect.targeting.mode === 'all'
          ? effect.selection.match.kinds ?? []
          : [],
      );
      if (!transferredKinds.length) return true;
      const statusIds = skill.effects.flatMap((effect) =>
        effect.type === 'applyStatus' &&
        options.statusDefs?.some(
          (status) =>
            status.id === effect.statusId &&
            transferredKinds.includes(status.kind),
        )
          ? [effect.statusId]
          : [],
      );
      if (!statusIds.length) return true;
      return !observation.units.some((target) =>
        target.side === unit.side &&
        !target.flags.dead &&
        !target.flags.downed &&
        !target.flags.escaped &&
        statusesOf(target).some(
          (status) =>
            statusIds.includes(status.id) && status.sourceId === unit.id,
        ),
      );
    });
    const spellPolicy = path && isSpellPolicy(path) ? path : undefined;
    const reselectPolicy = Object.values(XIAOYUE_PATH_ID).find(id => id === path);
    // Reserve eligibility is private to this owner and only used by explicit
    // summon rules. It must never alter ordinary utility or NPC decisions.
    if (unit.kind === 'player' && strategy?.rules.some(rule => rule.action.type === 'summonNext')) {
      const pets = state.units.filter(pet => pet.kind === 'pet' && pet.ownerId === unit.id);
      const occupied = pets.some(pet => !pet.flags.benched && !pet.flags.escaped &&
        ((!pet.flags.dead && !pet.flags.downed) || pet.flags.reviveAtRound !== undefined));
      const next = !occupied && pets.find(pet =>
        !pet.marks.includes('battle:deployed') &&
        commandOptions.summonablePets?.some(option => option.id === pet.id));
      if (next) candidates.push({
        command: { type: 'summon', petId: next.id },
        score: 0,
        benefits: { offense: 0, survival: 0, control: 0, economy: 0 },
        notes: [],
        intents: [],
      });
    }
    options.explain?.({
      unitId: unit.id,
      version: AUTO_POLICY_VERSION,
      candidates,
    });
    const activeStrategy = prioritizeNpcSweep(state, unit, commandOptions, strategy, path);
    const selected = unit.kind === 'pet'
      ? chooseBeastCandidate(candidates, skills, unit.skillOverrides, options.statusDefs ?? [], unit, commandOptions)
      : chooseStrategyCandidate(observation, unit.id, candidates, activeStrategy, activeStrategy && {
        source: unit,
        allies: state.units.filter(ally => ally.side === unit.side),
        skillOptions: commandOptions.skills,
        skills,
        statusDefs: options.statusDefs ?? [],
        attackableEnemyCount: reselectPolicy ? attackableEnemyCount(state, unit, {
          skills: new Map(skills.map(skill => [skill.id, skill])),
          statusDefs: new Map((options.statusDefs ?? []).map(status => [status.id, status])),
        }) : undefined,
      });
    if (selected) intents.push(...selected.intents);
    const command = (selected?.command ?? { type: 'defend' }) as CombatV6CommandGroup[number]['command'];
    if (spellPolicy && command.type === 'skill') {
      const planned = refineSpellCommand(observation, unit.id, spellPolicy, commandOptions, command);
      return { unitId: unit.id, command: spellRetargetSkills.has(planned.skillId)
        ? { ...planned, reselectPolicy: spellPolicy } : planned };
    }
    return { unitId: unit.id, command: reselectPolicy ? { ...command, reselectPolicy } : command };
  });
}


function chooseBeastCandidate(
  candidates: AutoCandidate[],
  skills: readonly SkillDef[],
  overrides: Record<string, SkillDef>,
  statusDefs: readonly StatusDef[],
  unit: Unit,
  options: CombatV6CommandOptions,
): AutoCandidate | undefined {
  // A self spell-power buff needs a usable spell and enough MP left to cast it.
  const surge = candidates.find(entry => {
    if (entry.command.type !== 'skill') return false;
    const skillId = entry.command.skillId;
    const skill = overrides[skillId] ?? skills.find(item => item.id === skillId);
    const cost = options.skills.find(option => option.skillId === skillId);
    if (!skill || skill.targeting.side !== 'self' || !cost?.canExecuteNow) return false;
    const buffs = skill.effects.flatMap(effect => effect.type === 'applyStatus'
      ? statusDefs.filter(status => status.id === effect.statusId && status.category === 'buff' && status.attrMods?.magicAtk !== undefined)
      : []);
    if (!buffs.length || statusesOf(unit).some(status => buffs.some(buff => status.kind === buff.kind))) return false;
    return options.skills.some(option => {
      const attackSkill = overrides[option.skillId] ?? skills.find(item => item.id === option.skillId);
      return option.canExecuteNow && attackSkill?.tags.includes('spell') && isActiveAttackSkill(attackSkill) &&
        cost.costs.mp + option.costs.mp <= unit.attrs.mp;
    });
  });
  if (surge) return surge;
  const attack = candidates.find((entry) => entry.command.type === 'attack');
  const skillAction = candidates.find((entry) => {
    if (entry.command.type !== 'skill') return false;
    const skillId = entry.command.skillId;
    const skill = overrides[skillId] ?? skills.find((item) => item.id === skillId);
    return skill && (isActiveAttackSkill(skill) || skill.effects.some(effect =>
      effect.type === 'invokeAttackSkills' ||
      (effect.type === 'applyStatus' && statusDefs.some(status =>
        status.id === effect.statusId &&
        ((status.damageTakenSpell ?? 1) < 1 || (status.damageTakenPhysical ?? 1) < 1),
      )),
    ));
  });
  // Offense and protective arts compete with ordinary attacks after target,
  // current protection, health and resource cost have been valued.
  return skillAction && (!attack || skillAction.score > attack.score) ? skillAction : attack ?? candidates[0];
}
