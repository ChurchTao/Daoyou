import { SECT_METHODS } from './method-pack.js';
import { TIANYAN_STATUSES } from './tianyan-foundation.js';
import { TIANYAN_PATHS } from './tianyan-path-pack.js';
import { TIANYAN_SKILLS } from './tianyan-skill-pack.js';
import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
export { TIANYAN_REACTIONS_V1 } from './tianyan-foundation.js';
export { TIANYAN_CHAOS_READY, TIANYAN_HARMONY, tianyanLitMarkIds } from './tianyan-harmony.js';
export { TIANYAN_DOUBLE_READY_ROUND } from './tianyan-reactions.js';
export type {
  TianyanElementV1,
  TianyanReactionDefV1,
  TianyanReactionKindV1,
} from './tianyan-foundation.js';
export const TIANYAN_V6_ID = 'tianyan';
export const TIANYAN_PATH_ID = {
  Hetu: 'tianyan.path.hetu',
  Luoshu: 'tianyan.path.luoshu',
} as const;
export const TIANYAN_METHOD_ID = {
  Canon: 'tianyan.method.canon',
  Wood: 'tianyan.method.wood',
  Fire: 'tianyan.method.fire',
  Earth: 'tianyan.method.earth',
  Metal: 'tianyan.method.metal',
  Water: 'tianyan.method.water',
} as const;
export const TIANYAN_SKILL_ID = {
  Wood: 'tianyan.skill.wood',
  Fire: 'tianyan.skill.fire',
  Earth: 'tianyan.skill.earth',
  Metal: 'tianyan.skill.metal',
  Water: 'tianyan.skill.water',
  Ward: 'tianyan.skill.ward',
  Clarity: 'tianyan.skill.clarity',
  Borrow: 'tianyan.skill.borrow',
  Truce: 'tianyan.skill.truce',
} as const;
export const TIANYAN_MARK_KIND = 'tianyan.status.mark';
export const TIANYAN_V6_DEFINITION: SectDefinitionV6 = {
  id: TIANYAN_V6_ID,
  name: '天衍圣地',
  methods: SECT_METHODS.tianyan,
  skills: TIANYAN_SKILLS.baseSkills,
  statuses: TIANYAN_STATUSES,
  paths: TIANYAN_PATHS,
};
