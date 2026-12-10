import { SECT_METHODS } from './method-pack.js';
import { TIANYAN_STATUSES } from './tianyan-foundation.js';
import { TIANYAN_PATHS } from './tianyan-path-pack.js';
import { TIANYAN_SKILLS } from './tianyan-skill-pack.js';
import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
export {
  TIANYAN_ELEMENTS, TIANYAN_FACT, TIANYAN_MARK_KIND, TIANYAN_REACTIONS, TIANYAN_STATUS_ID,
  tianyanElementOf, tianyanMarkId, tianyanMarkOf, tianyanNodePassive, tianyanReactionOf, tianyanUltimateForm,
  type TianyanElement,
} from './tianyan-foundation.js';
export { TIANYAN_ORDINARY, TIANYAN_SKILL_ID } from './tianyan-skill-pack.js';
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
export const TIANYAN_V6_DEFINITION: SectDefinitionV6 = {
  id: TIANYAN_V6_ID,
  name: '天衍圣地',
  methods: SECT_METHODS.tianyan,
  skills: TIANYAN_SKILLS,
  statuses: TIANYAN_STATUSES,
  paths: TIANYAN_PATHS,
};
