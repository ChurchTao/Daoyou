import type { RealmType } from '@daoyou/constants/realms';
import { earlyBaselines } from '@daoyou/game-content/combat/early-baselines';
import {
  EXORCISM_BOSSES,
  EXORCISM_ENCOUNTER_PACK,
  EXORCISM_LINEAGES,
  EXORCISM_SKILLS,
  EXORCISM_STATUS_DEFS,
  exorcismSkillsForRound,
  type ExorcismEncounterDef,
  type ExorcismEnemyDef,
} from '@daoyou/game-content/dungeon/exorcism';
import { TOWER_ENCOUNTER_PACK } from '@daoyou/game-content/tower';
import type { DungeonDifficultyTier } from '@daoyou/game-domain/dungeon';
import type {
  ExorcismBossId,
  ExorcismLineageId,
} from '@daoyou/game-domain/dungeon/exorcism';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import {
  assembleFormation,
  planFormation,
} from '../../combat/enemies/formations.js';
import {
  compileEnemyPreset,
  rotationPlan,
} from '../../combat/enemies/generator.js';

function baselineOf(realm: RealmType) {
  if (realm === '炼气' || realm === '筑基')
    return { ...earlyBaselines[realm], cultivate: 0, sealHit: 0 };
  return TOWER_ENCOUNTER_PACK.baselines[realm];
}

/** 取这一场的编组：前两战看祟脉，第三战是首领的护法，第四战是首领。 */
export function exorcismEncounterDef(
  stage: number,
  bossId: ExorcismBossId,
  lineageId: ExorcismLineageId,
): ExorcismEncounterDef {
  if (stage === 1) return EXORCISM_LINEAGES[lineageId].scout;
  if (stage === 2) return EXORCISM_LINEAGES[lineageId].ambush;
  if (stage === 3) return EXORCISM_BOSSES[bossId].guardian;
  if (stage === 4) return EXORCISM_BOSSES[bossId].boss;
  throw new Error('除祟场次无效');
}

/** 预算属于整场，不读取玩家战力。节点系数同时作用于气血和输出。 */
export function compileExorcismEncounter(input: {
  realm: RealmType;
  tier: DungeonDifficultyTier;
  stage: number;
  partySize?: number;
  bossId: ExorcismBossId;
  lineageId: ExorcismLineageId;
  pack?: typeof EXORCISM_ENCOUNTER_PACK;
}) {
  const pack = input.pack ?? EXORCISM_ENCOUNTER_PACK;
  const budget = pack.stages[input.stage - 1];
  if (!budget) throw new Error('除祟场次无效');
  const tier = pack.tiers[input.tier];
  const assisted = (input.partySize ?? 1) > 1;
  const start = assisted
    ? tier.assisted.corrosionStartRound
    : pack.corrosion.startRound;
  const skills =
    assisted && input.stage >= pack.corrosion.fromStage
      ? exorcismSkillsForRound(start)
      : EXORCISM_SKILLS;
  const realmFactor = pack.realmFactors[input.realm] ?? 1;
  const factor = tier.factor * realmFactor;
  const base = baselineOf(input.realm);
  const level = getRealmStageLevel(input.realm, tier.enemyStage);
  const def = exorcismEncounterDef(input.stage, input.bossId, input.lineageId);
  const rosterId = input.stage <= 2 ? input.lineageId : input.bossId;
  const mp = 100 + level * 10;
  // 双敌伏击保留错峰，后两战的镜侍、药人、山魈等既有同伴不可拆分或复制。
  const formation =
    def.formation ??
    (input.stage === 1
      ? 'scout'
      : input.stage === 2
        ? 'ambush'
        : def.enemies.length > 1
          ? 'fixed'
          : input.stage === 3
            ? 'guardian'
            : 'guardedBoss');
  const plan = planFormation(
    formation,
    input.partySize ?? 1,
    def.enemies.length,
  );
  function compile(
    enemy: ExorcismEnemyDef,
    slot: number,
    scale: number,
    key: string,
  ) {
    const id = `exorcism.enemy.${key}`;
    const mods = enemy.modifiers ?? {};
    const hp = Math.max(
      1,
      Math.round(
        base.damagePerRound *
          budget.rounds *
          factor *
          (def.hpScale ?? 1) *
          enemy.hpShare *
          (mods.hp ?? 1) *
          scale,
      ),
    );
    const output =
      budget.output *
      factor *
      enemy.outputShare *
      (assisted && input.stage === 2 ? tier.assisted.ambushOutput : 1) *
      (slot < def.enemies.length ? plan.coreOutput : 1);
    const passives = [...(enemy.passives ?? [])];
    // 祟蚀挂在场上第一个敌人身上，整场只生效一份。
    if (slot === 0 && input.stage >= pack.corrosion.fromStage)
      passives.push('exorcism.corrosion');
    if (slot === 0 && input.stage >= pack.taint.stage)
      passives.push('exorcism.taint-aura');
    const late = input.stage >= pack.corrosion.fromStage;
    if (late && slot < def.enemies.length) passives.push('exorcism.true-sight');
    const enabled = new Set([...enemy.cycle, ...passives]);
    const compiled = compileEnemyPreset({
      unitId: id,
      portrait: `icon:portrait-${enemy.portrait}`,
      source: {
        kind: 'character',
        id: `${rosterId}.${input.stage}.${key}`,
        presetId: String(input.stage),
        revision: 'exorcism-v3',
      },
      plan: rotationPlan(enemy.cycle, enemy.fallback, skills),
      name: enemy.name,
      side: 1 as const,
      slot,
      level,
      attrs: {
        hp,
        maxHp: hp,
        mp,
        maxMp: mp,
        physicalAtk: Math.round(
          base.referencePhysicalDef +
            (base.physicalAtk - base.referencePhysicalDef) * output,
        ),
        magicAtk: Math.round(
          base.referenceMagicDef +
            (base.magicAtk - base.referenceMagicDef) * output,
        ),
        physicalDef: Math.round(base.physicalDef * (mods.physicalDef ?? 1)),
        magicDef: Math.round(base.magicDef * (mods.magicDef ?? 1)),
        speed: Math.round(base.speed * (mods.speed ?? 1)),
        hit: base.hit,
        dodge: Math.round(base.dodge * (mods.dodge ?? 1)),
        healPower: 0,
        critRate: 0,
        spellCritRate: 0,
        physicalFuryRate: 0,
        sealHit: Math.max(base.sealHit, level),
        sealResist: late ? pack.bossSealResist : 0,
        attackCultivate: base.cultivate,
        defenseCultivate: base.cultivate,
        spellCultivate: base.cultivate,
        resistSpellCultivate: base.cultivate,
      },
      skills: skills.filter(({ id }) => enabled.has(id)),
      statusDefs: EXORCISM_STATUS_DEFS,
      passives,
    });
    if (assisted && slot === 0 && late)
      compiled.appearance.enemyHints = {
        traits: [],
        actions: [
          `第${start}回合末起，祟蚀逐回合扣除全队气血并降低受疗。击倒${enemy.name}可阻止后续祟蚀。`,
        ],
      };
    return compiled;
  }
  const scout = EXORCISM_LINEAGES[input.lineageId].scout.enemies[0];
  return assembleFormation(
    plan,
    def.enemies.map((enemy, slot) =>
      compile(enemy, slot, plan.coreHp, String(slot)),
    ),
    plan.additions.map(({ key, slot, hp, output }) =>
      compile(
        {
          name: `${scout.name}·随从`,
          portrait: scout.portrait,
          hpShare: hp,
          outputShare: output,
          cycle: ['attack'],
          fallback: 'attack',
        },
        slot,
        1,
        key,
      ),
    ),
  );
}

export { EXORCISM_SKILLS, EXORCISM_STATUS_DEFS };
