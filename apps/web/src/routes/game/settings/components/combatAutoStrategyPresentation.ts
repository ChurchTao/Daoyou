import { autoStatusChoices } from '@daoyou/game-content/combat/auto-status-options';
import type {
  AutoComparison,
  AutoStrategy,
  AutoStrategyBook,
  AutoStrategySlotIndex,
} from '@daoyou/game-domain/combat/auto';
import { autoComparison } from '@daoyou/game-rules/combat/auto';

export type Rule = AutoStrategy['rules'][number];
export type Condition = Rule['conditions'][number];
export type StatusCondition = Extract<
  Condition,
  { type: 'selfStatus' | 'targetStatus' | 'allyStatus' }
>;
export type StrategyView = {
  pathId: string;
  pathName: string;
  defaultStrategy: AutoStrategy;
  customStrategy: AutoStrategy | null;
  slots: AutoStrategyBook['slots'];
  activeSlot: AutoStrategySlotIndex | null;
  availableSkills: { id: string; name: string; selfTarget: boolean }[];
  availableResources: { id: string; name: string }[];
  skillNames: Record<string, string>;
};

export const conditionChoices: { value: Condition['type']; label: string }[] = [
  { value: 'selfHpBelow', label: '自身气血' },
  { value: 'allyHpBelow', label: '任一己方气血' },
  { value: 'targetHpBelow', label: '出招目标气血' },
  { value: 'enemyHpBelow', label: '敌方气血' },
  { value: 'allyDowned', label: '有队友倒地' },
  { value: 'enemyCountAtLeast', label: '存活敌人' },
  { value: 'selfResourceAtLeast', label: '自身资源' },
  { value: 'selfStatus', label: '自身状态' },
  { value: 'targetStatus', label: '出招目标状态' },
  { value: 'allyStatus', label: '己方状态' },
  { value: 'ownPetPresent', label: '自己的灵兽在场' },
  { value: 'ownPetHp', label: '自己的灵兽气血' },
  { value: 'ownPetMp', label: '自己的灵兽法力' },
  { value: 'roundNumber', label: '当前回合' },
];
export const comparisonChoices: { value: AutoComparison; label: string }[] = [
  { value: 'lt', label: '低于' },
  { value: 'lte', label: '至多' },
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '至少' },
  { value: 'eq', label: '等于' },
];
export const fallbackChoices: {
  value: NonNullable<AutoStrategy['fallback']>;
  label: string;
}[] = [
  { value: 'utility', label: '临场应变' },
  { value: 'attack', label: '普通攻击' },
  { value: 'defend', label: '防御' },
];
const comparisonLabel = (condition: Condition) =>
  comparisonChoices.find(
    (choice) => choice.value === autoComparison(condition),
  )!.label;
export const targetChoices: { value: Rule['target']; label: string }[] = [
  { value: 'best', label: '收益最高' },
  { value: 'lowestHpEnemy', label: '最低血敌人' },
  { value: 'lowestHpAlly', label: '最低血己方' },
];
export const targetScopeChoices: {
  value: NonNullable<Rule['targetScope']>;
  label: string;
}[] = [
  { value: 'any', label: '不限制' },
  { value: 'self', label: '自身' },
  { value: 'allyPet', label: '己方灵兽' },
  { value: 'ownPet', label: '自己的灵兽' },
  { value: 'teammatePlayer', label: '其他队友人物' },
];
export function newCondition(
  type: Condition['type'],
  resourceId = '',
  statuses: ReturnType<typeof autoStatusChoices> = { self: [], target: [] },
): Condition {
  if (type === 'allyDowned') return { type };
  if (type === 'ownPetPresent') return { type, present: false };
  if (type === 'roundNumber') return { type, round: 1 };
  if (type === 'enemyCountAtLeast') return { type, count: 2 };
  if (type === 'selfResourceAtLeast') return { type, resourceId, amount: 1 };
  if (type === 'selfStatus') {
    const first = statuses.self[0];
    return {
      type,
      kind: first?.kind ?? '',
      statusId: first?.statusId,
      present: false,
    };
  }
  if (type === 'targetStatus' || type === 'allyStatus') {
    const first =
      type === 'allyStatus'
        ? statuses.target.find((choice) => choice.side === 'ally')
        : statuses.target[0];
    return {
      type,
      kind: first?.kind ?? '',
      statusId: first?.statusId,
      ownedBySelf: first?.ownedBySelf ?? false,
      present: false,
    };
  }
  return { type, percent: 50 };
}

export const statusKey = (kind: string, statusId?: string) =>
  `${kind}|${statusId ?? ''}`;

export function skillName(view: StrategyView, id: string) {
  return (
    view.availableSkills.find((skill) => skill.id === id)?.name ??
    view.skillNames[id] ??
    '未知招式'
  );
}

export function actionName(view: StrategyView, action: Rule['action']) {
  if (action.type === 'attack') return '普通攻击';
  if (action.type === 'defend') return '防御';
  if (action.type === 'summonNext') return '召唤下一只灵兽';
  return skillName(view, action.skillId);
}

function statusThresholdName(condition: StatusCondition) {
  if (!condition.present) return '';
  return [
    condition.iceAmount
      ? `冰量${comparisonChoices.find((choice) => choice.value === condition.iceAmount?.comparison)?.label} ${condition.iceAmount.amount}`
      : '',
    condition.stacks
      ? `层数${comparisonChoices.find((choice) => choice.value === condition.stacks?.comparison)?.label} ${condition.stacks.amount}`
      : '',
    condition.remainingRounds
      ? `剩余${comparisonChoices.find((choice) => choice.value === condition.remainingRounds?.comparison)?.label} ${condition.remainingRounds.amount} 回合`
      : '',
  ]
    .filter(Boolean)
    .map((part) => ` · ${part}`)
    .join('');
}

export function withStatusPresence(
  condition: StatusCondition,
  present: boolean,
): StatusCondition {
  return {
    ...condition,
    present,
    iceAmount: present ? condition.iceAmount : undefined,
    stacks: present ? condition.stacks : undefined,
    remainingRounds: present ? condition.remainingRounds : undefined,
  };
}

export function conditionName(view: StrategyView, condition: Condition) {
  switch (condition.type) {
    case 'selfHpBelow':
      return `自身气血${comparisonLabel(condition)} ${condition.percent}%`;
    case 'allyHpBelow':
      return condition.recoverySkillId
        ? `可用「${skillName(view, condition.recoverySkillId)}」治疗的队友气血${comparisonLabel(condition)} ${condition.percent}%`
        : `任一己方气血${comparisonLabel(condition)} ${condition.percent}%`;
    case 'targetHpBelow':
      return `目标气血${comparisonLabel(condition)} ${condition.percent}%`;
    case 'enemyHpBelow':
      return `敌方气血${comparisonLabel(condition)} ${condition.percent}%`;
    case 'allyDowned':
      return '有队友倒地';
    case 'ownPetPresent':
      return `自己的灵兽${condition.present ? '在场' : '未在场'}`;
    case 'ownPetHp':
      return `自己的灵兽气血${comparisonLabel(condition)} ${condition.percent}%`;
    case 'ownPetMp':
      return `自己的灵兽法力${comparisonLabel(condition)} ${condition.percent}%`;
    case 'roundNumber':
      return `当前回合${comparisonLabel(condition)} ${condition.round}`;
    case 'enemyCountAtLeast':
      return `存活敌人${comparisonLabel(condition)} ${condition.count} 名`;
    case 'selfResourceAtLeast':
      return `${view.availableResources.find((item) => item.id === condition.resourceId)?.name ?? '战斗资源'}${comparisonLabel(condition)} ${condition.amount}`;
    case 'selfStatus': {
      const choice = autoStatusChoices(view.pathId).self.find(
        (item) =>
          item.kind === condition.kind && item.statusId === condition.statusId,
      );
      return `自身${condition.present ? '有' : '无'}${choice?.label ?? '指定状态'}${statusThresholdName(condition)}`;
    }
    case 'targetStatus': {
      const choice = autoStatusChoices(view.pathId).target.find(
        (item) =>
          item.kind === condition.kind &&
          item.statusId === condition.statusId &&
          item.ownedBySelf === condition.ownedBySelf,
      );
      return `目标${condition.present ? '有' : '无'}${choice?.label ?? '指定状态'}${statusThresholdName(condition)}`;
    }
    case 'allyStatus': {
      const choice = autoStatusChoices(view.pathId).target.find(
        (item) =>
          item.side === 'ally' &&
          item.kind === condition.kind &&
          item.statusId === condition.statusId &&
          item.ownedBySelf === condition.ownedBySelf,
      );
      return `己方${condition.present ? '已有' : '无人持有'}${choice?.label ?? '指定状态'}${statusThresholdName(condition)}`;
    }
  }
}
