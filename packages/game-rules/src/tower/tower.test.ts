import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import { automaticCommands } from '../combat/auto.js';
import { statusesOf } from '@daoyou/combat-core/units';
import { describe, expect, it } from 'vitest';
import { type TowerKeyFormation } from '@daoyou/game-domain/tower';
import { getTowerSeasonMeta } from './season.js';
import {
  createTowerWeek,
  type TowerWeek,
} from './weekly.js';
import type { CultivatorCondition } from '@daoyou/game-domain/condition';
import { COMBAT_V6_SECT_DEFINITIONS } from '@daoyou/game-content/sects';
import { type CombatV6SectId, type SectCombatProgressV6 } from '@daoyou/game-domain/combat';
import { createTowerHost, TowerHost } from './host.js';
import { towerReferenceBuild } from './reference-fixtures.js';
import { publishTowerWeek } from './published.js';
function player(sectId: CombatV6SectId) {
  const def = COMBAT_V6_SECT_DEFINITIONS[sectId];
  const track = { level: 0, progress: 0 };
  const condition: CultivatorCondition = {
    version: 1,
    resources: { hp: { current: 100 }, mp: { current: 40 } },
    gauges: { pillToxicity: 0 },
    tracks: {
      tempering: {
        vitality: track,
        spirit: track,
        wisdom: track,
        speed: track,
        willpower: track,
      },
      marrowWash: track,
    },
    counters: {
      longTermPillUsesByRealm: {},
      cultivationPillUsesByRealm: {},
      longevityPillUsesByRealm: {},
    },
    statuses: [],
    timestamps: { lastRecoveryAt: '2026-09-05T00:00:00.000Z' },
  };
  const sect: SectCombatProgressV6 = {
    version: 1,
    sectId,
    methods: Object.fromEntries(def.methods.map((m) => [m.id, 1])),
    activePathId: def.paths[0].id,
    meridianDepth: 0,
    meridianLoadouts: def.paths.map((p) => ({
      pathId: p.id,
      nodeIds: [],
      revision: 0,
    })) as SectCombatProgressV6['meridianLoadouts'],
  };
  return {
    cultivator: {
      id: 'player',
      name: '初入道途',
      realm: '金丹' as const,
      realm_stage: '初期' as const,
      attributes: {
        vitality: 10,
        strength: 10,
        spirit: 10,
        endurance: 10,
        speed: 10,
        willpower: 10,
      },
      condition,
    },
    sect,
    equipment: {},
    manuals: {
      version: 1 as const,
      revision: 0,
      learned: [],
      build: { slots: [] },
    },
  };
}

const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-19')));
function durablePlayer() {
  const p = player('youdu');
  p.cultivator.attributes.vitality = 10000;
  p.cultivator.condition.resources.hp.current = Number.MAX_SAFE_INTEGER;
  p.cultivator.condition.resources.mp.current = Number.MAX_SAFE_INTEGER;
  return p;
}
function defendRound(host: TowerHost) {
  host.submitGroup(
    host
      .controlledCommandOptions()
      .filter((o) => o.canSubmit)
      .map((o) => ({ unitId: o.unitId, command: { type: 'defend' as const } })),
  );
  host.resolveRound();
}
describe('幻境常驻状态与可恢复机制', () => {
  it('灵兽指令无效时整组不写入，修正后可同时提交人物和灵兽指令', () => {
    const host = createTowerHost(towerReferenceBuild('jiujie', '金丹'), '金丹', 1, {}, week, 42);
    const before = host.runtimeSnapshot();
    const pet = before.state.units.find(unit => unit.ownerId === host.playerId && !unit.flags.benched)!;
    const ownerEntry = { unitId: host.playerId, command: { type: 'recall' as const } };
    expect(() => host.submitGroup([
      ownerEntry,
      { unitId: pet.id, command: { type: 'recall' } },
    ])).toThrow('当前不能召回灵兽');
    expect(host.runtimeSnapshot()).toEqual(before);

    const petEntry = { unitId: pet.id, command: { type: 'defend' as const } };
    host.submitGroup([ownerEntry, petEntry]);
    expect(host.runtimeSnapshot().events.slice(before.events.length)).toEqual([
      { type: 'commandAccepted', ...ownerEntry },
      { type: 'commandAccepted', ...petEntry },
    ]);
  });
  it('刷新保留战中消耗，下一场读取结算后的常驻状态', () => {
    const p = durablePlayer();
    const host = createTowerHost(p, '金丹', 1, {}, week, 42);
    defendRound(host);
    const snapshot = host.runtimeSnapshot();
    const restored = new TowerHost(snapshot, snapshot);
    expect(restored.runtimeSnapshot()).toEqual(snapshot);
    expect(restored.state.units[0].attrs.hp).toBeLessThan(
      restored.state.units[0].attrs.maxHp,
    );
    const settled = restored.state.units[0].attrs;
    p.cultivator.condition.resources.hp.current = settled.hp;
    p.cultivator.condition.resources.mp.current = settled.mp;
    const next = createTowerHost(p, '金丹', 2, {}, week, 42);
    expect(next.state.units[0].attrs).toMatchObject({ hp: settled.hp, mp: settled.mp });
  });
  it('二十流派在自定义规则落空时保留完整开局，封禁全部技能时不再施法', () => {
    for (const sect of Object.keys(COMBAT_V6_SECT_DEFINITIONS) as CombatV6SectId[]) {
      for (const index of [0, 1] as const) {
        const player = towerReferenceBuild(sect, '金丹', '中期', index);
        const path = player.sect!.activePathId!;
        const host = createTowerHost(player, '金丹', 1, {}, week, 42);
        const choose = (strategy: ReturnType<typeof freezeAutoV2>) => automaticCommands(
          host.state, host.playerId, host.trace().skills, id => host.currentCommands(id),
          { statusDefs: host.trace().statusDefs, strategies: { [host.playerId]: strategy } },
        )[0].command;
        const custom = freezeAutoV2(path, {
          name: '仅对人物',
          character: { mode: 'customFirst', permissions: {}, fallback: { type: 'defend' },
            rules: [{ id: 'player', enabled: true, when: { always: true }, action: { type: 'attack' },
              target: { scope: { relation: 'enemy', life: 'standing', kind: 'player' }, where: [], order: [] } }],
          },
          beasts: { common: { mode: 'smart', permissions: {}, rules: [], fallback: { type: 'smart' } }, byInstance: {} },
        });
        expect(choose(custom), path).toEqual(choose(freezeAutoV2(path)));
        for (const skill of host.currentCommands(host.playerId).skills)
          custom.plan!.character.permissions[skill.skillId] = 'forbidden';
        expect(choose(custom).type, path).not.toBe('skill');
      }
    }
  });
  it('恢复后宗门重选遵守冻结权限，未命中自定义规则时沿用宗门策略', () => {
    const player = towerReferenceBuild('jiujie', '金丹');
    const path = player.sect!.activePathId!;
    const run = (restricted: boolean, customFirst: boolean) => {
      const host = createTowerHost({ ...player, autoStrategy: freezeAutoV2(path, {
        name: '九劫',
        character: {
          mode: customFirst ? 'customFirst' : 'sect',
          rules: [{ id: 'later', enabled: false, when: { always: true }, action: { type: 'defend' } }],
          permissions: restricted ? Object.fromEntries(
            COMBAT_V6_SECT_DEFINITIONS.jiujie.skills.map(s => [s.definition.id, 'forbidden' as const]),
          ) : {},
          fallback: { type: 'defend' },
        },
        beasts: { common: { mode: 'defend', rules: [], permissions: {}, fallback: { type: 'defend' } }, byInstance: {} },
      }) }, '金丹', 1, {}, week, 42);
      const commands = automaticCommands(host.state, host.playerId, host.trace().skills,
        id => host.currentCommands(id), { statusDefs: host.trace().statusDefs, strategies: { [host.playerId]: host.playerAutoStrategy } });
      host.submitGroup(commands);
      const snapshot = host.runtimeSnapshot();
      const restored = new TowerHost(snapshot, snapshot);
      restored.resolveRound();
      const actor = restored.state.units.find(u => u.id === host.playerId)!;
      expect(JSON.stringify(restored.runtimeSnapshot().events)).not.toContain('forbidden');
      return { command: commands[0].command, used: Object.keys(actor.skillUses ?? {}) };
    };
    const normal = run(false, false);
    expect(normal.used.length).toBeGreaterThan(0);
    expect(run(false, true)).toEqual(normal);
    expect(run(true, true)).toMatchObject({ command: { type: 'attack', reselectPolicy: path }, used: [] });
  });
  it('旧自动策略的进行中战局可以恢复并结算', () => {
    for (const version of ['combat_auto_rules_v3', undefined]) {
      const host = createTowerHost(
        {
          ...durablePlayer(),
          autoStrategy: freezeAutoV2('lingxiao.path.guiyi'),
        },
        '金丹',
        1,
        {},
        week,
        42,
      );
      const snapshot = host.runtimeSnapshot();
      snapshot.state.versions.autoPolicyVersion = version;
      const restored = new TowerHost(snapshot, snapshot);
      expect(restored.state.versions.autoPolicyVersion).toBe(version);
      expect(restored.playerAutoStrategy).toBeUndefined();
      defendRound(restored);
      expect(restored.trace().rounds).toHaveLength(1);
    }
  });
  it('首领低血阶段在回合边界触发一次，恢复后不重复', () => {
    const host = createTowerHost(durablePlayer(), '金丹', 10, {}, week, 42);
    const snap = host.runtimeSnapshot();
    const enemy = snap.state.units.find((u) => u.side === 1)!;
    enemy.attrs.hp = Math.floor(enemy.attrs.maxHp * 0.39);
    const restored = new TowerHost(snap, snap);
    defendRound(restored);
    const next = restored.runtimeSnapshot();
    const again = new TowerHost(next, next);
    defendRound(again);
    expect(
      again
        .trace()
        .events.filter(
          (e) => e.type === 'statusApplied' && e.statusId === 'tower.fury',
        ),
    ).toHaveLength(1);
    expect(
      statusesOf(again.state.units
        .find((u) => u.side === 1)!
        ).some((s) => s.id === 'tower.fury'),
    ).toBe(true);
  });
});

function formationWeek(formationId: TowerKeyFormation, floor = 10): TowerWeek {
  return {
    ...week,
    floors: week.floors.map((r) =>
      r.floor === floor
        ? { ...r, combinationId: 'mage-vital-swift', formationId }
        : r,
    ),
  };
}
describe('多敌阵容', () => {
  it('镜侍保护只绑定主敌，击杀当回合保留，下一回合减弱，刷新不重复叠层', () => {
    const host = createTowerHost(
      durablePlayer(),
      '金丹',
      10,
      {},
      formationWeek('guarded'),
      42,
    );
    const cover = (h: TowerHost) =>
      statusesOf(h.state.units
        .find((u) => u.id === 'tower.enemy.0')!
        ).find((s) => s.id === 'tower.mirror-cover')?.stacks ?? 0;
    expect(cover(host)).toBe(2);
    expect(
      host.state.units
        .filter((u) => u.id !== 'tower.enemy.0')
        .flatMap((u) => statusesOf(u))
        .some((s) => s.id === 'tower.mirror-cover'),
    ).toBe(false);
    const snapshot = host.runtimeSnapshot();
    const actor = snapshot.state.units.find((u) => u.id === host.playerId)!;
    actor.attrs.physicalAtk = 100000;
    actor.attrs.speed = 100000;
    actor.attrs.hit = 100000;
    const active = new TowerHost(snapshot, snapshot);
    active.submitGroup([
      {
        unitId: active.playerId,
        command: { type: 'attack', target: 'tower.enemy.1' },
      },
    ]);
    let sameRoundCover = 0;
    active.resolveRound((state) => {
      if (
        state.round === 1 &&
        state.units.find((u) => u.id === 'tower.enemy.1')!.attrs.hp === 0
      )
        sameRoundCover = cover(active);
    });
    expect(sameRoundCover).toBe(2);
    expect(cover(active)).toBe(1);
    const saved = active.runtimeSnapshot();
    const restored = new TowerHost(saved, saved);
    expect(cover(restored)).toBe(1);
    for (const h of [active, restored]) {
      h.submitGroup([
        {
          unitId: h.playerId,
          command: { type: 'attack', target: 'tower.enemy.2' },
        },
      ]);
      h.resolveRound();
      expect(cover(h)).toBe(0);
    }
    expect(restored.runtimeSnapshot()).toEqual(active.runtimeSnapshot());
  });
  it('治疗优先最低气血比例者，最多三次，耗尽后继续弱攻击', () => {
    const host = createTowerHost(
      durablePlayer(),
      '金丹',
      5,
      {},
      formationWeek('healer', 5),
      42,
    );
    const snap = host.runtimeSnapshot();
    const leader = snap.state.units.find((u) => u.id === 'tower.enemy.0')!;
    leader.attrs.hp = Math.floor(leader.attrs.maxHp * 0.1);
    const active = new TowerHost(snap, snap);
    for (let i = 0; i < 12; i++) defendRound(active);
    const heals = active
      .trace()
      .events.filter(
        (e) => e.type === 'heal' && e.sourceId === 'tower.enemy.1',
      );
    expect(heals).toHaveLength(3);
    expect(
      heals.every((e) => 'targetId' in e && e.targetId === leader.id),
    ).toBe(true);
    expect(
      active.state.units.find((u) => u.id === 'tower.enemy.1')!.attrs.mp,
    ).toBe(0);
    expect(
      active
        .trace()
        .rounds[11].commands.find((c) => c.unitId === 'tower.enemy.1')!.command,
    ).toMatchObject({ type: 'skill', skillId: 'tower.support-strike' });
  });
});

it('Host编译策略后冻结战斗，恢复不重新读取周策略', () => {
  const pack = publishTowerWeek(getTowerSeasonMeta(new Date('2026-09-19')));
  const required = pack.floors[0].enemies[0].traits.filter((trait) =>
    ['charge', 'limited_healing', 'guard'].includes(trait.id),
  );
  pack.floors[0].enemies[0].traits = [...required, { id: 'vital' }];
  const host = createTowerHost(
    durablePlayer(),
    '金丹',
    1,
    {},
    undefined,
    42,
    pack,
  );
  const frozenHp = host.state.units.find((u) => u.id === 'tower.enemy.0')!.attrs
    .hp;
  expect(frozenHp).toBeGreaterThan(0);
  pack.floors[0].enemies[0].traits = [];
  expect(host.state.units.find((u) => u.id === 'tower.enemy.0')!.attrs.hp).toBe(
    frozenHp,
  );
  const restored = new TowerHost(
    host.runtimeSnapshot(),
    host.runtimeSnapshot(),
  );
  expect(restored.state.units).toEqual(host.state.units);
});
