type StatusChoice = { kind: string; statusId?: string; label: string };
type TargetStatusChoice = StatusChoice & {
  side: 'ally' | 'enemy';
  ownedBySelf: boolean;
};

type StatusChoices = {
  self: readonly StatusChoice[];
  target: readonly TargetStatusChoice[];
};

/** Only combat states with a useful player-facing tactical meaning are editable. */
const choices: Record<string, StatusChoices> = {
  xiaoyue: {
    self: [
      { kind: 'xiaoyue.status.transform', statusId: 'xiaoyue.status.transform', label: '兽形' },
      { kind: 'xiaoyue.status.gather', statusId: 'xiaoyue.status.gather', label: '蓄羽' },
      { kind: 'xiaoyue.status.breath', statusId: 'xiaoyue.status.breath', label: '养息' },
      { kind: 'xiaoyue.status.union', statusId: 'xiaoyue.status.union', label: '合息' },
    ],
    target: [],
  },
  wanqiao: {
    self: [
      { kind: 'wanqiao.hollow', statusId: 'wanqiao.status.hollow', label: '含虚' },
      { kind: 'wanqiao.harmony', statusId: 'wanqiao.status.harmony', label: '和鸣' },
      { kind: 'wanqiao.distill', statusId: 'wanqiao.status.distill', label: '叠韵' },
    ],
    target: [
      { kind: 'wanqiao.mist', statusId: 'wanqiao.status.echo', label: '自己留下的留音', side: 'enemy', ownedBySelf: true },
      { kind: 'wanqiao.vulnerable', statusId: 'wanqiao.status.vulnerable', label: '无声之章', side: 'enemy', ownedBySelf: true },
    ],
  },
  bailu: {
    self: [
      { kind: 'bailu.guard', statusId: 'bailu.status.guard', label: '虚幻护身' },
      { kind: 'bailu.focus', statusId: 'bailu.status.focus', label: '凝意' },
      { kind: 'bailu.clarity', statusId: 'bailu.status.clarity', label: '清心抗封' },
    ],
    target: [
      { kind: 'bailu.seal', label: '书院言令', side: 'enemy', ownedBySelf: false },
      { kind: 'bailu.seal', statusId: 'bailu.status.soul', label: '失魂', side: 'enemy', ownedBySelf: false },
      { kind: 'bailu.seal', statusId: 'bailu.status.still', label: '定身', side: 'enemy', ownedBySelf: false },
      { kind: 'bailu.seal', statusId: 'bailu.status.confusion', label: '乱神', side: 'enemy', ownedBySelf: false },
      { kind: 'bailu.memory', statusId: 'bailu.status.memory', label: '失念', side: 'enemy', ownedBySelf: false },
    ],
  },
  lingxiao: {
    self: [
      { kind: 'lingxiao.waiting', label: '惊雷护盾' },
      { kind: 'lingxiao.waiting_break', label: '惊雷破势' },
      { kind: 'lingxiao.shadow', label: '惊鸿' },
      { kind: 'lingxiao.sword_aura', label: '破极剑意' },
    ],
    target: [
      { kind: 'lingxiao.wound', label: '重创', side: 'enemy', ownedBySelf: false },
      { kind: 'lingxiao.sword_aura', label: '破极剑意', side: 'ally', ownedBySelf: false },
    ],
  },
  youdu: {
    self: [{ kind: 'youdu.insight', label: '洞幽法眼' }],
    target: [
      {
        kind: 'youdu.poison',
        label: '魂毒',
        side: 'enemy',
        ownedBySelf: false,
      },
      {
        kind: 'youdu.siphon',
        label: '摄魂',
        side: 'enemy',
        ownedBySelf: false,
      },
      { kind: 'youdu.slow', label: '滞魂', side: 'enemy', ownedBySelf: false },
      {
        kind: 'youdu.soul_seal',
        label: '拘灵',
        side: 'enemy',
        ownedBySelf: false,
      },
    ],
  },
  wuxiang: {
    self: [
      { kind: 'wuxiang.open_vessel', label: '无相开藏' },
      { kind: 'wuxiang.ward', label: '佛心度厄护盾' },
    ],
    target: [
      { kind: 'wuxiang.ward', label: '佛心度厄护盾', side: 'ally', ownedBySelf: false },
      { kind: 'wuxiang.ice', label: '自己施加的冰封', side: 'enemy', ownedBySelf: true },
      { kind: 'wuxiang.fire_mark', label: '自己留下的火纹', side: 'enemy', ownedBySelf: true },
    ],
  },
  tianyan: {
    self: [
      { kind: 'tianyan.status.mark', label: '任意法印' },
      {
        kind: 'tianyan.status.mark',
        statusId: 'tianyan.status.mark.wood',
        label: '木印',
      },
      {
        kind: 'tianyan.status.mark',
        statusId: 'tianyan.status.mark.fire',
        label: '火印',
      },
      {
        kind: 'tianyan.status.mark',
        statusId: 'tianyan.status.mark.earth',
        label: '土印',
      },
      {
        kind: 'tianyan.status.mark',
        statusId: 'tianyan.status.mark.metal',
        label: '金印',
      },
      {
        kind: 'tianyan.status.mark',
        statusId: 'tianyan.status.mark.water',
        label: '水印',
      },
    ],
    target: [],
  },
  jiujie: {
    self: [{ kind: 'jiujie.status.guardian', label: '天罡护体' }],
    target: [
      {
        kind: 'jiujie.status.electric',
        label: '自己留下的雷印',
        side: 'enemy',
        ownedBySelf: true,
      },
      {
        kind: 'jiujie.status.red',
        label: '自己留下的赤雷印',
        side: 'enemy',
        ownedBySelf: true,
      },
      {
        kind: 'jiujie.status.confuse',
        label: '乱神雷咒',
        side: 'enemy',
        ownedBySelf: false,
      },
      {
        kind: 'jiujie.status.suppress',
        label: '禁诀敕令',
        side: 'enemy',
        ownedBySelf: false,
      },
    ],
  },
};

export function autoStatusChoices(pathId: string): StatusChoices {
  const sectChoices = choices[pathId.split('.path.')[0]] ?? {
    self: [],
    target: [],
  };
  if (pathId === 'wanqiao.path.resonance')
    return {
      ...sectChoices,
      self: sectChoices.self.filter((choice) => choice.kind !== 'wanqiao.distill'),
      target: sectChoices.target.filter((choice) => choice.kind !== 'wanqiao.vulnerable'),
    };
  if (pathId === 'jiujie.path.law')
    return {
      ...sectChoices,
      target: sectChoices.target.filter(
        (choice) =>
          choice.kind !== 'jiujie.status.electric' &&
          choice.kind !== 'jiujie.status.red',
      ),
    };
  return sectChoices;
}
