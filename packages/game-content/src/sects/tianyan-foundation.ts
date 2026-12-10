import type { StatusDef, Unit } from '@daoyou/combat-core/types';

export const TIANYAN_MARK_KIND = 'tianyan.status.mark';
export const TIANYAN_STATUS_ID = {
  Bind: 'tianyan.status.bind',
  Weaken: 'tianyan.status.weaken',
  Seal: 'tianyan.status.seal',
  Crack: 'tianyan.status.foundation_break',
  Melt: 'tianyan.status.melt',
  Regrowth: 'tianyan.status.regrowth',
  Refuse: 'tianyan.status.refuse',
  Haste: 'tianyan.status.haste',
  Rest: 'tianyan.status.rest',
} as const;
export const TIANYAN_ELEMENTS = [
  'wood',
  'fire',
  'earth',
  'metal',
  'water',
] as const;
export type TianyanElement = (typeof TIANYAN_ELEMENTS)[number];
type Reaction = {
  name: string;
  mark: TianyanElement;
  kind: 'generate' | 'overcome';
};
export const TIANYAN_REACTIONS = {
  wood: [
    { name: '滋荣', mark: 'water', kind: 'generate' },
    { name: '裂土', mark: 'earth', kind: 'overcome' },
  ],
  fire: [
    { name: '燎原', mark: 'wood', kind: 'generate' },
    { name: '熔锋', mark: 'metal', kind: 'overcome' },
  ],
  earth: [
    { name: '烬垒', mark: 'fire', kind: 'generate' },
    { name: '截流', mark: 'water', kind: 'overcome' },
  ],
  metal: [
    { name: '淬锋', mark: 'earth', kind: 'generate' },
    { name: '断枝', mark: 'wood', kind: 'overcome' },
  ],
  water: [
    { name: '凝露', mark: 'metal', kind: 'generate' },
    { name: '蒸腾', mark: 'fire', kind: 'overcome' },
  ],
} as const satisfies Record<TianyanElement, readonly Reaction[]>;
export const TIANYAN_FACT = {
  Started: 'tianyan_started',
  Generate: 'tianyan_generate_round',
  Overcome: 'tianyan_overcome_round',
  ControlReady: 'tianyan_control_ready',
  Heaven: 'tianyan_heaven_round',
} as const;
export const tianyanMarkId = (element: TianyanElement) =>
  TIANYAN_MARK_KIND + '.' + element;
export const tianyanNodePassive = (node: string) =>
  'tianyan.passive.mobile.' + node;
export const tianyanElementOf = (id: string) =>
  TIANYAN_ELEMENTS.find((element) => id === 'tianyan.skill.' + element);
export const tianyanMarkOf = (unit: Unit) =>
  TIANYAN_ELEMENTS.find((element) =>
    unit.statuses.some((status) => status.id === tianyanMarkId(element)),
  );
export function tianyanReactionOf(unit: Unit, element: TianyanElement) {
  const mark = tianyanMarkOf(unit);
  return TIANYAN_REACTIONS[element].find((reaction) => reaction.mark === mark);
}
export function tianyanUltimateForm(unit: Unit, round: number) {
  if (round < 2) return undefined;
  if (unit.combatFacts?.[TIANYAN_FACT.Generate] === round - 1)
    return 'generate';
  if (unit.combatFacts?.[TIANYAN_FACT.Overcome] === round - 1)
    return 'overcome';
}

const names = ['木', '火', '土', '金', '水'];
const status = (
  id: string,
  name: string,
  options: Partial<StatusDef> = {},
): StatusDef => ({
  id,
  kind: id,
  name,
  school: 'tianyan',
  category: 'debuff',
  ...options,
});

export const TIANYAN_STATUSES: StatusDef[] = [
  ...TIANYAN_ELEMENTS.map((element, i) =>
    status(tianyanMarkId(element), names[i] + '行法印', {
      kind: TIANYAN_MARK_KIND,
      category: 'buff',
      untilBattleEnd: true,
      persistWhenDowned: true,
      dispellable: false,
      extendable: false,
      description: '由普通五行神通留下，决定下一道五行神通的生克。',
    }),
  ),
  status(TIANYAN_STATUS_ID.Bind, '森罗缚', {
    priority: 'targetFact.tianyan_slow',
    speedMod: '-targetFact.tianyan_slow',
    description: '降低速度，影响下一回合出手顺序。',
  }),
  status(TIANYAN_STATUS_ID.Weaken, '山河压伤', {
    description: '压低下一次符合条件的直接物法伤害。',
  }),
  status(TIANYAN_STATUS_ID.Seal, '截流', {
    dispelClass: 'seal',
    isSeal: true,
    sealScope: 'skills',
    expireSameRound: true,
    description: '至施加回合末封印神通。期间仍可普攻或使用主动器诀。',
  }),
  status(TIANYAN_STATUS_ID.Crack, '裂土', {
    attrMods: {
      magicDef: '-targetFact.tianyan_spell_break',
      physicalDef: '-targetFact.tianyan_phys_break',
    },
    priority: 'targetFact.tianyan_spell_break+targetFact.tianyan_phys_break',
  }),
  status(TIANYAN_STATUS_ID.Melt, '熔锋', {
    attrMods: {
      physicalAtk: '-targetFact.tianyan_phys_melt',
      magicAtk: '-targetFact.tianyan_spell_melt',
    },
    priority: 'targetFact.tianyan_phys_melt+targetFact.tianyan_spell_melt',
  }),
  status(TIANYAN_STATUS_ID.Regrowth, '滋荣', {
    category: 'buff',
    extendable: false,
    description: '在指定回合恢复气血。',
  }),
  status(TIANYAN_STATUS_ID.Refuse, '拒护', {
    description: '降低下一面新施加的普通物法护盾。',
  }),
  status(TIANYAN_STATUS_ID.Haste, '后着', { category: 'buff', speedMod: 25 }),
  status(TIANYAN_STATUS_ID.Rest, '归元调息', {
    category: 'control',
    dispellable: false,
    selfRestriction: 'rest',
  }),
];
