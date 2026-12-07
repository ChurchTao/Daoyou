import { describe, expect, it } from 'vitest';
import { parseCombatV6Replay } from '@daoyou/game-domain/combat/replay';
import { projectReplayUnits } from './arena.js';
import { combatV6Units } from './presentation.js';
import {
  presentationBattle,
  presentationScenarios,
} from './presentation-fixtures.js';
import { combatV6ReplayView, createCombatV6Replay } from './replay.js';
import {
  replayRound,
  replaySeeker,
  startReplayTimeline,
} from './replay-timeline.js';

const id = 'c431d125-c61d-423a-9b2d-dde9dd94daac';
function record(scenario: (typeof presentationScenarios)[number]) {
  const { battle, input } = presentationBattle(scenario);
  const statuses = input.statusDefs ?? [];
  const timeline = startReplayTimeline(
    battle.snapshot(),
    statuses,
    battle.log().length - 1,
  );
  const recording = replayRound(
    timeline,
    battle.snapshot(),
    statuses,
    battle.log().length - 1,
  );
  const snapshots = [timeline.initialUnits];
  battle.lockAndResolve((state, seq) => {
    recording.capture(state, seq);
    snapshots.push(combatV6Units(state, statuses));
  });
  recording.finish(battle.snapshot(), battle.log().length - 1);
  snapshots.push(combatV6Units(battle.snapshot(), statuses));
  const replay = createCombatV6Replay({
    battleId: id,
    participants: [
      { userId: 'user', cultivatorId: id, unitId: 'unit-0', side: 0, slot: 0 },
    ],
    metadata: {
      schemaVersion: 1,
      sourceType: 'training-room',
      battleType: 'training',
      idempotencyKey: id,
      payload: { encounterId: 'fixture', tier: 60 },
    },
    startedAt: new Date(0).toISOString(),
    finishedAt: new Date(1000).toISOString(),
    reason: 'expired',
    trace: {
      seed: input.seed!,
      initialUnits: input.units,
      skills: input.skills ?? [],
      statusDefs: statuses,
      rounds: [],
      events: [...battle.log()],
      finalState: battle.snapshot(),
      timeline,
    },
  });
  return { replay, snapshots, battle };
}
describe('historical presentation replay', () => {
  it('preserves frozen status descriptions through projection, deltas and archive parsing while accepting older timelines', () => {
    const { replay } = record('16-status');
    const parsed = parseCombatV6Replay(JSON.parse(JSON.stringify(replay)));
    const view = combatV6ReplayView(parsed, id, 'user');
    const statuses = view.timeline.frames.flatMap((frame) =>
      frame.updates.flatMap((update) => update.set.statuses ?? []),
    );
    const guards = statuses.filter((status) => status.id === 'guard');
    expect(guards.length).toBeGreaterThan(0);
    for (const status of guards) {
      expect(status.description).toBe(replay.statusDefs[0].description);
      expect(status).not.toHaveProperty('attrMods');
      expect(status).not.toHaveProperty('sourceId');
    }
    expect(
      statuses.some((status) => status.id === 'swift' && !status.description),
    ).toBe(true);

    const legacy = structuredClone(replay);
    for (const frame of legacy.timeline.frames)
      for (const update of frame.updates)
        for (const status of update.set.statuses ?? []) delete status.description;
    expect(() => parseCombatV6Replay(legacy)).not.toThrow();
  });

  it('seeks a long timeline across evicted checkpoints and equal public cursors', () => {
    const { replay } = record('1v3');
    const timeline = replay.timeline!;
    const unit = timeline.initialUnits[0];
    timeline.frames = Array.from({ length: 1600 }, (_, i) => ({
      afterEventSeq: timeline.fromEventSeq + Math.floor(i / 2),
      round: Math.floor(i / 16) + 1,
      updates: [{ id: unit.id, set: { hp: i } }],
    }));
    const seek = replaySeeker(timeline);
    for (const index of [1600, 0, 33, 1024, 800, 1600, 1]) {
      const position = seek(index);
      expect(position.units[0].hp).toBe(index ? index - 1 : unit.hp);
      expect(position.units[1]).toBe(timeline.initialUnits[1]);
    }
  });
  it('reconstructs each observed action, round end and seek', () => {
    for (const scenario of presentationScenarios) {
      const { replay, snapshots, battle } = record(scenario);
      const parsed = parseCombatV6Replay(JSON.parse(JSON.stringify(replay)));
      expect(parsed.replayVersion).toBe('combat_v6_replay_v2');
      const view = combatV6ReplayView(parsed, id, 'user');
      const seek = replaySeeker(view.timeline!);
      for (let index = 0; index <= view.timeline!.frames.length; index++)
        expect(seek(index).units).toEqual(
          projectReplayUnits(snapshots[index], 'unit-0', 0),
        );
      for (const index of [0, 3, 1, view.timeline!.frames.length, 0])
        expect(seek(index).units).toEqual(
          projectReplayUnits(
            snapshots[Math.min(index, snapshots.length - 1)],
            'unit-0',
            0,
          ),
        );
      expect(seek(view.timeline!.frames.length).units).toEqual(view.units);
      const control = presentationBattle(scenario).battle;
      control.lockAndResolve();
      expect(battle.snapshot()).toEqual(control.snapshot());
      expect(battle.log()).toEqual(control.log());
    }
  });
  it('rejects legacy, incomplete or unknown formats and corrupt deltas', () => {
    const { replay } = record('1v3');
    const { timeline, display, ...legacy } = replay;
    expect(() =>
      parseCombatV6Replay({
        ...legacy,
        replayVersion: 'combat_v6_replay_v1',
      }),
    ).toThrow();
    expect(() => parseCombatV6Replay(legacy)).toThrow();
    expect(() =>
      parseCombatV6Replay({ ...replay, replayVersion: 'future' }),
    ).toThrow();
    replay.timeline!.frames[0].updates.push({ id: 'missing', set: { hp: 0 } });
    expect(() => combatV6ReplayView(replay, id, 'user')).toThrow();
    expect(timeline).toBeDefined();
    expect(display).toBeDefined();
  });
});
