import { bindCombatParameters, loadCombatDefinitions } from '../../sects/asset-combat.js';
import data from './data/combat.json' with { type: 'json' };
import { EXORCISM_ENCOUNTER_PACK as pack } from './encounter-pack.js';

const definitions = loadCombatDefinitions(bindCombatParameters(data, {
  taintHealTaken: pack.taint.healTaken,
  taintHealReduction: Math.round((1 - pack.taint.healTaken) * 100),
  corrosionHealTaken: pack.corrosion.healTaken,
  corrosionStartRound: pack.corrosion.startRound,
  corrosionHpRatio: pack.corrosion.hpRatio,
  corrosionHpRatioPerRound: pack.corrosion.hpRatioPerRound,
}), 'dungeon/exorcism/data/combat.json', 'exorcism');

export const EXORCISM_SKILLS = definitions.skills;
export const EXORCISM_STATUS_DEFS = definitions.statuses;
