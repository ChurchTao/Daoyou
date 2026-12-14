import type { SectDefinitionV6 } from '@daoyou/game-domain/combat';
import { GUANGHAN_COMBAT } from './guanghan-pack.js';
import { GUANGHAN_PATHS } from './guanghan-path-pack.js';
import { SECT_METHODS } from './method-pack.js';

export const GUANGHAN_V6_DEFINITION: SectDefinitionV6 = {
  id: 'guanghan',
  name: '广寒宫',
  methods: SECT_METHODS.guanghan,
  skills: GUANGHAN_COMBAT.baseSkills,
  statuses: GUANGHAN_COMBAT.statuses,
  paths: GUANGHAN_PATHS,
};
