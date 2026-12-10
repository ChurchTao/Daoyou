import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import type { Command, CreateBattleInput } from '@daoyou/combat-core/types';
import {
  loadDaleiyinCombat, loadDaleiyinPaths, SECTS_DALEIYIN_COMBAT_DATA,
  SECTS_DALEIYIN_PATHS_DATA, SECTS_SKILL_LEARNING_DATA,
} from '@daoyou/game-content/authoring/sects';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { DALEIYIN_SKILL_ID, DALEIYIN_STATUS_ID } from '@daoyou/game-content/sects/daleiyin';
import { JIUJIE_SKILL_ID } from '@daoyou/game-content/sects/jiujie';
import { XIAOYUE_SKILL_ID, XIAOYUE_STATUS_ID } from '@daoyou/game-content/sects/xiaoyue';
import { YOUDU_SKILL_ID } from '@daoyou/game-content/sects/youdu';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS } from '@daoyou/game-domain/combat';
import { describe, expect, it } from 'vitest';
import { daoyouRulesetV6 } from '../combat/daoyou/index.js';
import { withCombatV6SkillPreviews } from '../combat/skill-previews.js';
import { combatV6Units } from '../combat/presentation.js';
import { replayRound, replaySeeker, startReplayTimeline } from '../combat/replay-timeline.js';

import { createEmptySectCombatProgressV6 } from './build-state.js';
import { compileSectDefinitionV6 } from './compiler.js';

const cast = (skillId: string, ...targets: string[]): Command => ({ type: 'skill', skillId, targets });
const setup = () => {
  const { jiujie, youdu, xiaoyue } = COMBAT_V6_SECT_DEFINITIONS;
  const attrs = { maxHp: 5000, hp: 5000, maxMp: 500, mp: 500, physicalAtk: 600 };
  const statusDefs = [...jiujie.statuses, ...youdu.statuses, ...xiaoyue.statuses];
  const input: CreateBattleInput = {
    seed: 316,
    versions: COMBAT_V6_CHARACTER_BUILD_VERSIONS,
    ruleset: { ...daoyouRulesetV6, decideCommand: () => ({ type: 'defend' }) },
    skills: [...jiujie.skills, ...youdu.skills, ...xiaoyue.skills].map(entry => entry.definition),
    statusDefs,
    units: [
      { id: 'thunder', name: '九劫', kind: 'player', side: 0, slot: 0, level: 120,
        attrs: { ...attrs, speed: 160 }, skills: [JIUJIE_SKILL_ID.FiveThunder],
        passives: ['jiujie.passive.mobile.thunder.3.2'] },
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
  it('保留固定伤、状态施加与百兽自身降速的固定种子战报及回放', () => {
    const { battle, input, statusDefs } = setup();
    const timeline = startReplayTimeline(battle.state, statusDefs, battle.log().length - 1);
    const from = battle.log().length;
    battle.submit('thunder', cast(JIUJIE_SKILL_ID.FiveThunder, 'enemy'));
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
          440,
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
        "roundEnd",
        "roundStart",
      ]
    `);

    expect(snapshot.rngState).toMatchInlineSnapshot(`3031296272`);
    expect(battle.unit('beast').statuses.find(status => status.id === XIAOYUE_STATUS_ID.Slow)?.attrMods.speed).toBe(-70);
    expect(replaySeeker(timeline)(timeline.frames.length)).toMatchObject({
      units: combatV6Units(snapshot, statusDefs),
      visibleSeq: battle.log().length - 1,
    });
    expect(timeline.frames.map(frame => frame.afterEventSeq)).toMatchInlineSnapshot(`
      [
        10,
        15,
        20,
        26,
        28,
      ]
    `);

    const restored = restoreBattle(input, snapshot, [...battle.log()]);
    for (const next of [battle, restored]) {
      next.submit('thunder', cast(JIUJIE_SKILL_ID.FiveThunder, 'enemy'));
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
          1005,
        ],
        [
          "statusApplied",
          "e2",
          "daleiyin.status.strong_bell",
        ],
        [
          "damage",
          "e0",
          716,
        ],
        [
          "damage",
          "e1",
          740,
        ],
        [
          "damage",
          "e3",
          681,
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
          "type": "fixedHit",
          "targetHpFraction": { "basis": "current", "ratio": 0.1, "cap": "5 * skillLevel" },
          "cannotKill": true,
          "afterStrike": [{
            "type": "applyStatus", "statusId": "daleiyin.status.practice",
            "duration": 2, "when": { "expression": "hpDamage > 0" }
          }]
        }, {
          "type": "spellHit", "coeff": 0, "power": 0,
          "beforeImpact": { "dispel": { "maxCount": 1, "defensiveFirst": true } }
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
      skills: { ...SECTS_SKILL_LEARNING_DATA.skills, [authored.skill.id]: learned, [authored.passive.id]: learned },
    };
    const combat = loadDaleiyinCombat({
      ...SECTS_DALEIYIN_COMBAT_DATA,
      skills: [...SECTS_DALEIYIN_COMBAT_DATA.skills, authored.skill],
      statuses: [...SECTS_DALEIYIN_COMBAT_DATA.statuses, authored.status, authored.buff],
    }, learning);
    const rawPaths = SECTS_DALEIYIN_PATHS_DATA.paths.map((path, index) => index ? path : {
      ...path,
      nodes: path.nodes.map((node, slot) => slot ? node : {
        ...node, passives: [authored.passive.id], grantSkills: [authored.skill.id],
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
      ],
    });
    const previews = withCombatV6SkillPreviews(battle.state, projection.skills, projection.statusDefs, battle.queryCommands('s'));
    expect(previews.skillPreviews?.[authored.skill.id]?.effects).toEqual(['固定伤害取目标当前气血的 10%，最多 100，最低留 1 点气血。']);

    battle.applyStatus('t', authored.buff.id, 5, 't');
    battle.submit('s', cast(authored.skill.id, 't'));
    battle.lockAndResolve();
    expect(battle.unit('t').attrs.hp).toBe(899);
    const log = battle.log();
    const dispel = log.findIndex(event => event.type === 'statusRemoved' && event.statusId === authored.buff.id);
    const spell = log.findIndex(event => event.type === 'hit' && event.kind === 'spell');
    expect(dispel).toBeGreaterThanOrEqual(0);
    expect(dispel).toBeLessThan(spell);
    expect(battle.unit('t').statuses).toEqual([expect.objectContaining({ id: authored.status.id, sourceId: 's' })]);
    expect(battle.unit('s').statuses).toEqual([expect.objectContaining({ id: authored.status.id, sourceId: 's' })]);
  });

});
