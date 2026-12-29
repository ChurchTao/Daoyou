import { BREAKTHROUGH_CHALLENGES } from '@daoyou/game-content/combat/breakthrough';
import { TRAINING_ENCOUNTER_ID } from '@daoyou/game-content/combat/training';
import type { CombatV6EncounterTraceV1 } from '@daoyou/game-domain/combat';
import { REINFORCEMENT_TAG } from '@daoyou/game-domain/combat/enemies';
import type { TowerBlessings } from '@daoyou/game-domain/tower';
import { expect, it } from 'vitest';
import { createBaixiaoExaminerHost } from '../dungeon/exorcism/host.js';
import { buildTowerBlessingChoices } from '../tower/helpers.js';
import { createTowerHost, TowerHost } from '../tower/host.js';
import { towerReferenceBuild } from '../tower/reference-fixtures.js';
import { getTowerSeasonMeta } from '../tower/season.js';
import { createTowerWeek } from '../tower/weekly.js';
import { automaticCommands } from './auto.js';
import {
  BreakthroughHost,
  createBreakthroughHost,
} from './breakthrough/host.js';
import {
  createCombatV6TrainingHostV1,
  restoreCombatV6TrainingHostV1,
  type CombatV6PveHostSession,
} from './encounter/host.js';
import { planReinforcements } from './enemies/formations.js';
import { createSectBattleHost, freezeSectNpcOpponent } from './sect/host.js';

type Host = CombatV6PveHostSession & {
  trace(): Pick<CombatV6EncounterTraceV1, 'skills' | 'statusDefs'>;
};
const party = ['assistant.sumuzhe', 'assistant.huolinger', 'assistant.yuanyao'];
function step(host: Host) {
  const { skills, statusDefs } = host.trace();
  const commands = automaticCommands(
    host.state,
    host.playerId,
    skills,
    (id) => host.currentCommands(id),
    { statusDefs },
  );
  if (commands.length) host.submitGroup(commands);
  host.resolveRound();
}
function finish(host: Host) {
  for (let i = 0; i < 80 && !host.finished; i++) step(host);
  expect(host.finished).toBe(true);
}
function check(host: Host, n: number, count: number) {
  const units = host.state.units;
  expect(units.filter((u) => u.id.startsWith('assistant.'))).toHaveLength(n);
  expect(units.filter((u) => u.side === 1)).toHaveLength(count);
  for (const u of units.filter((u) => u.tags.includes(REINFORCEMENT_TAG))) {
    expect(u.skills).toEqual([]);
    expect(u.passives).toEqual([]);
  }
}
function enemyStats(host: Host) {
  return host.state.units
    .filter((u) => u.side === 1)
    .map((u) =>
      [u.name, u.attrs.maxHp, u.attrs.physicalAtk, u.attrs.speed].join('/'),
    )
    .join(' ');
}

it('满编核心与增援的气血、物攻、速度及轮换顺序', () => {
  const player = towerReferenceBuild('bailu');
  const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
  expect(
    [
      ...(['mine_patrol', 'weekly_bounty_battle'] as const).map((key) =>
        createSectBattleHost(
          player,
          freezeSectNpcOpponent(key, 60),
          'persistent',
          17,
          party,
        ),
      ),
      createBaixiaoExaminerHost(player, 17, party),
      createBreakthroughHost(player, 'heart_demon_nascent', false, 17, party),
      ...[1, 2, 5, 20].map((floor) =>
        createTowerHost(player, '金丹', floor, {}, week, 42, undefined, party),
      ),
    ].map(enemyStats),
  ).toMatchInlineSnapshot(`
    [
      "岩牙矿兽/5418/678/293 幼年矿兽/378/522/293 幼年矿兽/378/522/293",
      "悬赏修士/14310/1234/293 持刀随从/3047/747/293 护身随从/3656/747/249 持刀随从/3047/747/293",
      "百晓考官/4158/594/255 随堂弟子/378/446/255 随堂弟子/378/446/255",
      "照妄影/14969/795/293 劫影/1604/541/293 劫影/1604/541/293 劫影/1604/541/293",
      "负碑蜃卫/7655/597/242 幻影力士/2157/451/191 幻影刺客/1245/456/319",
      "负碑蜃卫/3923/516/242 负碑蜃卫/3923/516/242 幻影刺客/1635/453/319 幻影剑侍/1853/456/242",
      "照影镜主/10192/704/281 执灯幻侍/3495/478/217 幻影力士/4190/477/191 幻影刺客/2417/487/319",
      "负碑蜃卫/10410/844/242 镜侍/2789/481/217 镜侍/2787/481/217 幻影刀客/1657/495/255 幻影力士/2154/489/191",
    ]
  `);
});

it('考官与宗门按有效席位分档，悬赏不改写冻结目标，长老与小比不接入', () => {
  const player = towerReferenceBuild('bailu');
  for (const key of [
    'mine_patrol',
    'weekly_bounty_battle',
    'elder_trial',
    'weekly_tournament',
  ] as const) {
    const opponent = freezeSectNpcOpponent(key, 60);
    const frozen = structuredClone(opponent);
    for (let n = 0; n <= 3; n++) {
      const slots = party.slice(0, n);
      const host = createSectBattleHost(
        player,
        opponent,
        'persistent',
        17,
        slots,
      );
      const mine = key === 'mine_patrol';
      const bounty = key === 'weekly_bounty_battle';
      check(
        host,
        mine || bounty ? n : 0,
        mine ? [1, 2, 2, 3][n] : bounty ? n + 1 : 1,
      );
      finish(host);
      expect(opponent).toEqual(frozen);
      if (mine) {
        const exam = createBaixiaoExaminerHost(player, 17, slots);
        check(exam, n, [1, 2, 2, 3][n]);
        finish(exam);
      }
    }
  }
});
it('八场破境试炼保留清心、核心技能与快照，空席不增援', () => {
  for (const key of Object.keys(
    BREAKTHROUGH_CHALLENGES,
  ) as (keyof typeof BREAKTHROUGH_CHALLENGES)[]) {
    const player = towerReferenceBuild(
      'lingxiao',
      BREAKTHROUGH_CHALLENGES[key].fromRealm,
      '圆满',
    );
    const base = createBreakthroughHost(player, key, true, 17);
    const host = createBreakthroughHost(player, key, true, 17, [
      party[0],
      null,
      party[1],
    ]);
    check(host, 2, 3);
    const boss = (h: BreakthroughHost) =>
      h.state.units.find((u) => u.side === 1 && u.slot === 0)!;
    expect(boss(host).attrs.maxHp).toBe(
      Math.round(boss(base).attrs.maxHp * 2.25),
    );
    expect(boss(host).passives).toEqual(boss(base).passives);
    const surge = 'breakthrough.surge';
    expect(boss(base).skills).not.toContain(surge);
    const empty = createBreakthroughHost(player, key, true, 17, [
      null,
      null,
      null,
    ]);
    expect(empty.runtimeSnapshot().input).toEqual(base.runtimeSnapshot().input);
    const input = host.runtimeSnapshot().input;
    const enemyId = boss(host).id;
    expect(input.enemyPlans[enemyId].actions[0]).toMatchObject({
      skill: surge,
      round: { every: 3, offset: 0 },
    });
    expect(input.unitAppearances?.[enemyId].enemyHints?.actions[0]).toContain(
      '劫潮',
    );
    expect(input.enemyPlans[enemyId].actions[1]).toMatchObject({
      skill: surge,
      fromRound: 15,
    });
    expect(input.enemyPlans[enemyId].actions.slice(2)).toEqual(
      base.runtimeSnapshot().input.enemyPlans[enemyId].actions,
    );
    if (key === 'heart_demon_nascent')
      expect(
        boss(createBreakthroughHost(player, key, false, 17, party.slice(0, 2)))
          .attrs.maxHp,
      ).toBeGreaterThan(boss(host).attrs.maxHp);
    step(host);
    const snapshot = host.runtimeSnapshot();
    const restored = new BreakthroughHost(snapshot, snapshot);
    finish(host);
    finish(restored);
    expect(restored.state).toEqual(host.state);
  }
});
it('蜃楼保留周阵，最多补至五人，祝福只作用于原有对象', () => {
  const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
  expect(planReinforcements('towerBoss', 4, 4)).toMatchObject({
    count: 1,
    coreHp: expect.closeTo(1.6),
    coreOutput: expect.closeTo(1.33),
  });
  for (const floor of [1, 5, 20]) {
    const player = towerReferenceBuild('jiujie');
    const solo = createTowerHost(player, '金丹', floor, {}, week, 42);
    const host = createTowerHost(
      player,
      '金丹',
      floor,
      { might: 3 },
      week,
      42,
      undefined,
      party,
    );
    const core = solo.state.units.filter((u) => u.side === 1);
    const snapshot = host.runtimeSnapshot();
    expect(snapshot.input.enemyPlans).toMatchObject(
      solo.runtimeSnapshot().input.enemyPlans,
    );
    check(host, 3, Math.min(5, core.length + (floor === 20 ? 3 : 2)));
    const plain = createTowerHost(
      player,
      '金丹',
      floor,
      {},
      week,
      42,
      undefined,
      party,
    );
    const helpers = (battle: TowerHost) =>
      battle.state.units
        .filter((u) => u.id.startsWith('assistant.'))
        .map((u) => u.attrs);
    expect(helpers(host)).toEqual(helpers(plain));
    const restored = new TowerHost(snapshot, snapshot);
    finish(restored);
    finish(host);
    expect(restored.state).toEqual(host.state);
  }
});
it('通用训练可携带阵容并恢复，三项专项训练始终保留教学友军', () => {
  for (const encounterId of Object.values(TRAINING_ENCOUNTER_ID)) {
    const result = createCombatV6TrainingHostV1(
      { encounterId, player: towerReferenceBuild('bailu'), tier: 60, seed: 17 },
      party,
    );
    if (!result.ok) throw Error(JSON.stringify(result.diagnostics));
    const host = result.host;
    const n = encounterId.includes('support-') ? 0 : 3;
    expect(
      host.state.units.filter((u) => u.id.startsWith('assistant.')),
    ).toHaveLength(n);
    step(host);
    const restored = restoreCombatV6TrainingHostV1(host.runtimeSnapshot());
    if (!restored.ok) throw Error('恢复失败');
    if (!host.finished) {
      step(host);
      step(restored.host);
    }
    expect(restored.host.state).toEqual(host.state);
  }
});

it('四门派同种子对照各人数档，日常与破境、蜃楼的实战都能推进至终局', () => {
  const week = createTowerWeek(getTowerSeasonMeta(new Date('2026-09-23')));
  const samples = new Map<string, number[]>();
  for (const sect of ['lingxiao', 'bailu', 'jiujie', 'tianyan'] as const) {
    const player = towerReferenceBuild(sect, '金丹', '圆满');
    for (const seed of [17, 73]) {
      const blessings: TowerBlessings = {};
      for (let clearedFloor = 0; clearedFloor < 20; clearedFloor++) {
        const [choice] = buildTowerBlessingChoices({
          runId: 'assist-' + sect + seed,
          clearedFloor,
          blessings,
          hasBeasts: true,
        });
        if (choice) blessings[choice.id] = choice.nextStacks;
      }
      for (let n = 0; n <= 3; n++) {
        const slots = party.slice(0, n);
        const scenes = {
          mine: createSectBattleHost(
            player,
            freezeSectNpcOpponent('mine_patrol', 60),
            'persistent',
            seed,
            slots,
          ),
          bounty: createSectBattleHost(
            player,
            freezeSectNpcOpponent('weekly_bounty_battle', 60),
            'persistent',
            seed,
            slots,
          ),
          exam: createBaixiaoExaminerHost(player, seed, slots),
          breakthrough: createBreakthroughHost(
            player,
            'heart_demon_nascent',
            true,
            seed,
            slots,
          ),
          tower: createTowerHost(
            player,
            '金丹',
            20,
            blessings,
            week,
            seed,
            undefined,
            slots,
          ),
        };
        for (const [scene, host] of Object.entries(scenes)) {
          finish(host);
          const key = scene + n;
          const rounds = samples.get(key) ?? [];
          rounds.push(
            (host.state.result?.winner === 0 ? 1 : -1) *
              host.trace().rounds.length,
          );
          samples.set(key, rounds);
        }
      }
    }
  }

  for (const scene of ['mine', 'bounty', 'exam', 'breakthrough', 'tower']) {
    const wins = (n: number) =>
      samples.get(scene + n)!.filter((r) => r > 0).length;
    for (let n = 1; n <= 3; n++)
      expect(wins(n), scene + n).toBeGreaterThanOrEqual(wins(n - 1));
    expect(wins(3), scene).toBeGreaterThanOrEqual(6);
    const sorted = samples
      .get(scene + 3)!
      .map(Math.abs)
      .sort((a, b) => a - b);
    const maxMedian: Record<string, number> = {
      mine: 2,
      exam: 3,
      bounty: 9,
      breakthrough: 7,
      tower: 13,
    };
    expect((sorted[3] + sorted[4]) / 2, scene).toBeLessThanOrEqual(
      maxMedian[scene],
    );
  }
}, 60000);
