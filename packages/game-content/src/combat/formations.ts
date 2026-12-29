import { REALM_VALUES } from '@daoyou/constants/realms';
import { z } from 'zod';
import raw from './data/formations.json' with { type: 'json' };

export const MAX_FORMATION_SIZE = 5;
const ratio = z.number().min(0).max(1);
const size = z.int().min(1).max(MAX_FORMATION_SIZE);
const cap = z.int().min(0).max(MAX_FORMATION_SIZE);
const id = z.string().regex(/^[a-z][A-Za-z0-9]*$/);
const multipliers = z.number().min(1).max(3);
const additions = z.strictObject({
  count: z.tuple([cap, cap, cap]),
  hp: z.tuple([ratio, ratio, ratio]),
  output: z.tuple([ratio, ratio, ratio]),
});
// 独行固定为 1，三列只描述额外 1、2、3 名修士。
const budget = {
  coreHp: z.tuple([multipliers, multipliers, multipliers]),
  coreOutput: z.tuple([multipliers, multipliers, multipliers]),
};
const formation = z.strictObject({
  ...budget,
  coreCount: size.nullable(),
  add: additions.optional(),
  limits: z.strictObject({ seal: cap, heal: cap, revive: cap }),
});
const weight = z.number().positive().max(3);
const reinforcementTemplate = z.strictObject({
  name: z.string().trim().min(1),
  portrait: z.string().regex(/^icon:[a-z0-9_-]+$/),
  hpWeight: weight,
  attackWeight: weight,
  speedMultiplier: weight,
});
const scene = z.enum([
  'minePatrol',
  'examiner',
  'sectBounty',
  'breakthrough',
  'towerNormal',
  'towerElite',
  'towerBoss',
]);
export type ReinforcementId = z.infer<typeof scene>;
const reinforcement = z.strictObject({
  ...budget,
  add: additions,
  selection: z.enum(['ordered', 'floorRotation']),
  roster: z.array(id).min(1),
});
const encounters = z.enum([
  'normal',
  'elitePair',
  'single',
  'scout',
  'ambush',
  'guardian',
  'guardedBoss',
  'endurance',
  'fixed',
]);
export type FormationId = z.infer<typeof encounters>;

export function loadFormationPack(data: unknown) {
  const pack = z
    .strictObject({
      formatVersion: z.literal(2),
      formations: z.record(encounters, formation),
      missingReinforcementHpRatio: ratio,
      missingReinforcementOutputRatio: ratio,
      reinforcementTemplates: z.record(id, reinforcementTemplate),
      sectBountyScale: z.record(
        z.enum(REALM_VALUES),
        z.strictObject({ hp: weight, output: weight }),
      ),
      reinforcements: z.record(scene, reinforcement),
    })
    .parse(data);
  for (const [key, def] of Object.entries({
    ...pack.formations,
    ...pack.reinforcements,
  })) {
    const { coreHp, coreOutput, add } = def;
    if ('coreCount' in def && (def.coreCount === null) !== (key === 'fixed'))
      throw new Error(`${key} 仅固定编队可使用动态核心人数`);
    if (
      'coreCount' in def &&
      add &&
      (!def.coreCount || def.coreCount + add.count[2] > MAX_FORMATION_SIZE)
    )
      throw new Error(`${key} 核心与增援规模不符`);
    if (add && add.count[2] === 0) throw new Error(`${key} 未使用的增援配置`);
    for (let i = 0; i < 3; i++) {
      if (
        i > 0 &&
        (coreHp[i] < coreHp[i - 1] || coreOutput[i] < coreOutput[i - 1])
      )
        throw new Error(`${key} 核心曲线倒挂`);
      if (!add) continue;
      const delta = add.count[i] - (add.count[i - 1] ?? 0);
      if (delta < 0 || delta > 1)
        throw new Error(`${key} 相邻档最多增加一名随从`);
      if (
        (add.count[i] === 0) !== (add.hp[i] === 0) ||
        (add.count[i] === 0) !== (add.output[i] === 0)
      )
        throw new Error(`${key} 增援份额与人数不符`);
      if (i > 0) {
        for (const field of ['hp', 'output'] as const) {
          if (
            add.count[i] * add[field][i] <
            add.count[i - 1] * add[field][i - 1]
          )
            throw new Error(`${key} 增援总份额倒挂`);
        }
      }
    }
  }
  for (const key of scene.options) {
    const config = pack.reinforcements[key];
    if (config.selection === 'floorRotation' && !key.startsWith('tower'))
      throw new Error(`${key} 无楼层信息，无法按层轮换`);
    for (const template of config.roster)
      if (!Object.hasOwn(pack.reinforcementTemplates, template))
        throw new Error(`${key} 引用未知增援模板：${template}`);
  }
  return pack;
}
export const FORMATION_PACK = loadFormationPack(raw);
