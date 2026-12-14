import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';
import { z } from 'zod';
import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import raw from './data/methods.json' with { type: 'json' };
import type { SectMethodDefV6, CombatV6SectId } from '@daoyou/game-domain/combat';

const panel = z.strictObject({
  attr: z.enum(ATTR_NAMES),
  mode: z.enum(['add', 'multiply']),
  value: z.number().min(0).max(10000).multipleOf(0.000001),
});

const methods = z.array(z.strictObject({
  id: z.string().regex(/^[a-z]+\.method\.[a-z_]+$/),
  slot: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(500).optional(),
  isPrimary: z.boolean(),
  levelFact: z.string().regex(/^[a-z][a-z0-9_]*$/).optional(),
  panelLevelCap: z.number().int().positive().max(180).optional(),
  panel: panel.optional(),
  additionalPanels: z.array(panel).min(1).optional(),
})).length(6);
export const SectMethodsPackShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(1),
  contentRevision: z.number().int().positive(),
  sects: z.strictObject({ lingxiao: methods, youdu: methods, wuxiang: methods, tianyan: methods, jiujie: methods, bailu: methods, wanqiao: methods, xiaoyue: methods, daleiyin: methods, guanghan: methods }),
});
export function loadSectMethodsPack(data: unknown) {
  const result = SectMethodsPackShape.superRefine((pack, ctx) => {
    for (const [sectId, entries] of Object.entries(pack.sects)) {
      const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path: ['sects', sectId, ...path], message });
      if (entries.filter(m => m.isPrimary).length !== 1) issue([], '必须恰有一个主心法');
      entries.forEach((method, index) => {
        const stats = [...(method.panel ? [method.panel] : []), ...(method.additionalPanels ?? [])];
        if (new Set(stats.map(entry => entry.attr)).size !== stats.length) issue([index, 'additionalPanels'], '心法面板属性重复');
        if (!method.id.startsWith(sectId + '.method.')) issue([index, 'id'], '心法 ID 不属于当前宗门：' + method.id);
        if (entries.findIndex(m => m.id === method.id) !== index) issue([index, 'id'], '心法 ID 重复：' + method.id);
        if (entries.findIndex(m => m.slot === method.slot) !== index) issue([index, 'slot'], '心法槽位重复：' + method.id);
        if (method.levelFact) {
          if (!method.levelFact.startsWith(sectId + '_')) issue([index, 'levelFact'], '心法事实名须以宗门 ID 加下划线开头');
          if (entries.findIndex(m => m.levelFact === method.levelFact) !== index) issue([index, 'levelFact'], '心法事实名重复：' + method.levelFact);
        }
      });
    }
  }).safeParse(data);
  if (!result.success) throw new Error(formatContentPackErrors('content/data/methods.json', data, result.error.issues));
  return result.data;
}
export const SECT_METHODS: Record<CombatV6SectId, SectMethodDefV6[]> = loadSectMethodsPack(raw).sects;
