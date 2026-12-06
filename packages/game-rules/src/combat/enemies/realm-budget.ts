import { REALM_VALUES } from '@daoyou/constants/realms';
import { earlyBaselines } from '@daoyou/game-content/combat/early-baselines';
import { TOWER_ENCOUNTER_PACK } from '@daoyou/game-content/tower';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';

const baselines = { ...TOWER_ENCOUNTER_PACK.baselines, ...earlyBaselines };
const anchors = REALM_VALUES.map((realm) => ({
  level: getRealmStageLevel(realm, '中期'),
  stats: baselines[realm],
}));

/** Interpolate between mid-realm anchors. Each scene owns its duration and output margin. */
export function realmEncounterBudget(
  level: number,
  budget: { rounds: number; output: number },
  count = 1,
) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 180 ||
    !Number.isInteger(count) ||
    count < 1
  )
    throw new Error('预设敌人等级或数量无效');
  const next = anchors.findIndex((anchor) => anchor.level >= level);
  const right = next === -1 ? anchors.length - 1 : Math.max(1, next);
  const low = anchors[right - 1],
    high = anchors[right];
  const fraction = (level - low.level) / (high.level - low.level);
  function at(stat: keyof typeof low.stats) {
    return low.stats[stat] + (high.stats[stat] - low.stats[stat]) * fraction;
  }
  const maxHp = Math.max(
    1,
    Math.round((at('damagePerRound') * budget.rounds) / count),
  );
  const output = budget.output / count;
  const physicalRef = at('referencePhysicalDef');
  const magicRef = at('referenceMagicDef');
  return {
    hp: maxHp,
    maxHp,
    mp: 100 + level * 10,
    maxMp: 100 + level * 10,
    physicalAtk: Math.round(
      physicalRef + (at('physicalAtk') - physicalRef) * output,
    ),
    magicAtk: Math.round(magicRef + (at('magicAtk') - magicRef) * output),
    physicalDef: Math.round(at('physicalDef')),
    magicDef: Math.round(at('magicDef')),
    speed: Math.round(at('speed')),
    hit: Math.round(at('hit')),
    dodge: Math.round(at('dodge')),
  };
}
