import { statusesOf } from '@daoyou/combat-core/units';
import { ASSISTANT_PACK } from '@daoyou/game-content/combat/assistants';
import {
  EXORCISM_BOSSES,
  EXORCISM_ENCOUNTER_PACK,
} from '@daoyou/game-content/dungeon/exorcism';
import { DALEIYIN_SKILL_ID } from '@daoyou/game-content/sects/daleiyin';
import { freezeAutoV2 } from '@daoyou/game-domain/combat/auto';
import type { ExorcismRunState } from '@daoyou/game-domain/dungeon/exorcism';
import { expect, it } from 'vitest';
import { recommendAssistants } from '../../assistant-recommend.js';
import { weeklyAssistants } from '../../assistants.js';
import {
  beastDeathIds,
  beastVictoryExperience,
  settleBeastVitals,
} from '../../beasts/progression.js';
import {
  createExorcismHost,
  type ExorcismHost,
} from '../../dungeon/exorcism/host.js';
import {
  applyExorcismBattle,
  applyExorcismSupply,
} from '../../dungeon/exorcism/state.js';
import { towerReferenceBuild } from '../../tower/reference-fixtures.js';
import { automaticCommands } from '../auto.js';
import { createDungeonHost } from '../dungeon/host.js';

const builds = [
  ['daleiyin', 0],
  ['daleiyin', 1],
  ['lingxiao', 0],
  ['bailu', 0],
] as const;
type Host = ExorcismHost | ReturnType<typeof createDungeonHost>;

// 固定手选指令对照，不模拟真实玩家：隔回合以普攻代替雷音，保留自动救援。
function fight(host: Host, conserve: boolean, defendOnly = false) {
  const { skills, statusDefs } = host.trace();
  let rounds = 0,
    overrides = 0,
    idle = 0,
    downWhileLow = 0,
    blockedWhileLow = 0,
    readyWhileLow = 0,
    shortMp = 0,
    mpSpent = 0;
  let corrosion = false;
  while (!host.finished && rounds < 80) {
    const state = host.state;
    const actor = state.units.find((u) => u.id === host.playerId)!;
    // 每回合至多记一次。优先记录真人倒地，仅因法力不足无法治疗时单列。
    if (
      state.units.some(
        (u) =>
          u.id.startsWith('assistant.') &&
          u.attrs.hp > 0 &&
          u.attrs.hp * 5 <= u.attrs.maxHp * 3,
      )
    ) {
      const heal = host
        .currentCommands(actor.id)
        .skills.find((s) => s.skillId === DALEIYIN_SKILL_ID.Heal);
      if (actor.attrs.hp <= 0) downWhileLow++;
      else if (heal?.canExecuteNow) readyWhileLow++;
      else if (
        heal?.executionReasons.length === 1 &&
        heal.executionReasons[0] === 'insufficient-mp'
      )
        shortMp++;
      else blockedWhileLow++;
    }
    const commands = automaticCommands(
      state,
      actor.id,
      skills,
      (id) => host.currentCommands(id),
      { statusDefs, strategies: { [actor.id]: host.playerAutoStrategy } },
    );
    const own = commands.find((entry) => entry.unitId === actor.id);
    if (
      conserve &&
      rounds % 2 === 1 &&
      own?.command.type === 'skill' &&
      own.command.skillId === DALEIYIN_SKILL_ID.Bell
    ) {
      const target = host.currentCommands(actor.id).attackTargetIds[0];
      if (target) {
        own.command = { type: 'attack', target };
        overrides++;
      }
    }
    if (defendOnly && own) own.command = { type: 'defend' };
    if (!own || own.command.type === 'defend') idle++;
    if (commands.length) host.submitGroup(commands);
    host.resolveRound();
    const after = host.state.units.find((u) => u.id === actor.id)!;
    mpSpent += Math.max(0, actor.attrs.mp - after.attrs.mp);
    corrosion ||= statusesOf(after).some(
      (s) => s.id === 'exorcism.corrosion.mark',
    );
    rounds++;
  }
  expect(host.finished).toBe(true);
  const { events, outcome } = host.trace();
  const enemies = new Set(
    host.state.units.filter((u) => u.side === 1).map((u) => u.id),
  );
  const damage: number[] = [];
  let allyHealing = 0,
    firstDown = 0,
    actions = 0,
    downed = 0;
  for (const e of events) {
    if (
      e.type === 'heal' &&
      e.sourceId === host.playerId &&
      e.targetId.startsWith('assistant.')
    )
      allyHealing += e.amount;
    if (
      e.type === 'unitDowned' &&
      !enemies.has(e.unitId) &&
      damage.length === 1
    )
      firstDown++;
    if (e.type === 'roundStart') damage.push(0);
    if (e.type === 'actionStart' && enemies.has(e.unitId)) actions++;
    if (
      e.type === 'damage' &&
      e.targetId === host.playerId &&
      enemies.has(e.sourceId) &&
      damage.length
    )
      damage[damage.length - 1] += e.amount;
    if (e.type === 'unitDowned' && e.unitId === host.playerId) downed++;
  }
  return {
    actions,
    allyHealing,
    downWhileLow,
    blockedWhileLow,
    readyWhileLow,
    shortMp,
    firstDown,
    downed,
    first: damage[0] ?? 0,
    peak: Math.max(0, ...damage.map((v, i) => v + (damage[i + 1] ?? 0))),
    won: outcome === 'victory',
    rounds,
    overrides,
    idle,
    mpSpent,
    corrosion,
    deaths: beastDeathIds(events).length,
  };
}

// 固定每战后调息，不额外休养灵兽。场间只推进资源，不引入墙钟、掉落或升级。
function rest(
  player: ReturnType<typeof towerReferenceBuild>,
  host: ExorcismHost,
) {
  const { restHpRatio, restMpRatio } = EXORCISM_ENCOUNTER_PACK.supply;
  const { units } = host.state;
  const { hp, maxHp, mp, maxMp } = units.find(
    (u) => u.id === host.playerId,
  )!.attrs;
  const resources = player.cultivator.condition!.resources;
  resources.hp.current = Math.min(maxHp, Math.floor(hp + maxHp * restHpRatio));
  resources.mp.current = Math.min(maxMp, Math.floor(mp + maxMp * restMpRatio));
  const beast = player.beasts?.beasts[0];
  if (player.beasts && beast) {
    const pet = units.find((u) => u.id === `beast:${beast.id}`)!;
    player.beasts.beasts[0] = settleBeastVitals(beast, {
      hp: pet.attrs.hp,
      mp: pet.attrs.mp,
      died: beastDeathIds(host.trace().events).includes(beast.id),
    });
  }
}

it.each(['炼气', '筑基'] as const)(
  '%s 中期独行基线：同种子探秘和草木祟脉四连战',
  (realm) => {
    const rows = [];
    for (const [sect, path] of builds) {
      const modes =
        sect === 'daleiyin' ? ['无兽', '首发', '省蓝'] : ['无兽', '首发'];
      for (const mode of modes) {
        const samples = [];
        for (const seed of [17, 73]) {
          const player = towerReferenceBuild(sect, realm, '中期', path);
          player.autoStrategy = freezeAutoV2(player.sect!.activePathId);
          if (mode === '无兽') player.beasts = undefined;
          const setup = { realm, tier: 'normal' } as const;
          const dungeon = (['elite', 'boss'] as const).map((template) =>
            fight(
              createDungeonHost(
                player,
                { ...setup, template, stage: '中期' },
                seed,
              ),
              mode === '省蓝',
            ),
          );
          const run = [];
          for (let wins = 0; wins < 4; wins++) {
            const host = createExorcismHost(
              player,
              setup,
              { wins, lineageId: 'grass', bossId: 'withered_vine' },
              seed + (wins + 1) * 7919,
            );
            const battle = fight(host, mode === '省蓝');
            run.push(battle);
            if (!battle.won) break;
            if (wins < 3) rest(player, host);
          }
          samples.push({ dungeon, run });
        }
        const all = samples.flatMap((s) => [...s.dungeon, ...s.run]);
        rows.push({
          build: `${sect}.${path}/${mode}`,
          dungeon: samples.flatMap((s) => s.dungeon).filter((b) => b.won)
            .length,
          wins: samples.map((s) => s.run.filter((b) => b.won).length).join('/'),
          rounds: all.reduce((sum, b) => sum + b.rounds, 0),
          corrosion: all.filter((b) => b.corrosion).length,
          deaths: all.reduce((sum, b) => sum + b.deaths, 0),
          overrides: all.reduce((sum, b) => sum + b.overrides, 0),
          idle: all.reduce((sum, b) => sum + b.idle, 0),
          mp: all.reduce((sum, b) => sum + b.mpSpent, 0),
        });
      }
    }
    // 用 --silent=false 查看完整定标数据；不把当前失败场次固化为必须失败的目标。
    console.table(rows);
    for (const row of rows) {
      expect(row.dungeon, row.build).toBe(4);
      if (row.build.endsWith('/首发')) {
        // 筑基大雷音种子 17 目前止步枯藤老祟，保留改善空间。
        const floor =
          realm === '筑基' && row.build.startsWith('daleiyin')
            ? [3, 4]
            : [4, 4];
        row.wins
          .split('/')
          .forEach((wins, i) =>
            expect(Number(wins), row.build).toBeGreaterThanOrEqual(floor[i]),
          );
      }
      if (row.build.endsWith('/省蓝')) expect(row.overrides).toBeGreaterThan(0);
    }
  },
  60_000,
);

it.each([
  ['炼气', '首发'],
  ['筑基', '首发'],
  ['炼气', '无兽'],
  ['筑基', '无兽'],
] as const)(
  '%s 慈航普济%s：同种子逐席补位，四战继承补给，探秘经验不变',
  (realm, mode) => {
    const rows = [];
    const setup = { realm, tier: 'normal' } as const;
    const slots = [
      'assistant.sumuzhe',
      'assistant.huolinger',
      'assistant.sipopo',
    ];
    for (const seed of [17, 73]) {
      let experience;
      for (let n = 1; n <= 4; n++) {
        const player = towerReferenceBuild('daleiyin', realm, '中期', 0);
        player.autoStrategy = freezeAutoV2(player.sect!.activePathId);
        const ids = slots.slice(0, n - 1);
        if (mode === '无兽') player.beasts = undefined;
        else {
          const dungeon = createDungeonHost(
            player,
            { ...setup, template: 'normal', stage: '中期' },
            seed,
            ids,
          );
          expect(fight(dungeon, false).won).toBe(true);
          const award = beastVictoryExperience(dungeon.state, dungeon.playerId);
          expect(award?.amount).toBeGreaterThan(0);
          if (n === 1) experience = award;
          expect(award).toEqual(experience);
        }
        let run: ExorcismRunState = {
          bossId: 'withered_vine',
          lineageId: 'grass',
          countered: false,
          phase: 'battle',
          wins: 0,
          supplies: [],
        };
        const battles = [];
        for (let stage = 1; stage <= 4; stage++) {
          const host = createExorcismHost(
            player,
            setup,
            run,
            seed + stage * 7919,
            ids,
          );
          for (const id of ids) {
            const u = host.state.units.find((u) => u.id === id)!;
            expect([u.attrs.hp, u.attrs.mp, u.flags.downed]).toEqual([
              u.attrs.maxHp,
              u.attrs.maxMp,
              false,
            ]);
          }
          const b = fight(host, false);
          battles.push(b);
          run = applyExorcismBattle(run, {
            victory: b.won,
            hpRatio: host.finalHpRatio(),
          });
          if (run.phase === 'finished') break;
          rest(player, host);
          run = applyExorcismSupply(run, 'rest');
        }
        expect(run.phase).toBe('finished');
        rows.push({
          seed,
          n,
          wins: run.wins,
          rounds: battles.reduce((sum, b) => sum + b.rounds, 0),
          actions: battles.reduce((sum, b) => sum + b.actions, 0),
          first: Math.max(...battles.map((b) => b.first)),
          peak: Math.max(...battles.map((b) => b.peak)),
          downed: battles.reduce((sum, b) => sum + b.downed, 0),
          corrosion: battles.filter((b) => b.corrosion).length,
        });
      }
    }
    console.table(rows);
    for (const row of rows) if (row.n === 4) expect(row.wins).toBe(4);
  },
);

// 首发目录定标。每名祟主一组固定种子和周免名单，组内仅切换席位或本人指令。
const cases = Object.values(EXORCISM_BOSSES).map((boss, i) => ({
  boss,
  seed: 17 + 56 * i,
  week: new Date(Date.UTC(2027, 0, 4 + 7 * i)).toISOString().slice(0, 10),
}));
function expedition(
  sample: (typeof cases)[number],
  realm: '炼气' | '筑基' | '金丹',
  path: 0 | 1,
  ids: string[],
  mode:
    | '普通'
    | '无装无兽'
    | '防御'
    | '低危'
    | '无兽'
    | '轻装'
    | '轻装低危'
    | '六成治疗'
    | '八成治疗',
) {
  const { boss, seed } = sample;
  const player = towerReferenceBuild(
    'daleiyin',
    realm,
    mode === '低危' ? '后期' : '中期',
    path,
  );
  player.autoStrategy = freezeAutoV2(player.sect!.activePathId);
  // 真人仍使用大雷音宗神通，独立助战方案不能作为真人战术书。
  if (mode === '八成治疗' || mode === '六成治疗') {
    player.autoStrategy = freezeAutoV2(player.sect!.activePathId, {
      name: mode,
      character: {
        mode: 'customFirst',
        permissions: {},
        fallback: { type: 'smart' },
        rules: [
          {
            id: 'early',
            enabled: true,
            action: { type: 'skill', skillId: DALEIYIN_SKILL_ID.Heal },
            when: { always: true },
            target: {
              scope: {
                relation: 'otherAlly',
                kind: 'player',
                life: 'standing',
              },
              where: [
                {
                  type: 'hpRatio',
                  test: { op: 'lte', value: mode === '八成治疗' ? 80 : 60 },
                },
              ],
              order: [{ key: 'hpRatio', direction: 'asc' }],
            },
          },
        ],
      },
      beasts: {
        common: {
          mode: 'smart',
          permissions: {},
          rules: [],
          fallback: { type: 'smart' },
        },
        byInstance: {},
      },
    });
  }
  if (mode === '无兽' || mode.startsWith('轻装')) player.beasts = undefined;
  if (mode.startsWith('轻装')) {
    const { weapon, head, armor } = player.equipment;
    player.equipment = { weapon, head, armor };
  }
  if (mode === '无装无兽') {
    player.beasts = undefined;
    player.equipment = {};
  }
  let run: ExorcismRunState = {
    bossId: boss.id,
    lineageId: boss.lineageId ?? 'grass',
    countered: false,
    phase: 'battle',
    wins: 0,
    supplies: [],
  };
  const battles = [];
  for (let stage = 1; stage <= 4; stage++) {
    const host = createExorcismHost(
      player,
      { realm, tier: mode.endsWith('低危') ? 'easy' : 'normal' },
      run,
      seed + stage * 7919,
      ids,
    );
    const battle = fight(host, false, mode === '防御');
    battles.push(battle);
    run = applyExorcismBattle(run, {
      victory: battle.won,
      hpRatio: host.finalHpRatio(),
    });
    if (run.phase === 'finished') break;
    rest(player, host);
    run = applyExorcismSupply(run, 'rest');
  }
  expect(run.phase).toBe('finished');
  return {
    boss: boss.id,
    wins: run.wins,
    battles,
    rounds: battles.reduce((sum, b) => sum + b.rounds, 0),
  };
}

it.each([
  ['炼气', 0],
  ['筑基', 0],
  ['炼气', 1],
  ['筑基', 1],
] as const)(
  '周免补位 %s 流派 %i · 全祟主同种子对照',
  (realm, path) => {
    let previous: string[] = [];
    const pool = cases.map((sample) => {
      previous = weeklyAssistants(sample.week, previous);
      const team = recommendAssistants(
        ASSISTANT_PACK.characters.map((c) => ({
          ...c,
          owned: false,
          available: previous.includes(c.id),
        })),
        'daleiyin',
      ).map((c) => c.id);
      return { sample, team };
    });
    const groups = [1, 2, 3, 4].map((n) =>
      pool.map(({ sample, team }) =>
        expedition(sample, realm, path, team.slice(0, n - 1), '普通'),
      ),
    );
    const labels = ['独行', '双人', '三人', '满编'];
    for (const mode of [
      '防御',
      '无装无兽',
      '低危',
      '无兽',
      '轻装',
      '轻装低危',
      ...(path === 0 ? (['六成治疗', '八成治疗'] as const) : []),
    ] as const) {
      if (mode === '轻装低危') {
        labels.push('轻装低危独行');
        groups.push(
          pool.map(({ sample }) => expedition(sample, realm, path, [], mode)),
        );
      }
      labels.push(mode);
      groups.push(
        pool.map(({ sample, team }) =>
          expedition(sample, realm, path, team, mode),
        ),
      );
    }
    const rows = groups.map((runs, index) => {
      const battles = runs.flatMap((r) => r.battles);
      const rounds = runs
        .filter((r) => r.wins === 4)
        .map((r) => r.rounds)
        .sort((a, b) => a - b);
      const percentile = (p: number) =>
        rounds[Math.ceil(rounds.length * p) - 1];
      return {
        mode: labels[index],
        clear: rounds.length,
        wins: battles.filter((b) => b.won).length,
        played: battles.length,
        longest: Math.max(...battles.map((b) => b.rounds)),
        down: battles.reduce((n, b) => n + b.downWhileLow, 0),
        blocked: battles.reduce((n, b) => n + b.blockedWhileLow, 0),
        ready: battles.reduce((n, b) => n + b.readyWhileLow, 0),
        short: battles.reduce((n, b) => n + b.shortMp, 0),
        spent: battles.reduce((n, b) => n + b.mpSpent, 0),
        p50: percentile(0.5),
        p90: percentile(0.9),
        quick: runs.filter(
          (r) =>
            r.battles.length >= 2 &&
            r.battles[1].won &&
            r.battles[0].rounds === 1 &&
            r.battles[1].rounds === 1,
        ).length,
        firstDown: battles.reduce((a, b) => a + b.firstDown, 0),
        peak: Math.max(...battles.map((b) => b.peak)),
        healing: battles.reduce((a, b) => a + b.allyHealing, 0),
        corrosion: battles.filter((b) => b.corrosion).length,
        failed: runs
          .filter((r) => r.wins < 4)
          .map((r) => r.boss)
          .join(','),
      };
    });
    console.log(
      '对照',
      JSON.stringify({
        revision: ASSISTANT_PACK.revision,
        realm,
        path,
        teams: pool.map((p) => p.team),
        rows,
      }),
    );
    expect(rows[3].clear).toBeGreaterThanOrEqual(rows[0].clear);
    expect(rows[3].firstDown).toBe(0);
    expect(groups[3].find((r) => r.boss === 'blood_python')?.wins).toBe(4);
    const byMode = (mode: string) => rows.find((row) => row.mode === mode)!;
    expect(byMode('轻装低危').clear).toBeGreaterThanOrEqual(
      byMode('轻装低危独行').clear,
    );
    expect(byMode('轻装低危').firstDown).toBe(0);
    // 满状态入场后炼气样本可能全程未触发治疗，筑基仍应出现有效救援。
    if (path === 0 && realm === '筑基') {
      // 对照六成救援与八成提前治疗。
      expect(byMode('六成治疗').healing).toBeGreaterThanOrEqual(
        rows[3].healing,
      );
      expect(byMode('八成治疗').healing).toBeGreaterThan(rows[3].healing);
    }
    expect(byMode('防御').clear).toBeLessThan(rows[3].clear);
    expect(byMode('低危').quick).toBeLessThan(cases.length / 2);
    expect(byMode('无兽').clear).toBeGreaterThan(cases.length / 2);
  },
  120000,
);

it('极端阵容与金丹对照：战局可结束，三治疗不能无限拖延', () => {
  const teams = {
    三输出: ['sumuzhe', 'huolinger', 'nvzhanshen'],
    三治疗: ['yaoshi', 'yuanyao', 'xiaoyixian'],
    三封印: ['sipopo', 'qingyi_yuechan', 'longzi'],
    基础队: ['sumuzhe', 'huolinger', 'sipopo'],
  };
  const rows = [];
  for (const realm of ['炼气', '筑基', '金丹'] as const)
    for (const path of [0, 1] as const)
      for (const [name, team] of Object.entries(teams)) {
        const samples = cases.filter(({ boss }) =>
          [
            'withered_vine',
            'blood_python',
            'mountain_king',
            'mirror_lord',
          ].includes(boss.id),
        );
        const runs = samples.map((sample) =>
          expedition(
            sample,
            realm,
            path,
            team.map((id) => 'assistant.' + id),
            '普通',
          ),
        );
        const battles = runs.flatMap((r) => r.battles);
        rows.push({
          realm,
          path,
          name,
          clear: runs.filter((r) => r.wins === 4).length,
          longest: Math.max(...battles.map((b) => b.rounds)),
          corrosion: battles.filter((b) => b.corrosion).length,
        });
      }
  console.log('极端', JSON.stringify(rows));
  for (const row of rows) expect(row.longest).toBeLessThan(40);
}, 60000);
