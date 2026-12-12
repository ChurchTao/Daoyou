import { WANQIAO_STATUS_ID as WANQIAO } from '../sects/wanqiao.js';
import { JIUJIE_STATUS_ID as JIUJIE } from '../sects/jiujie.js';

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
  guanghan: {
    self: [
      { kind: 'guanghan.status.phase', statusId: 'guanghan.status.new', label: '新月' },
      { kind: 'guanghan.status.phase', statusId: 'guanghan.status.waxing', label: '上弦月' },
      { kind: 'guanghan.status.phase', statusId: 'guanghan.status.full', label: '满月' },
      { kind: 'guanghan.status.phase', statusId: 'guanghan.status.waning', label: '下弦月' },
      { kind: 'guanghan.status.step', label: '新月步' },
      { kind: 'guanghan.status.wine', label: '桂花醉' },
      { kind: 'guanghan.status.next', label: '敛月清辉' },
    ],
    target: [
      { kind: 'guanghan.status.mark', label: '自己的月刃标记', side: 'enemy', ownedBySelf: true },
      { kind: 'guanghan.status.ice', label: '冰冻（月凝、冰封）', side: 'enemy', ownedBySelf: false },
    ],
  },
  daleiyin: {
    self: [
      { kind: 'daleiyin.status.guard', label: '如来印' },
      { kind: 'daleiyin.status.speed', label: '驭风' },
      { kind: 'daleiyin.status.relight', label: '借命' },
      { kind: 'daleiyin.status.ward', label: '顿心护念' },
    ],
    target: [
      { kind: 'daleiyin.status.guard', label: '如来印', side: 'ally', ownedBySelf: false },
      { kind: 'daleiyin.status.speed', label: '驭风', side: 'ally', ownedBySelf: false },
      { kind: 'daleiyin.status.relight', label: '借命', side: 'ally', ownedBySelf: false },
      { kind: 'daleiyin.status.bell', label: '春雷余响', side: 'enemy', ownedBySelf: false },
    ],
  },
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
      { kind: WANQIAO.Harmony, statusId: WANQIAO.Harmony, label: '共潮生' },
      { kind: WANQIAO.Gathered, statusId: WANQIAO.Gathered, label: '聚声' },
      { kind: WANQIAO.FlowSelf, statusId: WANQIAO.FlowSelf, label: '飞流吟 · 自身' },
      { kind: WANQIAO.WindSelf, statusId: WANQIAO.WindSelf, label: '朔风斩 · 自身' },
    ],
    target: [
      { kind: WANQIAO.FlowAlly, statusId: WANQIAO.FlowAlly, label: '自己施加的飞流吟', side: 'ally', ownedBySelf: true },
      { kind: WANQIAO.WindAlly, statusId: WANQIAO.WindAlly, label: '自己施加的朔风斩', side: 'ally', ownedBySelf: true },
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
    self: [
      { kind: 'youdu.insight', label: '洞幽法眼' },
      { kind: 'youdu.stealth', label: '幽影遁' },
      { kind: 'youdu.emptiness', label: '皆空' },
      { kind: 'youdu.sacrifice_lock', label: '舍命·死亡禁锢' },
    ],
    target: [
      { kind: 'youdu.poison', label: '魂毒', side: 'enemy', ownedBySelf: false },
      { kind: 'youdu.poison', label: '自己施加的魂毒', side: 'enemy', ownedBySelf: true },
      { kind: 'youdu.siphon', label: '摄魂', side: 'enemy', ownedBySelf: false },
      { kind: 'youdu.soul_seal', label: '死亡禁锢', side: 'enemy', ownedBySelf: false },
      { kind: 'youdu.insight', label: '洞幽法眼', side: 'ally', ownedBySelf: false },
      { kind: 'youdu.stealth', label: '幽影遁', side: 'ally', ownedBySelf: false },
      { kind: 'youdu.soul_chase', label: '魂契共鸣', side: 'ally', ownedBySelf: false },
      { kind: 'youdu.sacrifice', label: '舍命渡魂', side: 'ally', ownedBySelf: false },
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
    self: [
      { kind: JIUJIE.Lightning, label: '引雷入体' },
      { kind: JIUJIE.Clarity, label: '澄心' },
    ],
    target: [
      { kind: JIUJIE.TribulationMark, label: '劫痕', side: 'enemy', ownedBySelf: false },
      { kind: JIUJIE.SeveredMeridians, label: '断脉', side: 'enemy', ownedBySelf: false },
    ],
  },
};

export function autoStatusChoices(pathId: string): StatusChoices {
  return choices[pathId.split('.path.')[0]] ?? {
    self: [],
    target: [],
  };
}
