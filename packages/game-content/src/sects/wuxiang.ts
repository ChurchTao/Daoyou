import { SECT_METHODS } from './method-pack.js';
import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
import { WUXIANG_COMBAT } from './wuxiang-pack.js';
import { WUXIANG_PATHS } from './wuxiang-path-pack.js';

export const WUXIANG_V6_ID = 'wuxiang' as const;
export const WUXIANG_PATH_ID = {
  Compassion: 'wuxiang.path.compassion',
  Wrath: 'wuxiang.path.wrath',
} as const;
export const WUXIANG_RESOURCE_ID = {
  Fierce: 'wuxiang.resource.fierce',
  Still: 'wuxiang.resource.still',
} as const;
export const WUXIANG_METHOD_ID = {
  Canon: 'wuxiang.method.canon',
  Compassion: 'wuxiang.method.compassion',
  Guardian: 'wuxiang.method.guardian',
  Wrath: 'wuxiang.method.wrath',
  Purity: 'wuxiang.method.purity',
  Crossing: 'wuxiang.method.crossing',
} as const;
export const WUXIANG_SKILL_ID = {
  Mind: 'wuxiang.skill.mind',
  Pierce: 'wuxiang.skill.pierce',
  Ward: 'wuxiang.skill.ward',
  Strike: 'wuxiang.skill.strike',
  Stars: 'wuxiang.skill.stars',
  Burn: 'wuxiang.skill.burn',
  Overload: 'wuxiang.skill.overload',
  Open: 'wuxiang.skill.open_vessel',
} as const;
export const WUXIANG_STATUS_ID = {
  Ward: 'wuxiang.status.ward',
  Open: 'wuxiang.status.open_vessel',
  Fire: 'wuxiang.status.fire_mark',
  Ice: 'wuxiang.status.ice',
  SpenderIce: 'wuxiang.status.ice_spender',
  FollowUpIce: 'wuxiang.status.ice_followup',
  Brand: 'wuxiang.status.brand',
  Focus: 'wuxiang.status.focus',
} as const;

export const WUXIANG_V6_DEFINITION: SectDefinitionV6 = {
  id: WUXIANG_V6_ID,
  name: '无相禅宗',
  methods: SECT_METHODS.wuxiang,
  skills: WUXIANG_COMBAT.baseSkills,
  statuses: WUXIANG_COMBAT.statuses,
  paths: WUXIANG_PATHS,
};
