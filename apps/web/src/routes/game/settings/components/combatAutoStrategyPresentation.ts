import type { AutoSettings } from '@daoyou/contracts/combat/auto';
import type {
  AutoConditionV2,
  AutoNumberTestV2,
  AutoPlanV2,
  AutoPredicateV2,
  AutoRuleV2,
  AutoStatusV2,
  AutoTargetV2,
} from '@daoyou/game-domain/combat/auto';
import type { AutoCatalogV2 } from '@daoyou/game-rules/combat/auto';
export type View = AutoSettings<AutoCatalogV2>;
export type Policy = AutoPlanV2['character'] | AutoPlanV2['beasts']['common'];
export type Rule = AutoRuleV2;
export type Context = { catalog: AutoCatalogV2; resources: View['resources'] };
export const character = {
  sect: '宗门智能',
  customFirst: '自定义优先',
  custom: '完全自定义',
};
export const beasts = {
  smart: '灵兽智能',
  attack: '普通攻击',
  spell: '法术优先',
  active: '主动技能优先',
  support: '辅助优先',
  protectOwner: '保护主人',
  defend: '防御优先',
  custom: '自定义',
};
export const modes = { ...character, ...beasts };
export const relations = {
  self: '自身',
  owner: '主人',
  ownPet: '本宠',
  ally: '我方',
  otherAlly: '其他友方',
  enemy: '敌方',
};
export const kinds = {
  any: '全部单位',
  nonPet: '非灵兽',
  player: '角色',
  pet: '灵兽',
  npc: '怪物',
};
export const lives = {
  standing: '存活',
  downed: '倒地',
  dead: '死亡',
  waiting: '等待复生',
  onField: '全部在场',
};
export const categories = {
  seal: '封印',
  control: '控制',
  dot: '持续伤害',
  buff: '增益',
  debuff: '减益',
  blocksRevive: '禁复活',
  revival: '复生',
  ice: '冰冻',
};
export const fields = {
  hpRatio: '气血比例',
  mpRatio: '法力比例',
  hp: '气血值',
  mp: '法力值',
  barrier: '护盾值',
  resource: '战斗资源',
  healingBlocked: '禁止治疗',
  status: '状态',
  statusCount: '状态数量',
  eligibleStatuses: '技能可处理状态数',
};
export const ops = {
  lt: '＜',
  lte: '≤',
  eq: '＝',
  gte: '≥',
  gt: '＞',
  between: '介于',
};
export const reasons: Record<string, string> = {
  sect: '宗门智能',
  smart: '智能估分',
  attack: '普攻兜底',
  defend: '防御兜底',
  forcedAttack: '强制普攻',
  noCompliantAction: '没有合规行动',
  invalidRule: '构筑已变',
  disabled: '已停用',
  cannotSubmit: '无法下令',
  condition: '条件未满足',
  noTarget: '无合法目标',
  unavailable: '行动不可用',
  noBenefit: '无有效收益',
};
export function blank(slot: number): AutoPlanV2 {
  return {
    name: ['战术一', '战术二', '战术三'][slot],
    character: {
      mode: 'sect',
      permissions: {},
      rules: [],
      fallback: { type: 'defend' },
    },
    beasts: {
      common: {
        mode: 'smart',
        rules: [],
        permissions: {},
        fallback: { type: 'smart' },
      },
      byInstance: {},
    },
  };
}
export function fresh(action: Rule['action'] = { type: 'attack' }): Rule {
  return {
    id: crypto.randomUUID(),
    enabled: true,
    when: { always: true },
    action,
  };
}
export const clearPet = (): Rule => ({
  ...fresh(),
  title: '优先清宠',
  target: {
    scope: { relation: 'enemy', kind: 'pet', life: 'standing' },
    where: [],
    order: [{ key: 'hpRatio', direction: 'asc' }],
  },
});
export const protect = (): Rule => ({
  ...fresh({ type: 'protect' }),
  title: '危急护主',
  when: {
    any: [
      {
        all: [
          {
            type: 'units',
            scope: { relation: 'owner', kind: 'player', life: 'standing' },
            where: [{ type: 'hpRatio', test: { op: 'lte', value: 40 } }],
            quantifier: 'exists',
          },
        ],
      },
    ],
  },
  target: {
    scope: { relation: 'owner', kind: 'player', life: 'standing' },
    where: [],
    order: [],
  },
});
export function actionName(a: Rule['action'], c: AutoCatalogV2) {
  if (a.type === 'skill')
    return c.skills.find((s) => s.id === a.skillId)?.name ?? '已失效技能';
  if (a.type === 'category') return beasts[a.category];
  return {
    attack: '普通攻击',
    protect: '保护',
    defend: '防御',
    summonNext: '补召下一只',
  }[a.type];
}
function test(t: AutoNumberTestV2) {
  return t.op === 'between' ? `${t.min}～${t.max}` : `${ops[t.op]}${t.value}`;
}
function status(s: AutoStatusV2, c: AutoCatalogV2) {
  if (s.by === 'category') return categories[s.category];
  return (
    c.statuses.find((v) =>
      s.by === 'id' ? v.id === s.statusId : v.kind === s.kind,
    )?.name ?? '失效状态'
  );
}
function predicate(p: AutoPredicateV2, c: AutoCatalogV2) {
  if (p.type === 'status')
    return `${p.present ? '有' : '无'}${p.source ? relations[p.source] + '施加的' : ''}${status(p.status, c)}${p.eligibleFor ? '（' + skillName(c, p.eligibleFor) + '可处理）' : ''}${p.permanent === true ? '整场' : p.permanent === false ? '限时' : ''}${p.iceAmount ? '冰量' + test(p.iceAmount) : ''}${p.stacks ? test(p.stacks) + '层' : ''}${p.remaining ? '剩余' + test(p.remaining) + '轮' : ''}`;
  if (p.type === 'healingBlocked') return p.present ? '禁疗' : '未禁疗';
  return (
    (p.type === 'statusCount' ? status(p.status, c) + '数' : fields[p.type]) +
    test(p.test) +
    (p.type.endsWith('Ratio') ? '%' : '')
  );
}
function skillName(c: AutoCatalogV2, id: string) {
  return c.skills.find((s) => s.id === id)?.name ?? '失效技能';
}
function condition(v: AutoConditionV2, c: AutoCatalogV2): string {
  switch (v.type) {
    case 'battle':
      return v.mode === 'pvp' ? '对战' : '历练';
    case 'round':
      return '回合' + test(v.test);
    case 'period':
      return `第${v.start}轮起每${v.every}轮`;
    case 'canSummon':
      return v.expected ? '可补召' : '不可补召';
    case 'units': {
      const e = v.eligible;
      const eligibility = e
        ? {
            attack: '可普攻',
            protect: '可保护',
            skill: '可选',
            heal: '可治疗',
            revive: '可复活',
            changeStatuses: '可处理状态',
          }[e.type] + ('skillId' in e ? `（${skillName(c, e.skillId)}）` : '')
        : '';
      return (
        (typeof v.quantifier === 'string'
          ? { exists: '存在', none: '不存在', all: '全部' }[v.quantifier]
          : '数量' + test(v.quantifier.count)) +
        relations[v.scope.relation] +
        (v.scope.kind === 'any' ||
        ['self', 'owner', 'ownPet'].includes(v.scope.relation)
          ? ''
          : kinds[v.scope.kind]) +
        (v.scope.life === 'standing' ? '' : lives[v.scope.life]) +
        eligibility +
        v.where.map((p) => predicate(p, c)).join('且')
      );
    }
    case 'skill':
      return (
        (c.skills.find((s) => s.id === v.skillId)?.name ?? '失效技能') +
        { available: '可用', unavailable: '不可用', hasTarget: '有目标' }[
          v.test
        ]
      );
    case 'reserveMp':
      return `${skillName(c, v.skillId)}${v.afterSkillId ? '、' + skillName(c, v.afterSkillId) : ''}后留蓝≥${v.minimum}`;
  }
}
export function describe(r: Rule, c: AutoCatalogV2) {
  return (
    ('any' in r.when
      ? r.when.any
          .map((g) => g.all.map((v) => condition(v, c)).join('且'))
          .join(' 或 ')
      : '始终') +
    ' → ' +
    actionName(r.action, c) +
    targetText(r.target, c)
  );
}
export function targetText(t: AutoTargetV2 | undefined, c: AutoCatalogV2) {
  if (!t) return '';
  return (
    ' · ' +
    relations[t.scope.relation] +
    (t.scope.kind === 'any' ||
    ['self', 'owner', 'ownPet'].includes(t.scope.relation)
      ? ''
      : `仅${kinds[t.scope.kind]}`) +
    (t.scope.life === 'standing' ? '' : lives[t.scope.life]) +
    t.where.map((p) => predicate(p, c)).join('且') +
    t.order
      .map(
        (p) =>
          ' · ' +
          (p.key === 'kindFirst'
            ? kinds[p.kind] + '优先'
            : p.key === 'relationFirst'
              ? relations[p.relation] + '优先'
              : 'direction' in p
                ? fields[p.key] + (p.direction === 'asc' ? '最低' : '最高')
                : p.key === 'statusFirst'
                  ? (p.present ? '有' : '无') + status(p.status, c) + '优先'
                  : p.key === 'expiresFirst'
                    ? '即将到期优先'
                    : p.key === 'eligibleStatuses'
                      ? '可处理状态最多'
                      : '智能估分'),
      )
      .join('')
  );
}

export const names = (
  items: { id: string; name: string }[],
): Record<string, string> =>
  Object.fromEntries(items.map((x) => [x.id, x.name]));
export const seal: AutoStatusV2 = { by: 'category', category: 'seal' };

export const low: AutoPredicateV2 = {
  type: 'hpRatio',
  test: { op: 'lte', value: 40 },
};
