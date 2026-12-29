import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import {
  EXORCISM_BOSSES,
  EXORCISM_ENCOUNTER_PACK,
} from '@daoyou/game-content/dungeon/exorcism';
import {
  EXORCISM_BOSS_IDS,
  EXORCISM_LINEAGE_IDS,
  type ExorcismBossId,
  type ExorcismRunState,
  type ExorcismSupplyChoice,
} from '@daoyou/game-domain/dungeon/exorcism';
import { expect, it } from 'vitest';
import { beastDeathIds, settleBeastVitals } from '../../beasts/progression.js';
import {
  balancePlayer,
  lineups,
  measureBattle,
  weeklyTeam,
} from '../../combat/testing/balance.js';
import { settleWildResources } from '../../combat/wild/rules.js';
import { createExorcismHost } from './host.js';
import { applyExorcismBattle, applyExorcismSupply } from './state.js';

const tiers = ['easy', 'normal', 'hard', 'elite', 'boss'] as const;
const profiles = [
  'bare',
  'developing',
  'normal',
  'advanced',
  'maxGear',
] as const;
const schools = ['lingxiao', 'jiujie', 'daleiyin', 'bailu'] as const;

const { restHpRatio, restMpRatio } = EXORCISM_ENCOUNTER_PACK.supply;

function simulate(
  playerInput: ReturnType<typeof balancePlayer>,
  realm: RealmType,
  tier: (typeof tiers)[number],
  bossId: ExorcismBossId,
  seed: number,
  slots: readonly string[],
  defend: boolean,
  choice: ExorcismSupplyChoice = 'rest',
) {
  const player = structuredClone(playerInput);
  const lineageId =
    EXORCISM_BOSSES[bossId].lineageId ??
    EXORCISM_LINEAGE_IDS[seed % EXORCISM_LINEAGE_IDS.length];
  let run: ExorcismRunState = {
    wins: 0,
    bossId,
    lineageId,
    phase: 'battle',
    supplies: [],
    countered: false,
  };
  let rounds = 0;
  while (run.phase === 'battle') {
    const host = createExorcismHost(
      player,
      { realm, tier },
      run,
      (seed + (run.wins + 1) * 7919) >>> 0,
      slots,
    );
    const actor = host.state.units.find((u) => u.id === host.playerId)!;
    const entry = { ...actor.attrs };
    const result = measureBattle(host, defend, 100);
    if (result.unfinished) throw new Error('未到战斗终局');
    rounds += result.rounds;
    run = applyExorcismBattle(run, {
      victory: result.won,
      hpRatio: host.finalHpRatio(),
    });
    if (run.phase !== 'supply') break;
    const hero = host.state.units.find((u) => u.id === host.playerId)!;
    const final = settleWildResources(
      {
        ...entry,
        hp: hero.flags.dead || hero.flags.downed ? 0 : hero.attrs.hp,
        mp: hero.attrs.mp,
      },
      entry,
      false,
    );
    const resources = player.cultivator.condition!.resources;
    resources.hp.current = Math.min(
      entry.maxHp,
      Math.floor(
        final.hp + (choice === 'rest' ? entry.maxHp * restHpRatio : 0),
      ),
    );
    resources.mp.current = Math.min(
      entry.maxMp,
      Math.floor(
        final.mp + (choice === 'rest' ? entry.maxMp * restMpRatio : 0),
      ),
    );
    if (player.beasts) {
      const deaths = beastDeathIds(host.trace().events);
      player.beasts.beasts = player.beasts.beasts.map((beast) => {
        const pet = host.state.units.find(
          (u) => u.ownerId === host.playerId && u.id === 'beast:' + beast.id,
        );
        const died = deaths.includes(beast.id);
        if (!pet || (!died && !pet.marks.includes('battle:deployed')))
          return beast;
        return settleBeastVitals(beast, {
          died,
          hp: pet.attrs.hp,
          mp: pet.attrs.mp,
        });
      });
    }
    run = applyExorcismSupply(run, choice);
  }
  return { grade: run.grade ?? '-', wins: run.wins, rounds };
}

// 固定祟主和种子，五档难度共享同一组人物与阵容。
for (const tier of tiers) {
  it(`${tier} 四战连打 · 培养与助战阵容`, () => {
    const totals = profiles.map((profile) => {
      let clears = 0,
        top = 0;
      for (const [i, realm] of REALM_VALUES.entries()) {
        const school = schools[i % schools.length];
        const teams = { ...lineups, weekly: weeklyTeam(school) };
        const bossId = EXORCISM_BOSS_IDS[(i * 5) % EXORCISM_BOSS_IDS.length];

        const player = balancePlayer(school, realm, profile, i, '中期');
        const results = Object.values(teams).map((slots) =>
          simulate(
            player,
            realm,
            tier,
            bossId,
            17 + 73 * i,
            slots,
            profile === 'bare',
          ),
        );
        console.log(
          'run4',
          realm,
          school,
          bossId,
          profile,
          tier,
          results.map((r) => r.grade).join(''),
          results.map((r) => r.rounds).join(','),
        );
        for (const result of results.slice(1)) {
          if (result.wins === 4) clears++;
          if (result.grade === 'S') top++;
        }
      }
      return { clears, top };
    });
    const [bare, developing, normal, advanced, maxGear] = totals;
    expect(normal.clears).toBeGreaterThanOrEqual(
      { easy: 62, normal: 58, hard: 53, elite: 45, boss: 35 }[tier],
    );
    expect(developing.clears).toBeGreaterThan(bare.clears);
    expect(advanced.top).toBeGreaterThanOrEqual(normal.top - 2);
    expect(maxGear.top).toBeGreaterThanOrEqual(advanced.top - 2);
    if (tier === 'boss') {
      expect(bare.clears).toBeLessThanOrEqual(8);
      expect(normal.top).toBeLessThanOrEqual(25);
      expect(maxGear.top).toBeGreaterThan(normal.top);
    }
  }, 180000);
}

// 同一祟主、同一组种子，只替换补给或指令。化神中期混合三助。
for (const tier of tiers) {
  it(`${tier} 十四祟主 · 补给对照`, () => {
    const groups = [];
    for (const [profile, defend, choice] of [
      ['normal', false, 'rest'],
      ['normal', false, 'search'],
      ['bare', false, 'rest'],
      ['bare', true, 'rest'],
    ] as const) {
      const results = EXORCISM_BOSS_IDS.map((bossId, i) =>
        simulate(
          balancePlayer(
            schools[i % schools.length],
            '化神',
            profile,
            i,
            '中期',
          ),
          '化神',
          tier,
          bossId,
          283 + i * 73,
          lineups.mixed,
          defend,
          choice,
        ),
      );
      console.log(
        'compare4',
        tier,
        profile,
        defend ? 'defend' : 'auto',
        choice,
        results.map((r) => r.grade).join(''),
      );
      groups.push({
        clears: results.filter((r) => r.wins === 4).length,
        top: results.filter((r) => r.grade === 'S').length,
      });
    }
    const [rest, search, active, idle] = groups;
    expect(rest.clears).toBeGreaterThanOrEqual(12);
    if (tier === 'easy' || tier === 'normal')
      expect(search.top).toBeGreaterThanOrEqual(12);
    if (tier === 'elite' || tier === 'boss') {
      expect(idle.clears).toBeLessThanOrEqual(2);
      expect(active.clears).toBeLessThanOrEqual(5);
      expect(rest.top).toBeGreaterThanOrEqual(search.top);
    }
    if (tier === 'boss') expect(rest.top).toBeGreaterThan(search.top);
  }, 60000);
}
