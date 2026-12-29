import { z } from 'zod';
import raw from './data/formations.json' with { type: 'json' };

export const MAX_FORMATION_SIZE = 5;
const ratio = z.number().positive().max(1);
const size = z.int().min(1).max(MAX_FORMATION_SIZE);
const cap = z.int().min(0).max(MAX_FORMATION_SIZE);
const id = z.string().regex(/^[a-z][A-Za-z0-9]*$/);
const hp = z.tuple([ratio, ratio, ratio, z.literal(1)]);
const formation = z.strictObject({
  core: id,
  // 不填人数表时保留整组，不能增删互保、共生等必要单位。
  size: z.tuple([size, size, size, size]).optional(),
  add: z.strictObject({ profile: id, hp: ratio, output: ratio }).optional(),
  limits: z.strictObject({ seal: cap, heal: cap, revive: cap }),
});

const ratios = z.tuple([ratio, ratio, ratio]);
const multiplier = z.number().min(1).max(3);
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
  selection: z.enum(['ordered', 'floorRotation']),
  roster: z.array(id).min(1),
  coreHp: z.tuple([multiplier, multiplier, multiplier]),
  count: z.tuple([size, size, size]),
  hp: ratios,
  output: ratios,
});
export function loadFormationPack(data: unknown) {
  const pack = z
    .strictObject({
      formatVersion: z.literal(1),
      profiles: z.record(id, hp),
      formations: z.record(id, formation),
      missingReinforcementHpRatio: z.number().min(0).max(1),
      reinforcementTemplates: z.record(id, reinforcementTemplate),
      reinforcements: z.record(scene, reinforcement),
    })
    .parse(data);
  for (const [key, values] of Object.entries(pack.profiles)) {
    if (values.some((v, i) => i > 0 && v < values[i - 1]))
      throw new Error(`${key} 气血曲线倒挂`);
  }
  for (const key of Object.keys(raw.formations)) {
    if (!Object.hasOwn(pack.formations, key))
      throw new Error(`缺少阵型：${key}`);
  }
  for (const [key, { core, size, add }] of Object.entries(pack.formations)) {
    if (
      !Object.hasOwn(pack.profiles, core) ||
      (add && !Object.hasOwn(pack.profiles, add.profile))
    )
      throw new Error(`${key} 引用未知气血曲线`);
    if (size?.some((n, i) => i > 0 && (n < size[i - 1] || n > size[i - 1] + 1)))
      throw new Error(`${key} 相邻档最多增加一名随从`);
    if (Boolean(size && size[3] > size[0]) !== Boolean(add))
      throw new Error(`${key} 随从配置与阵型人数不符`);
  }
  for (const key of scene.options) {
    const config = pack.reinforcements[key];
    if (config.selection === 'floorRotation' && !key.startsWith('tower'))
      throw new Error(`${key} 无楼层信息，无法按层轮换`);
    for (const template of config.roster) {
      if (!Object.hasOwn(pack.reinforcementTemplates, template))
        throw new Error(`${key} 引用未知增援模板：${template}`);
    }
    if (
      config.count.some(
        (n, i) =>
          n < (config.count[i - 1] ?? 0) || n > (config.count[i - 1] ?? 0) + 1,
      )
    )
      throw new Error(`${key} 增援人数无效`);
  }
  return pack;
}

export type FormationId = keyof typeof raw.formations;
export const FORMATION_PACK = loadFormationPack(raw);
