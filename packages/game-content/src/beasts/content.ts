import {
  StatusCategory,
  StatusTick,
  TickKind,
} from '@daoyou/combat-core/enums';
import { type StatusDef } from '@daoyou/combat-core/types';
import { loadBeastPacks } from '@daoyou/game-domain/beasts/authoring';
import progressionData from './data/progression.json' with { type: 'json' };
import skillsData from './data/skills.json' with { type: 'json' };
import speciesData from './data/species.json' with { type: 'json' };
import { compileBeastSkill } from './skill-compiler.js';

const packs = loadBeastPacks(speciesData, skillsData, progressionData);
export const BEAST_SPECIES_REVISION = packs.species.contentRevision;
export const BEAST_SPECIES = packs.species.species;
export const BEAST_RARE_SPECIES_IDS: ReadonlySet<string> = new Set(
  BEAST_SPECIES.filter((s) => s.rare).map(
    (s) => s.id,
  ),
);
export const BEAST_STARTER_SPECIES = BEAST_SPECIES.filter((s) => s.starter);
export const BEAST_SKILL_CONTENT = packs.skills.skills;
export const BEAST_GENERATION = packs.species.generation;
export const BEAST_SKILLS = packs.skills.skills.map(compileBeastSkill);
export const BEAST_SKILL_FAMILIES = packs.skills.families;
export const BEAST_BOOK_SKILLS = packs.skills.skills.filter((s) => s.book);
export const BEAST_ADVANCED_SKILL_IDS = new Set(
  BEAST_SKILL_CONTENT.filter((skill) => skill.advanced).map(
    (skill) => skill.id,
  ),
);
export const BEAST_SUPERIOR_BOOK_SKILL_IDS = new Set(
  BEAST_BOOK_SKILLS.filter((skill) => skill.advanced).map((skill) => skill.id),
);
export const BEASTMASTER_EXCLUSIVE_SKILL_IDS: ReadonlySet<string> = new Set([
  'beast.sweeping-strike',
  'beast.mind-shatter',
  'beast.bloodthirsty-pursuit',
  'beast.barrier-breaker',
  'beast.karmic-retribution',
  'beast.spirit-guard',
  'beast.wind-strike',
]);
export const STANDARD_SUPERIOR_BOOK_IDS = [...BEAST_SUPERIOR_BOOK_SKILL_IDS]
  .filter((id) => !BEASTMASTER_EXCLUSIVE_SKILL_IDS.has(id))
  .sort()
  .map((id) => `book.${id}`);

export const BEAST_COMBO_SKILL_IDS = packs.skills.skills
  .filter((s) => s.effect.type === 'combo')
  .map((s) => s.id);
export const BEAST_PROGRESSION = packs.progression;

export const BEAST_STATUS_DEFS: StatusDef[] =
  packs.skills.skills.flatMap<StatusDef>((skill) => {
    const effect = skill.effect;
    if (effect.type === 'spiritSurge') return [{
      id: `${skill.id}.status`, name: skill.name, kind: 'beast.spirit-surge',
      description: `法术攻击增加施术者完整魔力属性 ÷ ${effect.magicDivisor}，向下取整。`,
      category: StatusCategory.Buff, dispelClass: 'numeric-buff', expireSameRound: true,
      attrMods: { magicAtk: `floor(fact.magic * 10 / ${effect.magicDivisor * 10})` },
    }];
    if (effect.type === 'eightfoldFlame') return ['physicalAtk', 'physicalDef', 'speed', 'spirit'].map(attribute => ({
      id: `${skill.id}.${attribute}`,
      name: `焰蚀·${{ physicalAtk: '削攻', physicalDef: '削防', speed: '迟滞', spirit: '扰灵' }[attribute]}`,
      description: `${skill.name}造成的削弱：${{ physicalAtk: '物理攻击', physicalDef: '物理防御', speed: '速度', spirit: '法术攻击与法术防御' }[attribute]}降低 ${Math.round(effect.weakenRatio * 100)}%。再次削弱替换类型并刷新，不叠层，可驱散。`,
      kind: 'beast.eightfold-weakness', category: StatusCategory.Debuff, dispelClass: 'numeric-debuff',
      attrMods: attribute === 'spirit'
        ? { magicAtk: `target.magicAtk * -${effect.weakenRatio}`, magicDef: `target.magicDef * -${effect.weakenRatio}` }
        : { [attribute]: `target.${attribute} * -${effect.weakenRatio}` },
    }));
    return skill.effect.type === 'stealth'
      ? [
          {
            id: `${skill.id}.status`,
            name: skill.name,
            kind: 'beast.stealth',
            description: `无法被没有灵觉或看破效果的敌人选为目标；期间不能施法，造成的物理伤害降低 ${Math.round((1 - skill.effect.physicalFactor) * 100)}%。`,
            category: StatusCategory.Buff,
            untargetable: true,
            selfRestriction: 'spells',
            expireSameRound: true,
          },
        ]
      : skill.effect.type === 'poison'
        ? [
            {
              id: `${skill.id}.status`,
              name: '中毒',
              description: `每回合结束损失最大气血的 ${Number((skill.effect.hpRatio * 100).toFixed(6))}% 和最大法力的 ${Number((skill.effect.mpRatio * 100).toFixed(6))}%。`,
              kind: 'beast.poison',
              category: StatusCategory.Dot,
              dispelClass: 'hp-dot',
              ticks: StatusTick.RoundEnd,
              onTick: {
                type: TickKind.Dot,
                ratioOfMaxHp: skill.effect.hpRatio,
                ratioOfMaxMp: skill.effect.mpRatio,
              },
            },
          ]
        : skill.effect.type === 'spellDefense'
          ? [{
              id: `${skill.id}.status`,
              name: skill.name,
              kind: 'beast.spell-defense',
              description: `受到的法术伤害降低 ${Math.round((1 - skill.effect.takenFactor) * 100)}%，不减免物理或固定伤害。`,
              category: StatusCategory.Buff,
              dispelClass: 'numeric-buff',
              damageTakenSpell: skill.effect.takenFactor,
              expireSameRound: true,
            }]
          : skill.effect.type === 'mindShatter'
            ? [{
                id: `${skill.id}.status`,
                name: '灵息震乱',
                description: `每回合开始损失法力，数值为施术时完整力量属性 ÷ ${skill.effect.periodicStrengthDivisor} + ${skill.effect.periodicBase}，向下取整。不叠加，保留较高值。`,
                kind: 'beast.mp-drain',
                category: StatusCategory.Dot,
                ticks: StatusTick.RoundStart,
                priority: `floor(fact.strength / ${skill.effect.periodicStrengthDivisor} + ${skill.effect.periodicBase})`,
                onTick: {
                  type: TickKind.Dot,
                  mpPower: `floor(fact.strength / ${skill.effect.periodicStrengthDivisor} + ${skill.effect.periodicBase})`,
                  snapshot: true,
                },
              }]
            : [];
  });
