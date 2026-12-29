import { statusesOf } from '@daoyou/combat-core/units';
import {
  EXORCISM_ENCOUNTER_PACK,
  EXORCISM_REWARD_PACK,
} from '@daoyou/game-content/dungeon/exorcism';
import {
  type ExorcismBossId,
  type ExorcismRunState,
} from '@daoyou/game-domain/dungeon/exorcism';
import { describe, expect, it } from 'vitest';
import { automaticCommands } from '../../combat/auto.js';
import { towerReferenceBuild } from '../../tower/reference-fixtures.js';
import { createExorcismHost, ExorcismHost } from './host.js';
import {
  planExorcismSearchReward,
  planExorcismSettlement,
  planExorcismWinReward,
} from './rewards.js';
import {
  applyExorcismBattle,
  applyExorcismSupply,
  createExorcismRun,
  exorcismCurrentStage,
  retreatExorcism,
} from './state.js';

const CONTEXT = {
  mapRealm: '金丹',
  playerRealm: '金丹',
  difficultyTier: 'normal',
} as const;

function baseRun(wins = 0): ExorcismRunState {
  return {
    bossId: 'broken_vein',
    lineageId: 'earth',
    countered: false,
    phase: 'battle',
    wins,
    supplies: [],
  };
}

describe('除祟流程', () => {
  it('胜场推进到补给，胜第四场结束并评级', () => {
    let run = baseRun();
    for (const stage of [1, 2, 3]) {
      expect(exorcismCurrentStage(run)).toBe(stage);
      run = applyExorcismBattle(run, {
        victory: true,
        hpRatio: 0.8,
      });
      expect(run.phase).toBe('supply');
      run = applyExorcismSupply(run, 'search');
      expect(run.phase).toBe('battle');
    }
    run = applyExorcismBattle(run, { victory: true, hpRatio: 0.8 });
    expect(run).toMatchObject({
      phase: 'finished',
      endReason: 'cleared',
      grade: 'S',
      wins: 4,
    });
  });

  it('人物倒地、灵兽收尾算胜，胜首领只能 A', () => {
    const next = applyExorcismBattle(baseRun(1), {
      victory: true,
      hpRatio: 0.0,
    });
    expect(next).toMatchObject({ wins: 2, phase: 'supply' });
    const boss = applyExorcismBattle(baseRun(3), {
      victory: true,
      hpRatio: 0.0,
    });
    expect(boss.grade).toBe('A');
  });

  it('只有补给时才能选择补给，结束后不能再收手，防止重复提交', () => {
    expect(() => applyExorcismSupply(baseRun(1), 'rest')).toThrow();
    expect(() => retreatExorcism(retreatExorcism(baseRun(1), 0.5), 0.5)).toThrow();
    const supply = applyExorcismBattle(baseRun(1), {
      victory: true,
      hpRatio: 0.5,
    });
    expect(() =>
      applyExorcismBattle(supply, { victory: true, hpRatio: 0.5 }),
    ).toThrow();
    expect(retreatExorcism(supply, 0.5)).toMatchObject({
      endReason: 'retreated',
      grade: 'C',
    });
  });
});

describe('首领抽取', () => {
  it('开局冻结克星判定', () => {
    const run = createExorcismRun({
      seed: 3,
      lineageId: 'earth',
      isCountered: () => true,
    });
    expect(run.countered).toBe(true);
    expect(run.phase).toBe('battle');
  });
});

function fight(host: ExorcismHost, maxRounds = 60) {
  let rounds = 0;
  while (!host.finished && rounds < maxRounds) {
    const input = host.runtimeSnapshot().input;
    host.submitGroup(
      automaticCommands(
        host.state,
        host.playerId,
        input.skills ?? [],
        (id) => host.currentCommands(id),
        {
          statusDefs: input.statusDefs,
        },
      ),
    );
    host.resolveRound();
    rounds += 1;
  }
  return rounds;
}

function hostFor(
  bossId: ExorcismBossId,
  wins = 3,
) {
  return createExorcismHost(
    towerReferenceBuild('jiujie', '金丹', '中期'),
    { realm: '金丹', tier: 'normal' },
    { bossId, lineageId: 'grass', wins },
    11,
  );
}

function tanky(host: ExorcismHost) {
  const snapshot = host.runtimeSnapshot();
  for (const unit of snapshot.input.units)
    if (unit.side === 1 && unit.attrs) {
      unit.attrs.hp = 10_000_000;
      unit.attrs.maxHp = 10_000_000;
    }
  return new ExorcismHost({
    version: snapshot.version,
    playerId: snapshot.playerId,
    input: snapshot.input,
  });
}

describe('除祟战斗', () => {
  it('每场读取常驻人物与灵兽的气血法力', () => {
    const player = towerReferenceBuild('jiujie', '金丹', '中期');
    const pet = player.beasts!.beasts[0];
    pet.vitals = { hp: 41, mp: 22 };
    player.cultivator.condition!.resources.hp.current = 123;
    player.cultivator.condition!.resources.mp.current = 45;
    for (const wins of [0, 1]) {
      const host = createExorcismHost(player, { realm: '金丹', tier: 'normal' },
        { bossId: 'broken_vein', lineageId: 'earth', wins }, 1);
      expect(host.state.units.find((unit) => unit.id === host.playerId)?.attrs)
        .toMatchObject({ hp: 123, mp: 45 });
      expect(host.state.units.find((unit) => unit.id === `beast:${pet.id}`)?.attrs)
        .toMatchObject({ hp: 41, mp: 22 });
    }
  });

  it('快照可恢复，恢复后继续行动方案', () => {
    const host = hostFor('withered_vine');
    fight(host, 2);
    const snapshot = host.runtimeSnapshot();
    const restored = new ExorcismHost(snapshot, snapshot);
    expect(restored.state.round).toBe(host.state.round);
    fight(restored, 1);
    expect(restored.state.round).toBeGreaterThanOrEqual(host.state.round);
  });

  it.each([
    ['boss', [], 10],
    ['easy', ['assistant.sumuzhe'], 10],
    ['normal', ['assistant.sumuzhe'], 9],
    ['hard', ['assistant.sumuzhe'], 8],
    ['elite', ['assistant.sumuzhe'], 7],
    ['boss', ['assistant.sumuzhe'], 6],
  ] as const)('%s %j 快照恢复后第 %i 回合末首次触发祟蚀', (tier, slots, start) => {
    const snapshotHost = tanky(createExorcismHost(
      towerReferenceBuild('jiujie', '金丹', '中期'),
      { realm: '金丹', tier },
      { bossId: 'mirror_lord', lineageId: 'grass', wins: 3 },
      11,
      slots,
    ));
    const snapshot = snapshotHost.runtimeSnapshot();
    for (const unit of snapshot.input.units) {
      if (unit.side !== 1 || !unit.attrs) continue;
      unit.attrs.physicalAtk = 1;
      unit.attrs.magicAtk = 1;
    }
    const player = snapshot.input.units.find(
      (u) => u.id === snapshot.playerId,
    )!;
    player.attrs = { ...player.attrs, hp: 1_000_000, maxHp: 1_000_000 };
    const initial = new ExorcismHost({
      version: snapshot.version,
      playerId: snapshot.playerId,
      input: snapshot.input,
    });
    fight(initial, start - 1);
    const saved = initial.runtimeSnapshot();
    const host = new ExorcismHost(saved, saved);
    const before = host.state.units.find((u) => u.id === host.playerId)!.attrs
      .hp;
    const marked = () =>
      statusesOf(host.state.units
        .find((u) => u.id === host.playerId)!
        ).some((s) => s.id === 'exorcism.corrosion.mark');
    expect(marked()).toBe(false);
    fight(host, 1);
    const after = host.state.units.find((u) => u.id === host.playerId)!.attrs
      .hp;
    expect(before - after).toBeGreaterThanOrEqual(
      1_000_000 * EXORCISM_ENCOUNTER_PACK.corrosion.hpRatio - 1,
    );
    expect(marked()).toBe(true);
  });

  it('自动战斗能打完一整局并产生合法资源', () => {
    const player = towerReferenceBuild('tianyan', '金丹', '后期');
    let run = baseRun();
    while (run.phase !== 'finished') {
      if (run.phase === 'supply') {
        run = applyExorcismSupply(run, 'rest');
        continue;
      }
      const host = createExorcismHost(
        player,
        { realm: '金丹', tier: 'normal' },
        run,
        40 + run.wins,
      );
      fight(host);
      expect(host.finished).toBe(true);
      run = applyExorcismBattle(run, {
        victory: host.trace().outcome === 'victory',
        hpRatio: host.finalHpRatio(),
      });
    }
    expect(run.wins).toBeGreaterThan(0);
    expect(run.supplies.length).toBeLessThanOrEqual(3);
  });
});

describe('除祟奖励', () => {
  it('评级越高奖励越多，败退打折而收手不打折', () => {
    const order = ['D', 'C', 'B', 'A', 'S'] as const;
    for (let i = 1; i < order.length; i += 1)
      expect(
        EXORCISM_REWARD_PACK.grades[order[i]].dailyExpFraction,
      ).toBeGreaterThan(
        EXORCISM_REWARD_PACK.grades[order[i - 1]].dailyExpFraction,
      );
    const retreated = planExorcismSettlement(5, 'B', 'retreated', 45, CONTEXT);
    const defeated = planExorcismSettlement(5, 'B', 'defeated', 45, CONTEXT);
    expect(defeated.experience).toBe(Math.floor(retreated.experience * 0.8));
    expect(defeated.spiritStones).toBeLessThan(retreated.spiritStones);
  });

  it('同种子重试不重抽，不同场次相互独立', () => {
    expect(planExorcismWinReward(9, 2, 45, CONTEXT)).toEqual(
      planExorcismWinReward(9, 2, 45, CONTEXT),
    );
    expect(planExorcismSearchReward(9, 1, 45, CONTEXT)).toEqual(
      planExorcismSearchReward(9, 1, 45, CONTEXT),
    );
    expect(planExorcismWinReward(9, 2, 45, CONTEXT).key).not.toBe(
      planExorcismWinReward(9, 3, 45, CONTEXT).key,
    );
  });
});
