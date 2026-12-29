import { REALM_VALUES } from '@daoyou/constants/realms';
import { DUNGEON_DIFFICULTY_PRESETS } from '@daoyou/game-content/world/dungeon';
import { expect, it } from 'vitest';
import { beastDeathIds, settleBeastVitals } from '../../beasts/progression.js';
import {
  clampDungeonEnemyRealmStage,
  resolveDungeonEnemyDifficulty,
} from '../../world/dungeon.js';
import {
  balancePlayer,
  lineups,
  measureBattle,
  weeklyTeam,
} from '../testing/balance.js';
import { settleWildResources } from '../wild/rules.js';
import {
  compileDungeonEncounter,
  createDungeonHost,
  DungeonHost,
} from './host.js';

const schools = ['lingxiao', 'jiujie', 'daleiyin', 'bailu'] as const;
const profiles = [
  'bare',
  'developing',
  'normal',
  'advanced',
  'maxGear',
] as const;
const tiers = ['boss', 'elite', 'hard', 'normal', 'easy'] as const;

function afterGuard(
  player: ReturnType<typeof balancePlayer>,
  host: DungeonHost,
) {
  const next = structuredClone(player);
  const hero = host.state.units.find((u) => u.id === host.playerId)!;
  const final = settleWildResources(
    {
      ...hero.attrs,
      hp: hero.flags.dead || hero.flags.downed ? 0 : hero.attrs.hp,
    },
    hero.attrs,
    false,
  );
  const resources = next.cultivator.condition!.resources;
  resources.hp.current = final.hp;
  resources.mp.current = final.mp;
  if (next.beasts) {
    const deaths = beastDeathIds(host.trace().events);
    next.beasts.beasts = next.beasts.beasts.map((beast) => {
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
  return next;
}

for (const tier of tiers) {
  it(`${tier} 探秘守卫与结案`, () => {
    const stats = profiles.map(() => ({
      clears: 0,
      guards: 0,
      bosses: 0,
      rounds: 0,
    }));
    for (const [i, realm] of REALM_VALUES.entries()) {
      const school = schools[i % schools.length];
      const teams = { ...lineups, weekly: weeklyTeam(school) };
      const stage = clampDungeonEnemyRealmStage('中期', {
        ...DUNGEON_DIFFICULTY_PRESETS[tier],
        realmRequirement: realm,
        difficultyTier: tier,
        enemyDifficulty: resolveDungeonEnemyDifficulty(realm, tier),
      });
      const seed = 17 + i * 73;
      for (const profile of profiles) {
        const player = balancePlayer(school, realm, profile, i, '中期');
        const results = Object.values(teams).map((slots) => {
          const guard = createDungeonHost(
            player,
            { realm, stage, tier, template: 'elite' },
            seed,
            slots,
          );
          const boss = (p: typeof player) =>
            createDungeonHost(
              p,
              { realm, stage, tier, template: 'boss' },
              seed + 7919,
              slots,
            );
          const fight = (host: DungeonHost) => {
            const r = measureBattle(host, profile === 'bare', 100);
            if (r.unfinished) throw new Error('探秘战斗未结束');
            return [
              r.won ? r.rounds : -r.rounds,
              Number(r.downed),
              Math.round(r.hp * 100),
              Number(r.coreSkills.size > 0),
            ];
          };
          const first = fight(guard);
          return [
            first,
            fight(boss(player)),
            first[0] > 0
              ? fight(boss(afterGuard(player, guard)))
              : [0, 0, 0, 0],
          ];
        });
        console.log(
          'myst',
          realm,
          school,
          profile,
          tier,
          results.map((r) => r.flat().join(',')).join(';'),
        );
        const group = stats[profiles.indexOf(profile)];
        for (const [guard, boss, chain] of results.slice(1)) {
          group.guards += Number(guard[0] > 0);
          group.bosses += Number(boss[0] > 0);
          group.clears += Number(chain[0] > 0);
          group.rounds += Math.abs(boss[0]);
        }
      }
    }
    const [idle, developing, normal, , maxGear] = stats;
    expect(normal.guards).toBeGreaterThanOrEqual(60);
    expect(normal.bosses).toBeGreaterThanOrEqual(55);
    expect(normal.clears).toBeGreaterThanOrEqual(
      { easy: 63, normal: 61, hard: 59, elite: 55, boss: 48 }[tier],
    );
    expect(maxGear.clears).toBeGreaterThanOrEqual(normal.clears - 2);
    if (tier === 'boss') {
      expect(idle.clears).toBeLessThanOrEqual(42);
      expect(idle.clears).toBeLessThan(developing.clears);
      expect(normal.rounds).toBeGreaterThan(63 * 5);
      expect(normal.rounds).toBeLessThan(63 * 14);
    }
  }, 180000);
}

it('仅险地以上助战队的后卫和结案首领可蓄势施放灵潮', () => {
  for (const tier of tiers)
    for (const template of ['normal', 'elite', 'boss'] as const)
      for (const size of [1, 2, 3, 4]) {
        const { plans } = compileDungeonEncounter(
          { realm: '化神', stage: '中期', template, tier },
          17,
          size,
        );
        const casters = Object.entries(plans)
          .filter(([, plan]) =>
            plan.actions.some((a) => a.skill === 'mystery.surge'),
          )
          .map(([id]) => id);
        expect(casters).toEqual(
          size > 1 &&
            tier !== 'easy' &&
            tier !== 'normal' &&
            template !== 'normal'
            ? [template === 'elite' ? 'dungeon.enemy.1' : 'dungeon.enemy.0']
            : [],
        );
      }
});

it('蓄势后恢复战局，次回合施放灵潮', () => {
  const host = createDungeonHost(
    balancePlayer('lingxiao', '渡劫', 'bare', 8, '中期'),
    { realm: '渡劫', stage: '圆满', template: 'boss', tier: 'boss' },
    17 + 8 * 73 + 7919,
    lineups.sustain,
  );
  const ready = measureBattle(host, true, 11);
  expect(ready.coreSkills.has('mystery.surge.ready')).toBe(true);
  expect(ready.coreSkills.has('mystery.surge')).toBe(false);
  const saved = host.runtimeSnapshot();
  const result = measureBattle(new DungeonHost(saved, saved), true, 1);
  expect(result.coreSkills.has('mystery.surge')).toBe(true);
});
