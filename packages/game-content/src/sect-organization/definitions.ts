import type { SectDefinition } from '@daoyou/game-domain/sects';
import { BAILU_DEFINITION } from './bailu/definition.js';
import { JIUJIE_DEFINITION } from './jiujie/definition.js';
import { LINGXIAO_DEFINITION } from './lingxiao/definition.js';
import { TIANYAN_DEFINITION } from './tianyan/definition.js';
import { WUXIANG_DEFINITION } from './wuxiang/definition.js';
import { WANQIAO_DEFINITION } from './wanqiao/definition.js';
import { GUANGHAN_DEFINITION } from './guanghan/definition.js';
import { DALEIYIN_DEFINITION } from './daleiyin/definition.js';
import { XIAOYUE_DEFINITION } from './xiaoyue/definition.js';
import { YOUDU_DEFINITION } from './youdu/definition.js';

/** Identity and version lookup without instantiating gameplay modules. */
export const SECT_ORGANIZATION_DEFINITIONS: Readonly<
  Record<string, SectDefinition>
> = Object.freeze(
  Object.fromEntries(
    [
      LINGXIAO_DEFINITION,
      WUXIANG_DEFINITION,
      TIANYAN_DEFINITION,
      YOUDU_DEFINITION,
      JIUJIE_DEFINITION,
      BAILU_DEFINITION,
      WANQIAO_DEFINITION,
      XIAOYUE_DEFINITION,
      DALEIYIN_DEFINITION,
      GUANGHAN_DEFINITION,
    ].map((definition) => [definition.id, definition]),
  ),
);

export function getSectOrganizationDefinition(sectId: string): SectDefinition {
  if (!Object.hasOwn(SECT_ORGANIZATION_DEFINITIONS, sectId)) {
    throw new Error(`未知宗门: ${sectId}`);
  }
  return SECT_ORGANIZATION_DEFINITIONS[sectId];
}
