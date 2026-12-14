import { createSectRuntime, resolveSectPresentation } from '../core/index.js';
import type {
  ResolvedSectPresentation,
  SectModule,
  SectPresentationTheme,
} from '../core/index.js';
import {
  LINGXIAO_MODULE,
  LINGXIAO_SECT_PRESENTATION,
} from './lingxiao/index.js';
import { WUXIANG_MODULE, WUXIANG_SECT_PRESENTATION } from './wuxiang/index.js';
import { TIANYAN_MODULE, TIANYAN_SECT_PRESENTATION } from './tianyan/index.js';
import { YOUDU_MODULE, YOUDU_SECT_PRESENTATION } from './youdu/index.js';
import { JIUJIE_MODULE, JIUJIE_SECT_PRESENTATION } from './jiujie/index.js';
import { BAILU_MODULE, BAILU_SECT_PRESENTATION } from './bailu/index.js';
import { WANQIAO_MODULE, WANQIAO_SECT_PRESENTATION } from './wanqiao/index.js';
import { XIAOYUE_MODULE, XIAOYUE_SECT_PRESENTATION } from './xiaoyue/index.js';
import { GUANGHAN_DEFINITION, GUANGHAN_SECT_PRESENTATION } from '@daoyou/game-content/sect-organization/guanghan';
import { DALEIYIN_DEFINITION, DALEIYIN_SECT_PRESENTATION } from '@daoyou/game-content/sect-organization/daleiyin';
import { StandardSectModule } from '../core/index.js';

export interface ProductionSectEntry {
  module: SectModule;
  presentation?: SectPresentationTheme;
}

export function createProductionSectCatalog(
  entries: readonly ProductionSectEntry[],
): readonly ProductionSectEntry[] {
  const ids = entries.map((entry) => entry.module.definition.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error('生产宗门目录存在重复宗门 ID');
  }
  for (const entry of entries) {
    resolveSectPresentation(entry.module.definition.id, entry.presentation);
  }
  return Object.freeze([...entries]);
}

/** 生产宗门唯一组合根。测试夹具不得进入这里。 */
export const PRODUCTION_SECTS = createProductionSectCatalog([
  {
    module: LINGXIAO_MODULE,
    presentation: LINGXIAO_SECT_PRESENTATION,
  },
  {
    module: WUXIANG_MODULE,
    presentation: WUXIANG_SECT_PRESENTATION,
  },
  {
    module: TIANYAN_MODULE,
    presentation: TIANYAN_SECT_PRESENTATION,
  },
  {
    module: YOUDU_MODULE,
    presentation: YOUDU_SECT_PRESENTATION,
  },
  {
    module: JIUJIE_MODULE,
    presentation: JIUJIE_SECT_PRESENTATION,
  },
  {
    module: BAILU_MODULE,
    presentation: BAILU_SECT_PRESENTATION,
  },
  {
    module: WANQIAO_MODULE,
    presentation: WANQIAO_SECT_PRESENTATION,
  },
  {
    module: XIAOYUE_MODULE,
    presentation: XIAOYUE_SECT_PRESENTATION,
  },
  { module: new StandardSectModule(GUANGHAN_DEFINITION, { minimumRealm: '筑基' }), presentation: GUANGHAN_SECT_PRESENTATION },
  { module: new StandardSectModule(DALEIYIN_DEFINITION), presentation: DALEIYIN_SECT_PRESENTATION },
]);

export const PRODUCTION_SECT_IDS = PRODUCTION_SECTS.map(
  (entry) => entry.module.definition.id,
);
export const PRODUCTION_SECT_PRESENTATIONS: Readonly<
  Record<string, ResolvedSectPresentation>
> = Object.freeze(
  Object.fromEntries(
    PRODUCTION_SECTS.map((entry) => [
      entry.module.definition.id,
      resolveSectPresentation(entry.module.definition.id, entry.presentation),
    ]),
  ),
);
export const productionSectRuntime = createSectRuntime(
  PRODUCTION_SECTS.map((entry) => entry.module),
);
export const sectRegistry = productionSectRuntime.registry;
