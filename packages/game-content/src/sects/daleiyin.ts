import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
import { DALEIYIN_COMBAT } from './daleiyin-pack.js';
import { DALEIYIN_PATHS } from './daleiyin-path-pack.js';
import { SECT_METHODS } from './method-pack.js';

export const DALEIYIN_V6_ID = 'daleiyin';
export const DALEIYIN_PATH_ID = {
  Mercy: 'daleiyin.path.mercy',
  Vigil: 'daleiyin.path.vigil',
} as const;
export const DALEIYIN_SKILL_ID = {
  Heal: 'daleiyin.skill.rain_heal',
  Bell: 'daleiyin.skill.bell_strike',
  Guard: 'daleiyin.skill.golden_guard',
  Revive: 'daleiyin.skill.relight',
  Speed: 'daleiyin.skill.cloud_step',
  Cleanse: 'daleiyin.skill.wake',
  Ultimate: 'daleiyin.skill.last_lamp',
  Rain: 'daleiyin.skill.dharma_rain',
  Transfer: 'daleiyin.skill.take_burdens',
} as const;
export const DALEIYIN_STATUS_ID = {
  Bell: 'daleiyin.status.bell',
  StrongBell: 'daleiyin.status.strong_bell',
  Guard: 'daleiyin.status.guard',
  Speed: 'daleiyin.status.speed',
  Revive: 'daleiyin.status.relight',
  Share: 'daleiyin.status.share',
  Ward: 'daleiyin.status.ward',
  Rest: 'daleiyin.status.rest',
} as const;

export const DALEIYIN_V6_DEFINITION: SectDefinitionV6 = {
  id: DALEIYIN_V6_ID,
  name: '大雷音宗',
  methods: SECT_METHODS.daleiyin,
  skills: DALEIYIN_COMBAT.baseSkills,
  statuses: DALEIYIN_COMBAT.statuses,
  paths: DALEIYIN_PATHS,
};
