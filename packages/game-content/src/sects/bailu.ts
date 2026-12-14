import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
import { BAILU_COMBAT } from './bailu-pack.js';
import { BAILU_PATHS } from './bailu-path-pack.js';
import { SECT_METHODS } from './method-pack.js';

export const BAILU_V6_ID = 'bailu' as const;
export const BAILU_PATH_ID = { Edict: 'bailu.path.edict', Song: 'bailu.path.song' } as const;
export const BAILU_METHOD_ID = { Canon: 'bailu.method.canon', Song: 'bailu.method.song', Edict: 'bailu.method.edict', Recovery: 'bailu.method.recovery', Bearing: 'bailu.method.bearing', Step: 'bailu.method.step' } as const;
export const BAILU_SKILL_ID = {
  Shihun: 'bailu.skill.shihun',
  Dingshen: 'bailu.skill.dingshen',
  Luanshen: 'bailu.skill.luanshen',
  Shiyi: 'bailu.skill.shiyi',
  Zhuxie: 'bailu.skill.zhuxie',
  Hushen: 'bailu.skill.hushen',
  Jinsheng: 'bailu.skill.jinsheng',
  Qingxin: 'bailu.skill.qingxin',
} as const;
export const BAILU_STATUS_ID = {
  Soul: 'bailu.status.soul',
  Still: 'bailu.status.still',
  Confusion: 'bailu.status.confusion',
  Memory: 'bailu.status.memory',
  Focus: 'bailu.status.focus',
  Guard: 'bailu.status.guard',
  Clarity: 'bailu.status.clarity',
  Moon: 'bailu.status.moon',
  Shade: 'bailu.status.shade',
  Trail: 'bailu.status.trail',
  Thunder: 'bailu.status.thunder',
} as const;

export const BAILU_V6_DEFINITION: SectDefinitionV6 = { id: BAILU_V6_ID, name: '白鹿书院', methods: SECT_METHODS.bailu, skills: BAILU_COMBAT.baseSkills, statuses: BAILU_COMBAT.statuses, paths: BAILU_PATHS };
