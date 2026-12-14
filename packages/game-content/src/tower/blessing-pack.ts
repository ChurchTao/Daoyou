import { TOWER_BLESSING_IDS, type TowerBlessingId } from '@daoyou/game-domain/tower';
import { formatContentPackErrors } from '@daoyou/game-domain/content-pack-errors';

import { z } from 'zod';

import { bindCombatParameters, loadCombatDefinitions } from '../sects/asset-combat.js';
import strike from './data/blessing-strike.json' with { type: 'json' };
import raw from './data/blessings.json' with { type: 'json' };

const rate = z.number().positive().max(0.5);
const combatAttribute = z.enum([
  'physicalAtk',
  'magicAtk',
  'physicalDef',
  'magicDef',
  'speed',
  'maxHp',
  'healPower',
]);
export const TowerBlessingsPackShape = z.strictObject({
  $schema: z.string().optional(),
  formatVersion: z.literal(2),
  contentRevision: z.number().int().positive(),
  blessings: z
    .array(
      z.strictObject({
        id: z.enum(TOWER_BLESSING_IDS),
        name: z.string().min(1),
        icon: z.string().min(1),
        label: z.string().min(1),
        description: z.string().min(1),
        maxStacks: z.number().int().min(1).max(3),
        effect: z.discriminatedUnion('kind', [
          z.strictObject({
            kind: z.literal('attributes'),
            target: z.enum(['player', 'beasts']),
            attributes: z.array(combatAttribute).min(1),
            perStack: rate,
          }),
          z.strictObject({
            kind: z.literal('crit'),
            target: z.enum(['player', 'beasts']),
            perStack: rate,
          }),
          z.strictObject({
            kind: z.literal('damageDealt'),
            target: z.enum(['player', 'beasts']),
            perStack: rate,
          }),
          z.strictObject({
            kind: z.literal('damageTaken'),
            target: z.enum(['player', 'beasts']),
            perStack: rate,
          }),
        ]),
      }),
    )
    .length(TOWER_BLESSING_IDS.length),
  choices: z.strictObject({
    count: z.number().int().min(1).max(4),
    afterFloors: z
      .array(z.number().int().min(0).max(19))
      .min(1)
      .refine(
        (nodes) => new Set(nodes).size === nodes.length,
        '祝福节点不得重复',
      ),
  }),
});

export function loadTowerBlessingsPack(data: unknown) {
  const result = TowerBlessingsPackShape.superRefine((pack, ctx) => {
    if (
      new Set(pack.blessings.map((b) => b.id)).size !==
      TOWER_BLESSING_IDS.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['blessings'],
        message: '祝福 ID 必须完整且唯一',
      });
  }).safeParse(data);
  if (!result.success)
    throw new Error(
      formatContentPackErrors(
        'tower/data/blessings.json',
        data,
        result.error.issues,
      ),
    );
  return result.data;
}

export const TOWER_BLESSINGS_PACK = loadTowerBlessingsPack(raw);

export function compileTowerBlessingStrike(id: string, name: string, incoming: boolean, factor: number) {
  const data = bindCombatParameters(strike, { id, name, incoming, outgoing: !incoming, factor });
  return loadCombatDefinitions(data, 'tower/data/blessing-strike.json', 'tower').skills[0]!;
}

export function towerBlessingRule(
  id: TowerBlessingId,
  pack = TOWER_BLESSINGS_PACK,
) {
  return pack.blessings.find((b) => b.id === id)!;
}
