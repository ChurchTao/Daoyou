import { barriersOf, statusesOf } from '@daoyou/combat-core/units';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, CreateBattleInput, SkillDef } from '@daoyou/combat-core/types';
import {
  loadDaleiyinCombat, loadDaleiyinPaths, SECTS_DALEIYIN_COMBAT_DATA,
  SECTS_DALEIYIN_PATHS_DATA, SECTS_SKILL_LEARNING_DATA,
} from '@daoyou/game-content/authoring/sects';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { BAILU_STATUS_ID } from '@daoyou/game-content/sects/bailu';
import { DALEIYIN_SKILL_ID, DALEIYIN_STATUS_ID } from '@daoyou/game-content/sects/daleiyin';
import { JIUJIE_STATUS_ID } from '@daoyou/game-content/sects/jiujie';
import { LINGXIAO_SKILL_ID } from '@daoyou/game-content/sects/lingxiao';
import { WANQIAO_RESOURCE_ID, WANQIAO_SKILL_ID } from '@daoyou/game-content/sects/wanqiao';
import { WUXIANG_SKILL_ID, WUXIANG_STATUS_ID } from '@daoyou/game-content/sects/wuxiang';
import { XIAOYUE_SKILL_ID, XIAOYUE_STATUS_ID } from '@daoyou/game-content/sects/xiaoyue';
import { YOUDU_SKILL_ID, YOUDU_STATUS_ID } from '@daoyou/game-content/sects/youdu';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { withCombatV6SkillPreviews } from '../combat/skill-previews.js';
import { combatV6Units } from '../combat/presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';

import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';
import { canSelectMeridianNode } from './meridian-selection.js';

const cast = (skillId: string, ...targets: string[]): Command => ({ type: 'skill', skillId, targets });
const interactionAttrs = { hp: 5000, maxHp: 5000, mp: 1000, maxMp: 1000, speed: 140, healPower: 200 };
const waitingBarrier = 'lingxiao.barrier.waiting';
const fixedStrike: SkillDef = {
  id: 'test.fixed_strike', name: '定伤术', tags: ['spell'], costMp: 80, targeting: { side: 'enemy' },
  effects: [{ type: 'strike', kind: 'fixed', targetHpFraction: { basis: 'current', ratio: 0.1, cap: 1800 }, cannotKill: true,
    afterStrike: [{ type: 'damageMp', power: 'floor(hpDamage * 0.05)' }] }],
};

function prepareWaiting(battle: ReturnType<typeof createBattle>) {
  for (const unit of battle.state.units) battle.submit(unit.id, unit.id === 'sword'
    ? cast(LINGXIAO_SKILL_ID.Waiting, 'sword') : { type: 'defend' });
  battle.lockAndResolve();
}

function mixedRound(input: CreateBattleInput, prepare: (battle: ReturnType<typeof createBattle>) => void, commands: Record<string, Command>) {
  const run = (resume: boolean) => {
    let battle = createBattle(input);
    prepare(battle);
    if (resume) battle = restoreBattle(input, structuredClone(battle.snapshot()), [...battle.log()]);
    const start = battle.log().length;
    const timeline = startReplayTimeline(battle.state, input.statusDefs, start - 1);
    for (const unit of battle.state.units) {
      if (unit.flags.downed || unit.flags.dead) continue;
      battle.submit(unit.id, commands[unit.id] ?? { type: 'defend' });
    }
    const trace = replayRound(timeline, battle.state, input.statusDefs, battle.log().length - 1);
    battle.lockAndResolve(trace.capture);
    const state = battle.snapshot();
    trace.finish(state, battle.log().length - 1);
    return { state, events: battle.log().slice(start), replay: replaySeeker(timeline)(timeline.frames.length), frames: timeline.frames };
  };
  const direct = run(false);
  expect(run(true)).toEqual(direct);
  expect(direct.replay.units).toEqual(combatV6Units(direct.state, input.statusDefs ?? []));
  return direct;
}
const setup = () => {
  const { youdu, xiaoyue } = COMBAT_V6_SECT_DEFINITIONS;
  const attrs = { maxHp: 5000, hp: 5000, maxMp: 500, mp: 500, physicalAtk: 600 };
  const statusDefs = [...youdu.statuses, ...xiaoyue.statuses];
  const input: CreateBattleInput = {
    seed: 316,
    versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    ruleset: { ...daoyouRulesetV6, decideCommand: () => ({ type: 'defend' }) },
    skills: [fixedStrike, ...[...youdu.skills, ...xiaoyue.skills].map(entry => entry.definition)],
    statusDefs,
    units: [
      { id: 'thunder', name: '九劫', kind: 'player', side: 0, slot: 0, level: 120,
        attrs: { ...attrs, speed: 160 }, skills: [fixedStrike.id] },
      { id: 'judge', name: '幽都', kind: 'player', side: 0, slot: 1, level: 120,
        attrs: { ...attrs, speed: 150 }, skills: [YOUDU_SKILL_ID.Insight],
        passives: ['youdu.passive.soul_judge.eye_guard'] },
      { id: 'beast', name: '百兽', kind: 'player', side: 0, slot: 2, level: 120,
        attrs: { ...attrs, speed: 140 }, skills: [XIAOYUE_SKILL_ID.Transform, XIAOYUE_SKILL_ID.ElephantSeal] },
      { id: 'enemy', name: '木人', kind: 'npc', side: 1, slot: 0, level: 120, attrs },
    ],
  };
  const battle = createBattle(input);
  battle.applyStatus('beast', XIAOYUE_STATUS_ID.Transform, 6);
  return { battle, input, statusDefs };
};

describe('宗门效果配置迁移', () => {
  it.each(Object.values(COMBAT_V6_SECT_DEFINITIONS))('$name 的每个经脉节点都有可编译构筑', definition => {
    const methods = Object.fromEntries(definition.methods.map(({ id }) => [id, 180]));
    for (const path of definition.paths) {
      const routes = new Map<string, string[]>();
      const nodes = [...path.nodes].sort((a, b) => a.layer - b.layer);
      const terminal = nodes.find(node => node.layer === 7 && !node.automatic)!;
      for (const node of nodes) {
        if (node.automatic) continue;
        const parent = node.layer === 1 ? [] : [...routes.values()].find(route =>
          route.length === node.layer - 1 && canSelectMeridianNode(path, route, node));
        expect(parent, node.id).toBeDefined();
        routes.set(node.id, [...parent!, node.id]);
      }
      for (const node of nodes) {
        const progress = createEmptySectCombatProgressV6(definition.id, path.id, methods);
        const loadout = progress.meridianLoadouts.find(entry => entry.pathId === path.id)!;
        progress.meridianDepth = node.layer;
        loadout.nodeIds = routes.get(node.automatic ? terminal.id : node.id)!;
        const compiled = compileSectDefinitionV6({ definition, progress, characterLevel: 180 });
        expect(compiled.ok, `${node.id}: ${JSON.stringify(compiled.ok ? [] : compiled.diagnostics)}`).toBe(true);
        if (!compiled.ok) continue;
        expect(compiled.projection.diagnostics.map(diagnostic => diagnostic.code), node.id)
          .not.toContain('MERIDIAN_CONNECTION_INCOMPLETE');
        for (const ability of [...(node.passives ?? []), ...(node.grantSkills ?? [])]) {
          const id = ability.definition.id;
          const revoked = path.revokeSkillIds?.includes(id) || nodes.some(selected =>
            (selected.automatic ? selected.layer <= progress.meridianDepth &&
              (!path.terminalRewardsOnSelection || loadout.nodeIds.includes(terminal.id)) : loadout.nodeIds.includes(selected.id)) &&
            selected.revokeSkillIds?.includes(id));
          if (revoked) continue;
          expect(ability.kind === 'active' ? compiled.projection.activeSkillIds : compiled.projection.passiveSkillIds, node.id).toContain(id);
          expect(compiled.projection.skillLevels[id], node.id).toBe(methods[ability.sourceMethodId]);
        }
      }
    }
  });

  it('无相冰封跳过行动后消耗，大雷音随后净化九劫劫痕', () => {
    const { daleiyin, jiujie, wuxiang } = COMBAT_V6_SECT_DEFINITIONS;
    const { state, events } = mixedRound({
      seed: 316, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
      skills: daleiyin.skills.map(skill => skill.definition),
      statusDefs: [...daleiyin.statuses, ...jiujie.statuses, ...wuxiang.statuses],
      units: [
        { id: 'monk', kind: 'player', side: 0, name: '大雷音', attrs: interactionAttrs, skills: [DALEIYIN_SKILL_ID.Cleanse] },
        { id: 'ally', kind: 'player', side: 0, name: '受术者', attrs: { ...interactionAttrs, speed: 100 } },
        { id: 'thunder', kind: 'player', side: 1, name: '九劫', attrs: interactionAttrs },
        { id: 'ice', kind: 'player', side: 1, name: '无相', attrs: interactionAttrs },
      ],
    }, battle => {
      battle.applyStatus('ally', JIUJIE_STATUS_ID.TribulationMark, 3, 'thunder');
      battle.applyStatus('ally', WUXIANG_STATUS_ID.Ice, 3, 'ice');
    }, { monk: cast(DALEIYIN_SKILL_ID.Cleanse, 'ally') });
    expect(events.flatMap(event => {
      if (event.type === 'statusRemoved' && event.unitId === 'ally') return [[event.statusId, event.reason]];
      if (event.type === 'actionSkip' && event.unitId === 'ally') return [[event.type, event.reason]];
      return [];
    })).toEqual([[WUXIANG_STATUS_ID.Ice, 'consumed'], ['actionSkip', 'seal-all'], [JIUJIE_STATUS_ID.TribulationMark, 'dispel']]);
    expect(statusesOf(state.units.find(unit => unit.id === 'ally'))).toEqual([]);
  });

  it('三世往生尊重幽都禁复活，解禁后先复活再挂分伤', () => {
    const { daleiyin, youdu } = COMBAT_V6_SECT_DEFINITIONS;
    const input: CreateBattleInput = {
      seed: 510, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
      skills: daleiyin.skills.map(skill => skill.definition), statusDefs: [...daleiyin.statuses, ...youdu.statuses],
      units: [
        { id: 'monk', kind: 'player', side: 0, name: '大雷音', attrs: interactionAttrs, skills: [DALEIYIN_SKILL_ID.Revive] },
        { id: 'ally', kind: 'player', side: 0, slot: 1, name: '受术者', attrs: interactionAttrs },
        { id: 'judge', kind: 'player', side: 1, name: '幽都', attrs: interactionAttrs },
      ],
    };
    const resolve = (sealed: boolean) => mixedRound(input, battle => {
      if (sealed) battle.applyStatus('ally', YOUDU_STATUS_ID.SoulSeal, 3, 'judge');
      const target = battle.unit('ally');
      target.flags.downed = true;
      target.attrs.hp = 0;
    }, { monk: cast(DALEIYIN_SKILL_ID.Revive, 'ally') });
    const blocked = resolve(true);
    expect(blocked.state.units.find(unit => unit.id === 'ally')?.flags.downed).toBe(true);
    expect(blocked.events.map(event => event.type)).not.toContain('unitRevived');
    const open = resolve(false);
    expect(open.state.units.find(unit => unit.id === 'ally')?.flags.downed).toBe(false);
    const revival = open.events.findIndex(event => event.type === 'unitRevived');
    const share = open.events.findIndex(event => event.type === 'statusApplied' && event.statusId === DALEIYIN_STATUS_ID.Revive);
    expect(revival).toBeGreaterThanOrEqual(0);
    expect(share).toBeGreaterThan(revival);
  });

  it('幽都魂毒先影响共享治疗，随后按轮末节奏扣血', () => {
    const { daleiyin, youdu } = COMBAT_V6_SECT_DEFINITIONS;
    const poisonWound = youdu.paths.flatMap(path => path.nodes).flatMap(node => node.passives ?? [])
      .find(passive => passive.definition.id === 'youdu.passive.poison_master.poison_wound')!.definition;
    const input: CreateBattleInput = {
      seed: 678, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
      skills: [...daleiyin.skills.map(skill => skill.definition), poisonWound], statusDefs: [...daleiyin.statuses, ...youdu.statuses],
      units: [
        { id: 'monk', kind: 'player', side: 0, level: 120, name: '大雷音', attrs: interactionAttrs, skills: [DALEIYIN_SKILL_ID.Heal] },
        { id: 'ally', kind: 'player', side: 0, slot: 1, name: '受术者', attrs: { ...interactionAttrs, hp: 3000 } },
        { id: 'judge', kind: 'player', side: 1, level: 120, name: '幽都', attrs: interactionAttrs, passives: [poisonWound.id] },
      ],
    };
    const resolve = (poisoned: boolean) => mixedRound(input, battle => {
      battle.unit('ally').wound = 1000;
      if (poisoned) {
        battle.applyStatus('ally', YOUDU_STATUS_ID.Poison, 3, 'judge');
        statusesOf(battle.unit('ally')).find(status => status.id === YOUDU_STATUS_ID.Poison)!.tickSkillLevel = 120;
      }
    }, { monk: cast(DALEIYIN_SKILL_ID.Heal, 'ally') });
    const healing = (events: ReturnType<typeof mixedRound>['events']) => events.filter(event => event.type === 'heal').find(event => event.targetId === 'ally');
    const normal = healing(resolve(false).events);
    const poisoned = resolve(true);
    const reduced = healing(poisoned.events);
    expect(normal?.amount).toBeGreaterThan(0);
    expect(reduced?.amount).toBe(Math.floor((normal?.amount ?? 0) * 0.9));
    const tick = poisoned.events.findIndex(event => event.type === 'damage' && event.sourceId === 'judge' && event.targetId === 'ally' && event.amount === 360);
    expect(poisoned.events.indexOf(reduced!)).toBeLessThan(tick);
    expect(poisoned.state.units.find(unit => unit.id === 'ally')?.wound).toBe(1000);
  });

  it('天衍拒护以同样顺序结算法术护盾和无相护盾', () => {
    const { wuxiang, tianyan } = COMBAT_V6_SECT_DEFINITIONS;
    const spellWard: SkillDef = { id: 'test.spell_ward', name: '法术护盾', targeting: { side: 'self' }, tags: ['support'],
      effects: [{ type: 'applyBarrier', id: 'test.ward', kind: 'test.ward', name: '法术护盾', fixedBase: true,
        power: 1080, duration: 3, damageKinds: ['spell'] }] };
    const skills = [spellWard.id, WUXIANG_SKILL_ID.Ward];
    const input: CreateBattleInput = {
      seed: 832, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
      skills: [spellWard, ...wuxiang.skills.map(skill => skill.definition)],
      statusDefs: [...wuxiang.statuses, ...tianyan.statuses],
      units: [
        { id: 'ward', kind: 'player', side: 0, level: 120, name: '施盾者', attrs: interactionAttrs, skills },
        { id: 'refuse', kind: 'player', side: 1, name: '天衍', attrs: interactionAttrs },
      ],
    };
    for (const skillId of skills) {
      const commands = { ward: cast(skillId, 'ward') };
      const normal = mixedRound(input, () => {}, commands);
      const marked = mixedRound(input, battle => battle.applyStatus('ward', 'tianyan.status.refuse', 2, 'refuse'), commands);
      const barrier = normal.events.find(event => event.type === 'barrierChanged');
      expect(barrier?.type).toBe('barrierChanged');
      if (barrier?.type !== 'barrierChanged') continue;
      const order = marked.events.flatMap(event => {
        if (event.type === 'barrierChanged') return [[event.barrierId, event.after]];
        if (event.type === 'statusRemoved' && event.statusId === 'tianyan.status.refuse') return [[event.statusId, event.reason]];
        return [];
      });
      expect(order).toEqual([
        ['tianyan.status.refuse', 'consumed'],
        [barrier.barrierId, barrier.after - Math.min(240, Math.floor(barrier.after * 0.35))],
      ]);
    }
  });

  it('红尘惊雷反击先结算，白鹿护身留给后续直接攻击', () => {
    const { lingxiao, bailu } = COMBAT_V6_SECT_DEFINITIONS;
    const { events } = mixedRound({
      seed: 165, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
      skills: lingxiao.skills.map(skill => skill.definition), statusDefs: [...lingxiao.statuses, ...bailu.statuses],
      units: [
        { id: 'sword', kind: 'player', side: 0, name: '红尘', level: 120, attrs: { ...interactionAttrs, physicalAtk: 650 }, skills: [LINGXIAO_SKILL_ID.Waiting] },
        { id: 'book', kind: 'player', side: 1, name: '白鹿', level: 120, attrs: { ...interactionAttrs, speed: 250, physicalAtk: 650 } },
      ],
    }, battle => {
      prepareWaiting(battle);
      battle.applyStatus('book', BAILU_STATUS_ID.Guard, 3);
    }, { book: { type: 'attack', target: 'sword' }, sword: { type: 'attack', target: 'book' } });
    expect(events.flatMap(event => {
      if (event.type === 'mechanicTriggered') return [[event.mechanicId]];
      if (event.type === 'damage') return [[event.sourceId, event.targetId]];
      return [];
    })).toEqual([['lingxiao.status.waiting'], ['sword', 'book'], [BAILU_STATUS_ID.Guard]]);
  });

  it('万窍溢伤先扣红尘护盾，保护指令不分摊派生段', () => {
    const { wanqiao, lingxiao } = COMBAT_V6_SECT_DEFINITIONS;
    const { state, events } = mixedRound({
      seed: 978, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS, ruleset: daoyouRulesetV6,
      skills: [...wanqiao.skills, ...lingxiao.skills].map(skill => skill.definition), statusDefs: [...wanqiao.statuses, ...lingxiao.statuses],
      units: [
        { id: 'song', kind: 'player', side: 0, name: '万窍', level: 120, attrs: { ...interactionAttrs, magicAtk: 650 },
          skills: [WANQIAO_SKILL_ID.Resonate], resources: [{ id: WANQIAO_RESOURCE_ID.Chime, name: '窍息', current: 7, max: 7 }] },
        { id: 'primary', kind: 'player', side: 1, slot: 0, name: '原目标', attrs: interactionAttrs },
        { id: 'sword', kind: 'player', side: 1, slot: 1, name: '红尘', level: 120, attrs: { ...interactionAttrs, speed: 240 }, skills: [LINGXIAO_SKILL_ID.Waiting] },
        { id: 'protector', kind: 'player', side: 1, slot: 2, name: '保护者', attrs: interactionAttrs },
      ],
    }, battle => {
      prepareWaiting(battle);
      battle.unit('primary').attrs.hp = 1;
    }, { song: cast(WANQIAO_SKILL_ID.Resonate, 'primary'), protector: { type: 'protect', target: 'sword' } });
    const order = events.flatMap(event => {
      if (event.type === 'mechanicTriggered' && event.mechanicId === 'wanqiao.overflow_damage') return [[event.type, event.targetId]];
      if (event.type === 'barrierChanged' && event.barrierId === waitingBarrier) return [[event.type, event.unitId]];
      if (event.type === 'damage') return [[event.type, event.targetId]];
      return [];
    });
    expect(order).toEqual([
      ['damage', 'primary'], ['mechanicTriggered', 'sword'], ['barrierChanged', 'sword'], ['damage', 'sword'],
      ['mechanicTriggered', 'protector'], ['damage', 'protector'],
    ]);
    expect(barriersOf(state.units.find(unit => unit.id === 'sword'))).toHaveLength(0);
  });

  it('保留固定伤、状态施加与百兽自身降速的固定种子战报及回放', () => {
    const { battle, input, statusDefs } = setup();
    const timeline = startReplayTimeline(battle.state, statusDefs, battle.log().length - 1);
    const from = battle.log().length;
    battle.submit('thunder', cast(fixedStrike.id, 'enemy'));
    battle.submit('judge', cast(YOUDU_SKILL_ID.Insight, 'beast'));
    battle.submit('beast', cast(XIAOYUE_SKILL_ID.ElephantSeal, 'enemy'));
    const collector = replayRound(timeline, battle.state, statusDefs, battle.log().length - 1);
    battle.lockAndResolve(collector.capture);
    const snapshot = battle.snapshot();
    collector.finish(snapshot, battle.log().length - 1);

    expect(battle.log().slice(from).map(event => {
      if (event.type === 'damage' || event.type === 'mpDamage') return [event.type, event.targetId, event.amount];
      if (event.type === 'statusApplied') return [event.type, event.unitId, event.statusId, event.duration];
      return event.type;
    })).toMatchInlineSnapshot(`
      [
        "commandAccepted",
        "commandAccepted",
        "commandAccepted",
        "commandDefaulted",
        "turnOrder",
        "actionStart",
        "actionStart",
        "mpCost",
        "hit",
        [
          "damage",
          "enemy",
          500,
        ],
        [
          "mpDamage",
          "enemy",
          25,
        ],
        "actionStart",
        "mpCost",
        [
          "statusApplied",
          "beast",
          "youdu.status.insight",
          6,
        ],
        [
          "statusApplied",
          "thunder",
          "youdu.status.insight",
          6,
        ],
        [
          "statusApplied",
          "judge",
          "youdu.status.insight",
          6,
        ],
        "actionStart",
        "mpCost",
        "hit",
        [
          "damage",
          "enemy",
          655,
        ],
        [
          "statusApplied",
          "enemy",
          "xiaoyue.status.seal",
          2,
        ],
        [
          "statusApplied",
          "beast",
          "xiaoyue.status.slow",
          3,
        ],
        [
          "statusApplied",
          "beast",
          "xiaoyue.status.rest",
          1,
        ],
        "roundEnd",
        "roundStart",
      ]
    `);

    expect(snapshot.rngState).toMatchInlineSnapshot(`1199730459`);
    expect(statusesOf(battle.unit('beast')).find(status => status.id === XIAOYUE_STATUS_ID.Slow)?.attrMods.speed).toBe(-70);
    expect(replaySeeker(timeline)(timeline.frames.length)).toMatchObject({
      units: combatV6Units(snapshot, statusDefs),
      visibleSeq: battle.log().length - 1,
    });
    expect(timeline.frames.map(frame => frame.afterEventSeq)).toMatchInlineSnapshot(`
      [
        10,
        15,
        20,
        27,
        29,
      ]
    `);

    const restored = restoreBattle(input, snapshot, [...battle.log()]);
    for (const next of [battle, restored]) {
      next.submit('thunder', cast(fixedStrike.id, 'enemy'));
      next.lockAndResolve();
    }
    expect(restored.snapshot()).toEqual(battle.snapshot());
    expect(restored.log()).toEqual(battle.log());
  });
  it('按固定种子在副目标伤害前结算寂灭首目标压制及回放', () => {
    const definition = COMBAT_V6_SECT_DEFINITIONS.daleiyin;
    const skill = definition.skills.find(entry => entry.definition.id === DALEIYIN_SKILL_ID.Bell)!.definition;
    const attrs = { maxHp: 5000, hp: 5000, maxMp: 500, mp: 500, magicAtk: 900, magicDef: 300 };
    const input: CreateBattleInput = {
      seed: 378,
      versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      ruleset: { ...daoyouRulesetV6, decideCommand: () => ({ type: 'defend' }) },
      skills: [skill],
      statusDefs: definition.statuses,
      units: [
        { id: 's', name: '大雷音', kind: 'player', side: 0, slot: 0, level: 90,
          attrs: { ...attrs, speed: 180 }, skills: [skill.id], passives: ['daleiyin.passive.bell_suppression'] },
        ...Array.from({ length: 4 }, (_, slot) => ({
          id: 'e' + slot, name: '木人' + slot, kind: 'npc' as const, side: 1 as const, slot, attrs,
        })),
      ],
    };
    const battle = createBattle(input);
    const from = battle.log().length;
    const timeline = startReplayTimeline(battle.state, definition.statuses, from - 1);
    battle.submit('s', cast(skill.id, 'e2'));
    const trace = replayRound(timeline, battle.state, definition.statuses, battle.log().length - 1);
    battle.lockAndResolve(trace.capture);
    const snapshot = battle.snapshot();
    trace.finish(snapshot, battle.log().length - 1);

    expect(battle.log().slice(from).flatMap(event => {
      if (event.type === 'damage') return [[event.type, event.targetId, event.amount]];
      if (event.type === 'statusApplied') return [[event.type, event.unitId, event.statusId]];
      return [];
    })).toMatchInlineSnapshot(`
      [
        [
          "damage",
          "e2",
          866,
        ],
        [
          "statusApplied",
          "e2",
          "daleiyin.status.strong_bell",
        ],
        [
          "damage",
          "e0",
          617,
        ],
        [
          "damage",
          "e1",
          638,
        ],
        [
          "damage",
          "e3",
          587,
        ],
      ]
    `);
    expect(snapshot.rngState).toMatchInlineSnapshot(`3031296334`);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, definition.statuses));
  });

  it('保留驭风逐人时长与舍命付血后状态和固定盾的顺序', () => {
    const { daleiyin, youdu } = COMBAT_V6_SECT_DEFINITIONS;
    const sacrifice = youdu.paths.flatMap(path => path.nodes.flatMap(node => node.grantSkills ?? []))
      .find(entry => entry.definition.id === YOUDU_SKILL_ID.Sacrifice)!.definition;
    const speed = daleiyin.skills.find(entry => entry.definition.id === DALEIYIN_SKILL_ID.Speed)!.definition;
    const attrs = { hp: 5000, maxHp: 5000, mp: 500, maxMp: 500 };
    const statusDefs = [...daleiyin.statuses, ...youdu.statuses];
    const battle = createBattle({
      seed: 214, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      ruleset: { ...daoyouRulesetV6, decideCommand: () => ({ type: 'defend' }) },
      skills: [sacrifice, speed], statusDefs,
      units: [
        { id: 's', name: '大雷音', kind: 'player', side: 0, slot: 0, level: 90, attrs: { ...attrs, speed: 190 },
          skills: [speed.id], passives: ['daleiyin.passive.more_speed', 'daleiyin.passive.long_speed'] },
        { id: 'a', name: '幽都', kind: 'player', side: 0, slot: 1, level: 90, attrs: { ...attrs, speed: 150, hp: 2200 },
          skills: [sacrifice.id], passives: ['youdu.passive.poison_master.sacrifice_barrier'] },
        { id: 't', name: '木人', kind: 'npc', side: 1, slot: 0, attrs },
      ],
    });
    battle.applyStatus('a', DALEIYIN_STATUS_ID.Guard, 4, 's');
    const start = battle.log().length;
    const timeline = startReplayTimeline(battle.state, statusDefs, start - 1);
    battle.submit('s', cast(speed.id, 'a'));
    battle.submit('a', cast(sacrifice.id, 's'));
    const trace = replayRound(timeline, battle.state, statusDefs, battle.log().length - 1);
    battle.lockAndResolve(trace.capture);
    const snapshot = battle.snapshot();
    trace.finish(snapshot, battle.log().length - 1);

    expect(battle.log().slice(start).flatMap(event => {
      if (event.type === 'hpCost') return [[event.type, event.unitId, event.amount]];
      if (event.type === 'statusApplied') return [[event.type, event.unitId, event.statusId, event.duration]];
      if (event.type === 'barrierChanged') return [[event.type, event.barrierId, event.after]];
      return [];
    })).toMatchInlineSnapshot(`
      [
        [
          "statusApplied",
          "a",
          "daleiyin.status.speed",
          6,
        ],
        [
          "statusApplied",
          "s",
          "daleiyin.status.speed",
          5,
        ],
        [
          "hpCost",
          "a",
          2000,
        ],
        [
          "statusApplied",
          "a",
          "youdu.status.sacrifice_lock",
          4,
        ],
        [
          "statusApplied",
          "s",
          "youdu.status.sacrifice",
          4,
        ],
        [
          "barrierChanged",
          "youdu.barrier.sacrifice",
          400,
        ],
        [
          "barrierChanged",
          "youdu.barrier.sacrifice",
          0,
        ],
      ]
    `);
    expect(snapshot.rngState).toBe(214);
    expect(replaySeeker(timeline)(timeline.frames.length).units).toEqual(combatV6Units(snapshot, statusDefs));
  });

  it('只提供配置即可新增神通、状态和经脉触发', () => {
    const authored = JSON.parse(`{
      "skill": {
        "id": "daleiyin.skill.practice",
        "school": "daleiyin",
        "name": "试式",
        "description": "用于校验配置组合",
        "tags": ["spell"],
        "targeting": { "side": "enemy" },
        "effects": [{
          "type": "strike", "kind": "fixed",
          "targetHpFraction": { "basis": "current", "ratio": 0.1, "cap": "5 * skillLevel" },
          "cannotKill": true,
          "afterStrike": [{
            "type": "applyStatus", "statusId": "daleiyin.status.practice",
            "duration": 2, "when": { "expression": "hpDamage > 0" }
          }]
        }, {
          "type": "strike", "kind": "spell", "coeff": 0, "power": 0,
          "beforeImpact": { "changes": [{ "selection": { "match": { "categories": ["buff"], "dispellable": true, "temporary": true },
            "order": "defense", "maxCount": 1 }, "change": { "operation": "remove", "matchReplacement": true }, "report": true }] }
        }]
      },
      "groupSpell": {
        "id": "daleiyin.skill.practice_group",
        "school": "daleiyin",
        "name": "合击试式",
        "description": "用于校验实际补位人数与共用群法",
        "tags": ["spell"],
        "targeting": { "side": "enemy", "mode": "fill", "count": 3, "maxSelected": 1 },
        "costMp": "15 * targets",
        "effects": [{
          "type": "strike", "kind": "spell", "formulaTargets": 1,
          "coeff": "(10 - targets) / 10", "power": 200, "postSplashPower": 10,
          "afterStrike": [{
            "type": "applyStatus", "statusId": "daleiyin.status.practice",
            "duration": 2, "when": { "targetStanding": true }
          }]
        }]
      },
      "passive": {
        "id": "daleiyin.passive.practice",
        "name": "试脉",
        "kind": "passive",
        "hooks": [{
          "on": "onRoundEnd",
          "aim": "self",
          "effects": [{ "type": "applyStatus", "statusId": "daleiyin.status.practice", "duration": 2 }]
        }]
      },
      "status": {
        "id": "daleiyin.status.practice", "kind": "daleiyin.status.practice",
        "name": "试印", "category": "debuff", "attrMods": { "speed": -20 }
      },
      "buff": {
        "id": "daleiyin.status.practice_guard", "kind": "daleiyin.status.practice_guard",
        "name": "试护", "category": "buff", "attrMods": { "physicalDef": 100 }
      }
    }`);
    const definition = COMBAT_V6_SECT_DEFINITIONS.daleiyin;
    const learned = { sourceMethodId: definition.methods[0].id, unlockMethodLevel: 1 };
    const learning = {
      ...SECTS_SKILL_LEARNING_DATA,
      skills: { ...SECTS_SKILL_LEARNING_DATA.skills, [authored.skill.id]: learned, [authored.groupSpell.id]: learned, [authored.passive.id]: learned },
    };
    const combat = loadDaleiyinCombat({
      ...SECTS_DALEIYIN_COMBAT_DATA,
      skills: [...SECTS_DALEIYIN_COMBAT_DATA.skills, authored.skill, authored.groupSpell],
      statuses: [...SECTS_DALEIYIN_COMBAT_DATA.statuses, authored.status, authored.buff],
    }, learning);
    const rawPaths = SECTS_DALEIYIN_PATHS_DATA.paths.map((path, index) => index ? path : {
      ...path,
      nodes: path.nodes.map((node, slot) => slot ? node : {
        ...node, passives: [...(node.passives ?? []), authored.passive.id],
        grantSkills: [...(node.grantSkills ?? []), authored.skill.id, authored.groupSpell.id],
      }),
    });
    const paths = loadDaleiyinPaths({
      ...SECTS_DALEIYIN_PATHS_DATA, paths: rawPaths,
      passives: [...SECTS_DALEIYIN_PATHS_DATA.passives, authored.passive],
    }, combat, learning);
    const progress = createEmptySectCombatProgressV6(definition.id, paths[0].id,
      Object.fromEntries(definition.methods.map(method => [method.id, 20])));
    progress.meridianDepth = 1;
    progress.meridianLoadouts[0].nodeIds = [paths[0].nodes[0].id];
    const compiled = compileSectDefinitionV6({
      definition: { ...definition, skills: combat.baseSkills, statuses: combat.statuses, paths },
      progress, characterLevel: 20,
    });
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
    const projection = compiled.projection;
    const attrs = { hp: 1000, maxHp: 1000, mp: 500, maxMp: 500 };
    const battle = createBattle({
      seed: 467, versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
      ruleset: { ...daoyouRulesetV6, decideCommand: () => ({ type: 'defend' }) },
      skills: projection.skills, statusDefs: projection.statusDefs,
      units: [
        { id: 's', name: '角色', kind: 'player', side: 0, slot: 0, attrs,
          skills: projection.activeSkillIds, passives: projection.passiveSkillIds,
          skillLevels: projection.skillLevels, skillOverrides: projection.skillOverrides },
        { id: 't', name: '木人', kind: 'npc', side: 1, slot: 0, attrs },
        { id: 'u', name: '木人', kind: 'npc', side: 1, slot: 1, attrs },
      ],
    });
    const previews = withCombatV6SkillPreviews(battle.state, projection.skills, projection.statusDefs, battle.queryCommands('s'));
    expect(previews.skillPreviews?.[authored.skill.id]?.effects).toEqual(['[[固定伤害]]取目标当前气血的10%，最多100，最低留1点气血。']);

    const groupQuote = previews.skills.find(option => option.skillId === authored.groupSpell.id);
    expect(groupQuote?.costs.mp).toBe(30);
    expect(previews.skillPreviews?.[authored.groupSpell.id]?.effects[0]).toContain('90%／80%');

    battle.applyStatus('t', authored.buff.id, 5, 't');
    battle.submit('s', cast(authored.skill.id, 't'));
    battle.lockAndResolve();
    expect(battle.unit('t').attrs.hp).toBe(899);
    const log = battle.log();
    const dispel = log.findIndex(event => event.type === 'statusRemoved' && event.statusId === authored.buff.id);
    const spell = log.findIndex(event => event.type === 'hit' && event.kind === 'spell');
    expect(dispel).toBeGreaterThanOrEqual(0);
    expect(dispel).toBeLessThan(spell);
    expect(statusesOf(battle.unit('t'))).toEqual([expect.objectContaining({ id: authored.status.id, sourceId: 's' })]);
    expect(statusesOf(battle.unit('s'))).toEqual([expect.objectContaining({ id: authored.status.id, sourceId: 's' })]);

    const before = battle.log().length;
    battle.submit('s', cast(authored.groupSpell.id, 't'));
    battle.lockAndResolve();
    expect(battle.unit('s').attrs.mp).toBe(470);
    expect(battle.log().slice(before).filter(event => event.type === 'hit' && event.sourceId === 's'))
      .toEqual(['t', 'u'].map(targetId => expect.objectContaining({ targetId, kind: 'spell' })));
    expect(statusesOf(battle.unit('u'))).toEqual([expect.objectContaining({ id: authored.status.id, sourceId: 's' })]);
  });

});
