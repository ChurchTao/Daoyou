import type {
  BattleEvent,
  Command,
  LineupUnit,
  Unit,
} from '@daoyou/combat-core/types';
import { isStanding } from '@daoyou/combat-core/units';
import type { RealmType } from '@daoyou/constants/realms';
import { earlyBaselines } from '@daoyou/game-content/combat/early-baselines';
import {
  INVASION_MONSTERS,
  INVASION_WAVE_FORMATIONS,
} from '@daoyou/game-content/invasion';
import { TOWER_ENCOUNTER_PACK } from '@daoyou/game-content/tower';
import type { ArenaState } from '@daoyou/game-domain/combat/arena';
import { INVASION_WAVE_NAMES } from '@daoyou/game-domain/invasion';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { compileExorcismEncounter } from '../dungeon/exorcism/encounter.js';
import { huntEnemyAttrs } from '../hunts/balance.js';

export const invasionHpMultiplier = (wave: number) => 1 + (wave - 1) * 0.08;
export const invasionAttackMultiplier = (wave: number) => 1.08 ** (wave - 1);

const HUNT_REFERENCE_WAVE = 6;
const HUNT_REFERENCE_PARTY_SIZE = 3;
const HUNT_ELITE_HP_FACTOR = 0.6;
const HUNT_ATTACK_MARGIN_FACTOR = 1.15;

export function invasionEnemies(
  realm: RealmType,
  wave: number,
  formation: number,
): LineupUnit[] {
  const level = getRealmStageLevel(realm, '中期');
  const earlyRealm = realm === '炼气' || realm === '筑基';
  const baseline = earlyRealm
    ? earlyBaselines[realm]
    : TOWER_ENCOUNTER_PACK.baselines[realm];
  // 讨伐从金丹开放。炼气、筑基使用同境界普通除祟首战作为参照。
  const reference = earlyRealm
    ? compileExorcismEncounter({
        realm,
        tier: 'normal',
        stage: 1,
        bossId: 'withered_vine',
        lineageId: 'demonic',
      }).units[0].attrs
    : huntEnemyAttrs(level, 'elite', HUNT_REFERENCE_PARTY_SIZE);
  // 第六波的单只标准怪取讨伐精英的部分气血。八只怪各算各的，
  // 主怪和厚血怪的占比变化会直接反映在整阵气血上。
  const baseHp = earlyRealm
    ? reference.hp
    : (reference.hp * HUNT_ELITE_HP_FACTOR) /
      invasionHpMultiplier(HUNT_REFERENCE_WAVE);
  const attackGrowth =
    invasionAttackMultiplier(wave) *
    (earlyRealm
      ? 1
      : HUNT_ATTACK_MARGIN_FACTOR /
        invasionAttackMultiplier(HUNT_REFERENCE_WAVE));
  const mp = 100 + level * 10;
  const phase = (wave - 1) % INVASION_WAVE_NAMES.length;
  const { main, feature, guards, elites } =
    INVASION_WAVE_FORMATIONS[formation][phase];
  const mobs = [
    main,
    ...guards,
    ...elites,
    'minionPhysical',
    formation === 1 ? 'minionSpell' : 'minionPhysical',
    'minionSpell',
  ] as const;
  return mobs.map((id, slot) => {
    const monster = INVASION_MONSTERS[id];
    const leader = slot === 0;
    const extra =
      leader && feature !== 'mark' && feature !== 'rift' && feature !== 'sweep'
        ? INVASION_MONSTERS[feature]
        : undefined;
    const ward =
      extra && 'ward' in extra
        ? extra.ward
        : 'ward' in monster
          ? monster.ward
          : undefined;
    const hpFactor = extra && 'ward' in extra ? extra.hp : monster.hp;
    const hp = Math.max(
      1,
      Math.round(
        baseHp * invasionHpMultiplier(wave) * hpFactor * (leader ? 4 / 3 : 1),
      ),
    );
    const attack = attackGrowth * monster.attack * (leader ? 1.25 : 1);
    const skills: string[] = [...monster.skills];
    if (extra) skills.push(...extra.skills);
    if (leader && feature === 'mark') skills.push('hunt.mark', 'hunt.slam');
    if (leader && feature === 'rift')
      skills.push('invasion.warning', 'invasion.rift');
    if (leader && feature === 'sweep')
      skills.push('invasion.v2.sweep-warning', 'invasion.v2.sweep');
    return {
      kind: 'npc',
      side: 1,
      level,
      id: `invasion.enemy.${slot}`,
      slot,
      name: leader ? INVASION_WAVE_NAMES[phase] : monster.name,
      attrs: {
        ...reference,
        mp,
        maxMp: mp,
        hp,
        maxHp: hp,
        physicalAtk: Math.round(
          baseline.referencePhysicalDef +
            (reference.physicalAtk - baseline.referencePhysicalDef) * attack,
        ),
        magicAtk: Math.round(
          baseline.referenceMagicDef +
            ((reference.magicAtk ?? 0) - baseline.referenceMagicDef) * attack,
        ),
        speed: Math.round(reference.speed * monster.speed),
      },
      skills,
      tags: id === 'brute' ? ['invasion.brute'] : [],
      passives: [
        'invasion.v2.pressure',
        'invasion.v2.pressure-warning',
        ...(ward ? [`invasion.v2.ward.${ward}`] : []),
      ],
    };
  });
}

type InvasionRuntime = Pick<ArenaState, 'state'> & {
  events: readonly BattleEvent[];
};
const hasStatus = (unit: Unit, id: string) =>
  unit.statuses.some((status) => status.id === id);
const hpRatio = (unit: Unit) => unit.attrs.hp / unit.attrs.maxHp;

export function invasionNpcCommand(
  runtime: InvasionRuntime,
  id: string,
  wave: number,
): Command {
  const {
    state: { units, round },
    events,
  } = runtime;
  const unit = units.find((entry) => entry.id === id)!;
  const allies = units.filter((entry) => entry.side === 1 && isStanding(entry));
  const boss = allies.find((entry) => entry.slot === 0);
  const foes = units.filter((entry) => entry.side === 0 && isStanding(entry));
  const players = foes.filter((entry) => entry.kind === 'player');
  const targets = unit.slot >= 5 || !players.length ? foes : players;
  if (!targets.length) return { type: 'defend' };
  const orderedTargets = targets.map(
    (_, i) => targets[(i + round + unit.slot - 1) % targets.length],
  );
  const [target] = orderedTargets;
  const knows = (skillId: string) => unit.skills.includes(skillId);
  const cast = (skillId: string, victim = target): Command => ({
    type: 'skill',
    skillId,
    targets: [victim.id],
  });
  const attack: Command = { type: 'attack', target: target.id };

  if (hasStatus(unit, 'invasion.warning')) return cast('invasion.rift');
  if (hasStatus(unit, 'invasion.v2.sweep-warning'))
    return cast('invasion.v2.sweep');
  if (!hasStatus(unit, 'invasion.unleashed') && hpRatio(unit) <= 0.4) {
    if (knows('invasion.warning')) return cast('invasion.warning', unit);
    if (knows('invasion.v2.sweep-warning'))
      return cast('invasion.v2.sweep-warning', unit);
  }
  if (knows('hunt.mark')) {
    const marked = foes.find((entry) => hasStatus(entry, 'hunt.demon.mark'));
    if (marked) return cast('hunt.slam', marked);
    if (round % 3 === 1) return cast('hunt.mark');
  }
  if (knows('invasion.v2.heal')) {
    const healed = allies
      .filter((entry) => hpRatio(entry) <= 0.8)
      .sort((a, b) => hpRatio(a) - hpRatio(b) || a.slot - b.slot)[0];
    const uses = events.filter(
      (event) =>
        event.type === 'actionStart' &&
        event.unitId === id &&
        event.command.type === 'skill' &&
        event.command.skillId === 'invasion.v2.heal',
    ).length;
    if (healed && round % 3 === 2 && uses < (wave <= 9 ? 1 : 2))
      return cast('invasion.v2.heal', healed);
  }
  const charged =
    wave >= 19 &&
    boss &&
    (hasStatus(boss, 'invasion.warning') ||
      hasStatus(boss, 'invasion.v2.sweep-warning'));
  if (
    boss &&
    (round % 3 === 1 || (charged && !hasStatus(boss, 'invasion.borrow'))) &&
    knows('invasion.borrow')
  )
    return cast('invasion.borrow', boss);
  if (
    boss &&
    (round % 3 === 2 || (charged && !hasStatus(boss, 'invasion.v2.boost'))) &&
    knows('invasion.v2.boost')
  )
    return cast('invasion.v2.boost', boss);
  if (knows('invasion.v2.seal')) {
    // Prefer players, then fill empty slots with their active beasts.
    const unsealed = [
      ...orderedTargets,
      ...foes.filter((foe) => !targets.includes(foe)),
    ].filter((foe) => !hasStatus(foe, 'invasion.v2.seal'));
    const groupSeal = 'invasion.v2.triple-seal';
    if (
      unsealed.length >= 2 &&
      knows(groupSeal) &&
      (unit.cooldowns?.[groupSeal] ?? 0) <= round
    )
      return {
        type: 'skill',
        skillId: groupSeal,
        targets: unsealed.slice(0, 3).map((foe) => foe.id),
      };
    if (unsealed.length && round % 3 === (wave <= 9 ? 2 : 1))
      return cast('invasion.v2.seal', unsealed[0]);
  }

  const signature = [
    'invasion.armor',
    'invasion.slow',
    'exorcism.demonic.drain',
  ].find(knows);
  if (signature && (unit.slot !== 0 || round % 3 === 1)) return cast(signature);
  for (const [skillId, count] of [
    ['invasion.v2.cleave', 2],
    ['invasion.v2.volley', 3],
  ] as const) {
    if (
      knows(skillId) &&
      orderedTargets.length > 1 &&
      (unit.slot === 0 && skillId === 'invasion.v2.volley'
        ? round % 3 !== 1
        : (round + unit.slot) % 2 === (wave > 9 ? 1 : 0))
    )
      return {
        type: 'skill',
        skillId,
        targets: orderedTargets.slice(0, count).map((entry) => entry.id),
      };
  }
  const damage = ['hunt.bolt', 'hunt.minion.strike', 'hunt.minion.bolt'].find(
    knows,
  );
  if (damage) return cast(damage);
  const followUp =
    wave >= 10 && unit.tags.includes('invasion.brute')
      ? orderedTargets.find((entry) => hasStatus(entry, 'invasion.armor'))
      : undefined;
  return followUp ? { type: 'attack', target: followUp.id } : attack;
}
