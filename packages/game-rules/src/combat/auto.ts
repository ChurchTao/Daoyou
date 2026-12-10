

import type { CombatV6CommandGroup } from '@daoyou/game-domain/combat';

import type { BattleState, CombatV6CommandOptions, SkillDef, StatusDef, Unit } from '@daoyou/combat-core/types';
import { actionCommandOptions, isActiveAttackSkill, isStanding, isUntargetableBy, skillOf, statusChangeCandidates, type BattleContext } from '@daoyou/combat-core';
import { defaultAutoStrategy } from '@daoyou/game-content/combat/auto-strategies';
import { XIAOYUE_GATHER_PASSIVE_ID, XIAOYUE_PATH_ID } from '@daoyou/game-content/sects/xiaoyue';

import { observeAutoBattle } from './auto-observation.js';

import {
  AUTO_POLICY_VERSION,
  AutoStrategySchema,
  type AutoStrategy,
} from '@daoyou/game-domain/combat/auto';


import { chooseStrategyCandidate } from './auto-strategy.js';

import {
  rankAutoActions,
  type AutoCandidate,
  type AutoIntent,
} from './auto-utility.js';

import { controlledUnits } from './controlled-commands.js';
import { chooseJiujieDefault, jiujieDefaultPolicy } from './auto-jiujie.js';
import { JIUJIE_PATH_ID } from '@daoyou/game-content/sects/jiujie';
import { chooseYouduDefault, youduDefaultPolicy } from './auto-youdu.js';
import { chooseDaleiyinDefault, daleiyinDefaultPolicy } from './auto-daleiyin.js';
import { DALEIYIN_PATH_ID, DALEIYIN_SKILL_ID } from '@daoyou/game-content/sects/daleiyin';
import { YOUDU_PATH_ID } from '@daoyou/game-content/sects/youdu';
import { TIANYAN_PATH_ID } from '@daoyou/game-content/sects/tianyan';
import { chooseTianyanDefault, tianyanDefaultPolicy } from './auto-tianyan.js';


export { AUTO_POLICY_VERSION } from '@daoyou/game-domain/combat/auto';

export const AUTO_DELAY_MS = 3000;


export type AutoOptions = {
  statusDefs?: readonly StatusDef[];
  strategies?: Readonly<Record<string, AutoStrategy | undefined>>;
  /** Internal opt-in diagnostics, never persisted or sent to players by default. */
  explain?: (decision: {
    unitId: string;
    version: typeof AUTO_POLICY_VERSION;
    candidates: AutoCandidate[];
  }) => void;
};


function xiaoyueDefaultPolicy(unit: Unit, strategy: AutoStrategy | undefined): string | undefined {
  if (unit.kind !== 'player' || !unit.tags.includes('sect.xiaoyue') || !strategy) return;
  const normalized = JSON.stringify(AutoStrategySchema.parse(strategy));
  return Object.values(XIAOYUE_PATH_ID).find(pathId =>
    JSON.stringify(defaultAutoStrategy(pathId, unit.passives.includes(XIAOYUE_GATHER_PASSIVE_ID))) === normalized);
}

function attackableEnemyCount(
  state: BattleState,
  source: Unit,
  visibility: { skills: ReadonlyMap<string, SkillDef>; statusDefs: ReadonlyMap<string, StatusDef> },
): number {
  return state.units.filter(unit => unit.side !== source.side && isStanding(unit) &&
    !isUntargetableBy(visibility, source, unit)).length;
}

export function reselectSectDefaultCommand(ctx: BattleContext, source: Unit, policy: string) {
  if (policy === JIUJIE_PATH_ID.Law || policy === JIUJIE_PATH_ID.Thunder)
    return chooseJiujieDefault(ctx.state, source, policy, actionCommandOptions(ctx, source.id), ctx.statusDefs, ctx.skills);
  if (policy === DALEIYIN_PATH_ID.Mercy || policy === DALEIYIN_PATH_ID.Vigil) {
    const transfer = skillOf(ctx.skills, source, DALEIYIN_SKILL_ID.Transfer);
    const effect = transfer?.effects.find(effect => effect.type === 'changeStatuses');
    return chooseDaleiyinDefault(ctx.state, source, policy, actionCommandOptions(ctx, source.id), ctx.statusDefs,
      ctx.pendingActionIds, target => transfer && effect ? statusChangeCandidates(ctx, source, target, transfer, effect).length : 0,
      ctx.events.findLast(event => event.type === 'turnOrder')?.unitIds);
  }
  if (policy === YOUDU_PATH_ID.SoulJudge || policy === YOUDU_PATH_ID.PoisonMaster)
    return chooseYouduDefault(ctx.state, source, policy, actionCommandOptions(ctx, source.id), ctx.skills, ctx.statusDefs);
  if (policy === TIANYAN_PATH_ID.Hetu || policy === TIANYAN_PATH_ID.Luoshu)
    return chooseTianyanDefault(ctx.state, source, actionCommandOptions(ctx, source.id), ctx.skills, ctx.statusDefs);
  if (policy !== XIAOYUE_PATH_ID.Blood && policy !== XIAOYUE_PATH_ID.Bond) return;
  const strategy = defaultAutoStrategy(policy, source.passives.includes(XIAOYUE_GATHER_PASSIVE_ID));
  const skills = [...ctx.skills.values()];
  const statuses = [...ctx.statusDefs.values()];
  const options = actionCommandOptions(ctx, source.id);
  const observation = observeAutoBattle(ctx.state, source.id, statuses);
  const candidates = rankAutoActions(observation, source.id, skills, statuses, options, []);
  return chooseStrategyCandidate(observation, source.id, candidates, strategy, {
    source, allies: ctx.state.units.filter(unit => unit.side === source.side),
    skillOptions: options.skills, skills, statusDefs: statuses,
    attackableEnemyCount: attackableEnemyCount(ctx.state, source, ctx),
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
  const strategies =
    state.versions.autoPolicyVersion !== AUTO_POLICY_VERSION
      ? undefined
      : options.strategies;
  const intents: AutoIntent[] = [];
  return controlledUnits(state, ownerId).map((unit) => {
    // Only the controlled group's own already-submitted commands are inspected.
    if (unit.command)
      return {
        unitId: unit.id,
        command: unit.command as CombatV6CommandGroup[number]['command'],
      };
    const commandOptions = query(unit.id);
    const strategy = strategies?.[unit.id];
    const jiujiePolicy = jiujieDefaultPolicy(unit, strategy);
    if (jiujiePolicy) {
      const command = chooseJiujieDefault(state, unit, jiujiePolicy, commandOptions,
        new Map((options.statusDefs ?? []).map(status => [status.id, status])),
        new Map(skills.map(skill => [skill.id, skill])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: jiujiePolicy } };
    }
    const daleiyinPolicy = daleiyinDefaultPolicy(unit, strategy);
    if (daleiyinPolicy) {
      const command = chooseDaleiyinDefault(state, unit, daleiyinPolicy, commandOptions,
        new Map((options.statusDefs ?? []).map(status => [status.id, status])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: daleiyinPolicy } };
    }
    const youduPolicy = youduDefaultPolicy(unit, strategy);
    if (youduPolicy) {
      const command = chooseYouduDefault(state, unit, youduPolicy, commandOptions,
        new Map(skills.map(skill => [skill.id, skill])),
        new Map((options.statusDefs ?? []).map(status => [status.id, status])));
      return { unitId: unit.id, command: { ...command, reselectPolicy: youduPolicy } };
    }
    const tianyanPolicy = tianyanDefaultPolicy(unit, strategy);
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
        effect.type === 'removeStatus' &&
        effect.ownedOnly &&
        effect.targeting?.side === 'ally' &&
        effect.targeting.mode === 'all'
          ? effect.kinds ?? []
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
        target.statuses.some(
          (status) =>
            statusIds.includes(status.id) && status.sourceId === unit.id,
        ),
      );
    });
    const reselectPolicy = xiaoyueDefaultPolicy(unit, strategy);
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
    const selected = unit.kind === 'pet'
      ? chooseBeastCandidate(candidates, skills, unit.skillOverrides, options.statusDefs ?? [], unit, commandOptions)
      : chooseStrategyCandidate(observation, unit.id, candidates, strategy, strategy && {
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
    if (!buffs.length || unit.statuses.some(status => buffs.some(buff => status.kind === buff.kind))) return false;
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
