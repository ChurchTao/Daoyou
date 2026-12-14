import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
import { SECT_METHODS } from './method-pack.js';
import { WANQIAO_COMBAT } from './wanqiao-pack.js';
import { WANQIAO_PATHS } from './wanqiao-path-pack.js';

export const WANQIAO_V6_ID = 'wanqiao' as const;
export const WANQIAO_PATH_ID = { Resonance: 'wanqiao.path.resonance', Subtlety: 'wanqiao.path.subtlety' } as const;
export const WANQIAO_METHOD_ID = { Canon: 'wanqiao.method.canon', Tone: 'wanqiao.method.tone', Undertone: 'wanqiao.method.undertone', Rest: 'wanqiao.method.rest', Hollow: 'wanqiao.method.hollow', Breath: 'wanqiao.method.breath' } as const;
export const WANQIAO_RESOURCE_ID = { Chime: 'wanqiao.resource.chime' } as const;
export const WANQIAO_GATHER_PASSIVE_ID = 'wanqiao.passive.gathering';
export const WANQIAO_SKILL_ID = {
  Chorus: 'wanqiao.skill.chorus',
  Pierce: 'wanqiao.skill.pierce',
  Harmony: 'wanqiao.skill.harmony',
  Refill: 'wanqiao.skill.blood_refill',
  Flow: 'wanqiao.skill.clear_chime',
  Wind: 'wanqiao.skill.pine_chord',
  Resonate: 'wanqiao.skill.resonate',
  Ultimate: 'wanqiao.skill.rage_finisher',
} as const;
export const WANQIAO_STATUS_ID = {
  Harmony: 'wanqiao.status.gathering_song',
  FlowSelf: 'wanqiao.status.flow_self',
  FlowAlly: 'wanqiao.status.flow_ally',
  WindSelf: 'wanqiao.status.wind_self',
  WindAlly: 'wanqiao.status.wind_ally',
  Gathered: 'wanqiao.status.gathered',
  Echo: 'wanqiao.status.echo_power',
  Hundred: 'wanqiao.status.hundred_echoes',
  Voices: 'wanqiao.status.many_voices',
  Accumulated: 'wanqiao.status.stacking_echo',
  ClearTone: 'wanqiao.status.clear_tone',
  Recovery: 'wanqiao.status.recovery',
} as const;

export const WANQIAO_V6_DEFINITION: SectDefinitionV6 = {
  id: WANQIAO_V6_ID, name: '万窍山', methods: SECT_METHODS.wanqiao,
  skills: WANQIAO_COMBAT.baseSkills, statuses: WANQIAO_COMBAT.statuses, paths: WANQIAO_PATHS,
};
