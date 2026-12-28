import { ATTR_NAMES } from '@daoyou/combat-core/constants';
import { freezeDefinition } from '@daoyou/combat-core/definitions';
import type { Attrs } from '@daoyou/combat-core/types';
import { REALM_STAGE_VALUES, REALM_VALUES } from '@daoyou/constants/realms';
import { ASSISTANT_ROLES } from '@daoyou/game-domain/assistants';
import { getRealmStageLevel } from '@daoyou/game-domain/progression';
import { z } from 'zod';
import raw from './data/assistant-growth.json' with { type: 'json' };

const levels = REALM_VALUES.flatMap((realm) =>
  REALM_STAGE_VALUES.map((stage) => getRealmStageLevel(realm, stage)),
);
const keys = ATTR_NAMES.filter((k) => k !== 'hp' && k !== 'mp');
const ratios = new Set(['critRate', 'spellCritRate', 'physicalFuryRate']);
const growth = z.strictObject({
  formatVersion: z.literal(1),
  levels: z.array(z.int()).length(levels.length),
  common: z.partialRecord(z.enum(keys), z.number()),
  profiles: z.record(
    z.enum(ASSISTANT_ROLES),
    z.partialRecord(z.enum(keys), z.array(z.number()).length(levels.length)),
  ),
});
type Row = Omit<Attrs, 'hp' | 'mp'>;
type Growth = Record<
  (typeof ASSISTANT_ROLES)[number],
  Record<number, Readonly<Row>>
>;

export function loadAssistantGrowth(input: unknown): Growth {
  const { levels: actual, common, profiles } = growth.parse(input);
  if (levels.some((level, i) => level !== actual[i]))
    throw new Error('助战成长等级与境界不一致');
  const result = {} as Growth;
  for (const profile of ASSISTANT_ROLES) {
    const columns = profiles[profile];
    result[profile] = {};
    for (const [i, level] of levels.entries()) {
      const row = {} as Row;
      for (const key of keys) {
        const value = common[key] ?? columns[key]?.[i];
        if (
          value === undefined ||
          (common[key] !== undefined && columns[key] !== undefined)
        )
          throw new Error(`${profile}.${key} 缺失或重复`);
        const min = key === 'maxHp' || key === 'speed' ? 1 : 0;
        if (
          value < min ||
          (ratios.has(key) ? value > 1 : !Number.isSafeInteger(value))
        )
          throw new Error(`${profile}.${key} 在 ${level} 级越界`);
        row[key] = value;
      }
      result[profile][level] = row;
    }
  }
  return freezeDefinition(result);
}
export const ASSISTANT_GROWTH = loadAssistantGrowth(raw);
