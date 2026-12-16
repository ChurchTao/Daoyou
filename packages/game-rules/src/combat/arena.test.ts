import type {
  ArenaSnapshot,
  ArenaState,
} from '@daoyou/game-domain/combat/arena';
import { ARENA_PUBLIC_VIEW } from '@daoyou/game-domain/combat/arena';
import { describe, expect, it } from 'vitest';
const ARENA_V6_PROTOCOL = 'combat_v6_arena_v1' as const;
type ArenaRuntime = ArenaState<ArenaSnapshot> & {
  protocol: typeof ARENA_V6_PROTOCOL;
};

import { EffectType, SkillTag, TargetSide } from '@daoyou/combat-core/enums';
import { TIANYAN_V6_DEFINITION } from '@daoyou/game-content/sects/tianyan';
import { huntEventsAt } from '../hunts/config.js';
import {
  arenaBattle,
  arenaCommandsReady,
  arenaEvents,
  arenaView,
  resolveArena as resolveArenaRound,
  validateArenaCommand,
} from './arena.js';
import { validateCommandGroup } from './controlled-commands.js';
import { applyUnitDelta } from './playback.js';
import { startReplayTimeline } from './replay-timeline.js';
import { combatV6ReplayView, createCombatV6Replay } from './replay.js';

function fixture(count = 8): ArenaRuntime {
  const units = Array.from({ length: count }, (_, i) => ({
    id: `u${i}`,
    name: `人物${i}`,
    kind: 'player' as const,
    side: (i % 2) as 0 | 1,
    slot: Math.floor(i / 2),
    attrs: {
      hp: 12345 + i,
      mp: 567 + i,
      physicalAtk: 200,
      physicalDef: 100,
      speed: 50,
    },
    skills: [`s${i}`],
  }));
  const skills = units.map((u, i) => ({
    id: `s${i}`,
    name: `私有技能${i}`,
    tags: [SkillTag.Support],
    targeting: { side: TargetSide.Self },
    costMp: 900,
    effects: [{ type: EffectType.Heal, power: 100 }],
  }));
  const input = { units, skills, statusDefs: [], seed: 64 };
  const battle = arenaBattle(input);
  return {
    ...input,
    timeline: startReplayTimeline(
      battle.snapshot(),
      [],
      battle.log().length - 1,
    ),
    protocol: ARENA_V6_PROTOCOL,
    battleId: 'arena',
    roomId: 'room',
    startRequestId: 'start',
    participants: units.map((u) => ({
      userId: u.id,
      cultivatorId: u.id,
      unitId: u.id,
      side: u.side,
      slot: u.slot,
    })),
    state: battle.snapshot(),
    events: [...battle.log()],
    rounds: [],
    revision: 0,
    stage: 'collecting',
    createdAt: 0,
    expiresAt: 7200000,
    deadlineAt: 30000,
    playbackEndsAt: 0,
    commands: {},
    receipts: {},
    lastResults: {},
  };
}

describe('arena public host', () => {
  it('多人战按主人是否抢先解封结算灵兽已提交指令', () => {
    for (const cleanseFirst of [true, false]) {
      const runtime = fixture(2);
      runtime.skills.push(
        {
          id: 'cleanse',
          name: '解封',
          tags: ['support'],
          targeting: { side: 'ally' },
          effects: [{ type: 'changeStatuses', selection: { match: { categories: ['control'], dispellable: true }, order: 'category' },
            change: { operation: 'remove', matchReplacement: true }, guard: 'group', fallbackSelf: true }],
        },
        {
          id: 'bite',
          name: '灵兽技能',
          tags: [],
          costMp: 5,
          targeting: { side: 'enemy' },
          effects: [{ type: 'strike', kind: 'fixed', power: 55 }],
        },
      );
      runtime.units[0].skills = ['cleanse'];
      runtime.units.push({
        id: 'pet',
        ownerId: 'u0',
        kind: 'pet',
        name: '灵兽',
        side: 0,
        slot: 2,
        attrs: { hp: 1000, mp: 50, speed: 1 },
        skills: ['bite'],
      });
      runtime.statusDefs.push({
        id: 'bind',
        kind: 'bind',
        name: '定身',
        category: 'control',
        sealScope: 'attackAndSkills',
      });
      const battle = arenaBattle({ ...runtime, state: undefined });
      battle.applyStatus('pet', 'bind', 3, 'u1');
      runtime.state = battle.snapshot();
      const petOptions = arenaView(
        runtime,
        'u0',
        0,
      ).controlledCommandOptions?.find((option) => option.unitId === 'pet');
      expect(petOptions?.skills[0]).toMatchObject({
        canPreselect: true,
        canExecuteNow: false,
        executionReasons: ['seal-attackAndSkills'],
        selectableTargetIds: ['u1'],
      });
      const petCommand = {
        type: 'skill' as const,
        skillId: 'bite',
        targets: ['u1'],
      };
      const commands = [
        {
          unitId: 'u0',
          command: cleanseFirst
            ? { type: 'skill' as const, skillId: 'cleanse', targets: ['pet'] }
            : { type: 'defend' as const },
        },
        { unitId: 'pet', command: petCommand },
      ];
      validateCommandGroup(runtime.state, 'u0', commands);
      for (const entry of commands) {
        validateArenaCommand(battle, entry.unitId, entry.command);
        runtime.commands[entry.unitId] = {
          requestId: 'group',
          command: entry.command,
        };
      }
      runtime.commands.u1 = { requestId: 'other', command: { type: 'defend' } };
      expect(arenaCommandsReady(runtime)).toBe(true);
      const next = resolveArena(runtime, 1000);
      expect(next.rounds[0].commands).toContainEqual({
        unitId: 'pet',
        command: petCommand,
      });
      expect(next.events).toContainEqual(
        expect.objectContaining(
          cleanseFirst
            ? { type: 'actionStart', unitId: 'pet', command: petCommand }
            : {
                type: 'actionFailed',
                unitId: 'pet',
                reason: 'seal-attackAndSkills',
              },
        ),
      );
      expect(next.state.units.find((unit) => unit.id === 'pet')?.attrs.mp).toBe(
        cleanseFirst ? 45 : 50,
      );
    }
  });

  it('只向控令者投影当前法印神通预览', () => {
    const runtime = fixture(2);
    const fire = TIANYAN_V6_DEFINITION.skills.find(
      (entry) => entry.definition.id === 'tianyan.skill.fire',
    )!.definition;
    runtime.skills.push(fire);
    runtime.statusDefs.push(...TIANYAN_V6_DEFINITION.statuses);
    runtime.units[0].skills = [fire.id];
    const battle = arenaBattle({
      seed: runtime.seed,
      units: runtime.units,
      skills: runtime.skills,
      statusDefs: runtime.statusDefs,
    });
    battle.applyStatus('u0', 'tianyan.status.mark.wood', 1);
    runtime.state = battle.snapshot();

    const own = arenaView(runtime, 'u0', 0);
    expect(own.commandOptions?.skillPreviews?.[fire.id]).toMatchObject({
      currentMark: '木行法印',
      reactionName: '燎原',
      nextMark: '火行法印',
    });
    expect(own.controlledCommandOptions?.[0]?.skillPreviews).toEqual(
      own.commandOptions?.skillPreviews,
    );
    expect(
      arenaView(runtime, 'u1', 0).commandOptions?.skillPreviews,
    ).toBeUndefined();
    expect(
      arenaView(runtime, ARENA_PUBLIC_VIEW, 0).commandOptions,
    ).toBeUndefined();
    expect(own.display).not.toHaveProperty('skillPreviews');
  });
  it('讨伐胜方倒地者显示个人失败，存活队友仍为胜利；擂台保留队伍胜负', () => {
    const runtime = fixture(4);
    runtime.hunt = huntEventsAt(100000)[0];
    runtime.stage = 'finished';
    runtime.terminalReason = 'battle-ended';
    runtime.state.result = { winner: 0, reason: 'wipe' };
    const fallen = runtime.state.units.find((u) => u.id === 'u0')!;
    fallen.flags.downed = true;
    fallen.attrs.hp = 0;
    expect(arenaView(runtime, 'u0', 0).outcome).toBe('defeat');
    expect(arenaView(runtime, 'u2', 0).outcome).toBe('victory');
    expect(arenaView(runtime, ARENA_PUBLIC_VIEW, 0).outcome).toBe('victory');
    fallen.flags.downed = false;
    fallen.attrs.hp = 10;
    expect(arenaView(runtime, 'u0', 0).outcome).toBe('victory');
    fallen.flags.downed = true;
    delete runtime.hunt;
    expect(arenaView(runtime, 'u0', 0).outcome).toBe('victory');
  });

  it('兼容旧自动策略快照并拒绝不兼容的战斗版本', () => {
    for (const version of ['combat_auto_rules_v3', 'combat_auto_rules_v6']) {
      const runtime = fixture(2);
      runtime.state.versions.autoPolicyVersion = version;
      expect(arenaBattle(runtime).snapshot()).toEqual(runtime.state);
      runtime.state.versions.rulesetVersion = 'daoyou_rules_v10';
      expect(() => arenaBattle(runtime)).toThrow('ARENA_VERSION_MISMATCH');
    }
  });

  it('4v4每人六只携带只展示一宠，16个行动且观众不获得替补或控制信息', () => {
    const runtime = fixture();
    const players = [...runtime.units];
    for (const player of players)
      for (let i = 0; i < 6; i++)
        runtime.units.push({
          id: `${player.id}:pet:${i}`,
          name: `灵兽${player.id}:${i}`,
          kind: 'pet',
          ownerId: player.id,
          side: player.side,
          slot: player.slot,
          benched: i > 0,
          attrs: { hp: 1000, speed: 1, physicalAtk: 1 },
        });
    const battle = arenaBattle({
      seed: runtime.seed,
      units: runtime.units,
      skills: runtime.skills,
      statusDefs: runtime.statusDefs,
    });
    runtime.state = battle.snapshot();
    runtime.events = [...battle.log()];
    runtime.timeline.unitAppearances = Object.fromEntries(
      runtime.units.map((unit) => [
        unit.id!,
        { icon: unit.ownerId ? '🐺' : 'icon:cultivator-female-avatar' },
      ]),
    );
    runtime.autoStrategies = {
      u0: {
        version: 2,
        pathId: 'youdu.path.poison_master',
        plan: {
          name: '私有观战验收',
          character: {
            mode: 'custom', rules: [], permissions: {}, fallback: { type: 'defend' },
          },
          beasts: {
            common: { mode: 'smart', rules: [], permissions: {}, fallback: { type: 'smart' } },
            byInstance: {},
          },
        },
      },
    };
    expect(runtime.state.units).toHaveLength(56);
    const view = arenaView(runtime, 'u0', 0);
    expect(view.units).toHaveLength(16);
    expect(view.controlledCommandOptions?.map((o) => o.unitId)).toEqual([
      'u0',
      'u0:pet:0',
    ]);
    expect(view.controlledCommandOptions?.[0].summonablePets).toHaveLength(5);
    expect(view.display.unitAppearances?.['u0:pet:1']).toEqual({ icon: '🐺' });
    expect(view.display.unitAppearances?.['u1:pet:1']).toBeUndefined();
    const publicView = arenaView(runtime, ARENA_PUBLIC_VIEW, 0);
    expect(Object.keys(publicView.display.unitAppearances ?? {})).toHaveLength(
      16,
    );
    expect(publicView.controlledCommandOptions).toBeUndefined();
    expect(Object.keys(publicView.display.unitNames ?? {})).toHaveLength(16);
    expect(publicView.units.every((u) => u.publicBars && !u.attributes)).toBe(
      true,
    );
    const next = resolveArena(runtime, 0);
    const publicResult = next.lastResults[ARENA_PUBLIC_VIEW];
    for (const projection of [publicView, publicResult, arenaView(runtime, 'u1', 0), next.lastResults.u1]) {
      expect(JSON.stringify(projection)).not.toMatch(/私有观战验收|autoStrategies|byInstance|permissions/);
    }
    expect(next.rounds[0].commands).toHaveLength(16);
    let shown = publicView.units;
    for (const frame of publicResult.playback!.frames)
      shown = applyUnitDelta(shown, frame);
    expect(shown).toEqual(publicResult.units);
  });

  it('archives consecutive rounds once and reproduces each participant live delta view', () => {
    let runtime = fixture();
    const id = 'c431d125-c61d-423a-9b2d-dde9dd94daac';
    runtime.participants = runtime.participants.map((p, i) => ({
      ...p,
      cultivatorId: `c431d125-c61d-423a-9b2d-dde9dd94daa${i}`,
    }));
    runtime = resolveArena(runtime, 0);
    const firstFrameCount = runtime.timeline!.frames.length;
    runtime.stage = 'collecting';
    runtime = resolveArena(runtime, 30000);
    const replay = createCombatV6Replay({
      battleId: id,
      participants: runtime.participants,
      metadata: {
        schemaVersion: 1,
        sourceType: 'arena-sparring',
        battleType: 'pvp',
        idempotencyKey: id,
        payload: { roomId: 'room' },
      },
      startedAt: new Date(0).toISOString(),
      finishedAt: new Date(60000).toISOString(),
      reason: 'expired',
      trace: {
        ...runtime,
        initialUnits: runtime.units,
        finalState: runtime.state,
      },
    });
    for (const p of runtime.participants) {
      const view = combatV6ReplayView(replay, p.cultivatorId, p.userId);
      expect(view.timeline!.frames.slice(firstFrameCount)).toEqual(
        runtime.lastResults[p.unitId].playback!.frames,
      );
      let units = view.timeline!.initialUnits;
      for (const frame of view.timeline!.frames)
        units = applyUnitDelta(units, frame);
      expect(units).toEqual(runtime.lastResults[p.unitId].units);
      expect(units.find((u) => u.id === p.unitId)?.side).toBe(0);
    }
  });

  it('strips exact post-action resources, including revival, with a continuous public cursor', () => {
    const events = arenaEvents([
      { type: 'unitRevived', unitId: 'u1', hp: 2469 },
      { type: 'mpCost', unitId: 'u1', amount: 10, mpAfter: 557 },
      {
        type: 'heal',
        sourceId: 'u0',
        targetId: 'u1',
        amount: 25,
        hpAfter: 2494,
      },
    ]);
    expect(events).toEqual([
      { seq: 0, event: { type: 'unitRevived', unitId: 'u1' } },
      {
        seq: 1,
        event: { type: 'heal', sourceId: 'u0', targetId: 'u1', amount: 25 },
      },
    ]);
  });

  it('stops at round 100 with a draw and rejects mismatched checkpoint versions', () => {
    const runtime = fixture(2);
    runtime.state.round = 100;
    for (const unit of runtime.state.units)
      runtime.commands[unit.id] = {
        requestId: unit.id,
        command: { type: 'defend' },
      };
    const next = resolveArena(runtime, 1000);
    expect(next.stage).toBe('finished');
    expect(next.state.result?.winner).toBe('draw');
    runtime.state.versions = {
      ...runtime.state.versions,
      rulesetVersion: 'daoyou_rules_v5',
    };
    expect(() => arenaBattle(runtime)).toThrow('ARENA_VERSION_MISMATCH');
  });
});

function resolveArena(runtime: ArenaRuntime, now: number): ArenaRuntime {
  return resolveArenaRound(runtime, now, arenaView);
}
