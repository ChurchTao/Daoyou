import {
  bindCombatParameters,
  loadCombatDefinitions,
} from '../../sects/asset-combat.js';
import data from './data/combat.json' with { type: 'json' };
import { EXORCISM_ENCOUNTER_PACK as pack } from './encounter-pack.js';

const parameters = {
  taintHealTaken: pack.taint.healTaken,
  taintHealReduction: Math.round((1 - pack.taint.healTaken) * 100),
  corrosionHealTaken: pack.corrosion.healTaken,
  corrosionStartRound: pack.corrosion.startRound,
  corrosionHpRatio: pack.corrosion.hpRatio,
  corrosionHpRatioPerRound: pack.corrosion.hpRatioPerRound,
};
const source = 'dungeon/exorcism/data/combat.json';
const definitions = loadCombatDefinitions(
  bindCombatParameters(data, parameters),
  source,
  'exorcism',
);

export const EXORCISM_SKILLS = definitions.skills;
export const EXORCISM_STATUS_DEFS = definitions.statuses;

// 复用原祟蚀定义，判定回合与递增伤害的起点必须同时变更。原技能 ID 保留在单场快照内。
const variants = new Map([[pack.corrosion.startRound, EXORCISM_SKILLS]]);
const subset = {
  formatVersion: data.formatVersion,
  skills: data.skills.filter((s) => s.id === 'exorcism.corrosion'),
  statuses: data.statuses.filter((s) => s.id === 'exorcism.corrosion.mark'),
};
for (const { assisted } of Object.values(pack.tiers)) {
  const { corrosionStartRound } = assisted;
  if (variants.has(corrosionStartRound)) continue;
  const bound = bindCombatParameters(subset, {
    ...parameters,
    corrosionStartRound,
  });
  const [corrosion] = loadCombatDefinitions(bound, source, 'exorcism').skills;
  variants.set(
    corrosionStartRound,
    EXORCISM_SKILLS.map((skill) =>
      skill.id === corrosion.id ? corrosion : skill,
    ),
  );
}
export function exorcismSkillsForRound(start: number) {
  const skills = variants.get(start);
  if (!skills) throw new Error('未知祟蚀起始回合');
  return skills;
}
