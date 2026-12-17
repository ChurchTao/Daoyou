import { DAILY_TRADE_LIMIT } from '@daoyou/contracts/trades';
import {
  ATTRIBUTE_RESET_TALISMAN_NAME,
  ATTRIBUTE_RESET_TALISMAN_SCENARIO,
  AVATAR_TALISMAN_SCENARIO,
  CHEAT_HEAVEN_TALISMAN_SCENARIO,
  isAttributeResetTalismanScenario,
  isSectMeridianResetTalismanScenario,
  isSectTransferTalismanScenario,
  SECT_MERIDIAN_RESET_TALISMAN_NAME,
  SECT_MERIDIAN_RESET_TALISMAN_SCENARIO,
} from '@daoyou/game-content/consumables';
import { IDENTITY_RESHAPE_SCENARIO } from '@daoyou/game-content/identity-reshape';
import { QI_RESTORE_TALISMAN_SCENARIOS } from '@daoyou/game-content/qi/config';
import {
  AUCTION_PRIVATE_LISTING_TALISMAN_SCENARIO,
  FRIEND_MAIL_TALISMAN_SCENARIO,
  TRADE_RESET_TALISMAN_SCENARIO,
} from '@daoyou/game-content/social/config';
import type { Consumable } from '@daoyou/game-domain/character';
import {
  isTalismanConsumable,
  QUICK_TRAVEL_TALISMAN_SCENARIO,
} from '@daoyou/game-domain/consumables';
import { isQiRestoreTalismanScenario } from '@daoyou/game-rules/qi';

const TALISMAN_SCENARIO_LABELS: Record<string, string> = {
  [TRADE_RESET_TALISMAN_SCENARIO]: '恢复主动交易次数',
  [QUICK_TRAVEL_TALISMAN_SCENARIO]: '快速探秘或快速除魔',
  [AVATAR_TALISMAN_SCENARIO]: '绘制头像',
  [ATTRIBUTE_RESET_TALISMAN_SCENARIO]: '根基属性重洗',
  [CHEAT_HEAVEN_TALISMAN_SCENARIO]: '欺天符·无损转宗',
  [SECT_MERIDIAN_RESET_TALISMAN_SCENARIO]: '洗脉符·流派节点重置',
  fate_reshape: '命格重塑',
  [IDENTITY_RESHAPE_SCENARIO]: '改天换地·身份重塑',
  draw_gongfa: '旧版功法抽取（已停用）',
  draw_skill: '旧版神通抽取（已停用）',
  [FRIEND_MAIL_TALISMAN_SCENARIO]: '传音玉简·好友传音',
  [AUCTION_PRIVATE_LISTING_TALISMAN_SCENARIO]: '拍卖行·专属交易',
};

const TALISMAN_SCENARIO_HREFS: Record<string, string> = {
  [AVATAR_TALISMAN_SCENARIO]: '/game/portrait?from=bag',
  [CHEAT_HEAVEN_TALISMAN_SCENARIO]: '/game/sect/transfer',
  fate_reshape: '/game/fate-reshape',
  [IDENTITY_RESHAPE_SCENARIO]: '/game/identity-reshape',
};

const TALISMAN_SCENARIO_ACTION_LABELS: Record<string, string> = {
  [AVATAR_TALISMAN_SCENARIO]: '绘制头像',
  [TRADE_RESET_TALISMAN_SCENARIO]: '使用',
  [ATTRIBUTE_RESET_TALISMAN_SCENARIO]: '使用',
  [SECT_MERIDIAN_RESET_TALISMAN_SCENARIO]: '使用',
  [CHEAT_HEAVEN_TALISMAN_SCENARIO]: '前往欺天台转宗',
  fate_reshape: '前往重塑',
  [IDENTITY_RESHAPE_SCENARIO]: '前往改命',
};

const TALISMAN_USAGE_HINTS: Record<string, string> = {
  [QUICK_TRAVEL_TALISMAN_SCENARIO]: '【快速探秘或快速除魔每次消耗 1 张】',
  [TRADE_RESET_TALISMAN_SCENARIO]:
    '【主动交易次数用尽后，可在背包或发起交易时使用】',
  [ATTRIBUTE_RESET_TALISMAN_SCENARIO]: `【可在背包中直接使用，重置六维自由分配并返还属性点】`,
  [SECT_MERIDIAN_RESET_TALISMAN_SCENARIO]:
    '【战斗外使用，清空新版宗门两流派节点，保留共用深度】',
  [CHEAT_HEAVEN_TALISMAN_SCENARIO]:
    '【前往欺天台查看转宗后的变化，确认成功后才会消耗】',
  fate_reshape: '【前往命格重塑功能页启封，开启时立即扣除】',
  [IDENTITY_RESHAPE_SCENARIO]: '【前往身份重塑文戏启封，开启时立即扣除】',
  draw_gongfa: '【旧版抽取已停用，符箓暂存，后续玩法另行设计】',
  draw_skill: '【旧版抽取已停用，符箓暂存，后续玩法另行设计】',
  [FRIEND_MAIL_TALISMAN_SCENARIO]: '【好友赠物已停用】',
  [AUCTION_PRIVATE_LISTING_TALISMAN_SCENARIO]: '【专属寄售已停用】',
};

function getQiRestoreEffectText(scenario: string): string | null {
  if (!isQiRestoreTalismanScenario(scenario)) return null;

  const amount = QI_RESTORE_TALISMAN_SCENARIOS[scenario].amount;
  return amount === 'fill_to_max'
    ? '将天地灵气补至基础上限'
    : `恢复 ${amount} 点天地灵气`;
}

export function isQiRestoreTalisman(consumable: Consumable): boolean {
  return (
    isTalismanConsumable(consumable) &&
    isQiRestoreTalismanScenario(consumable.spec.scenario)
  );
}

export function isAttributeResetTalisman(consumable: Consumable): boolean {
  return (
    isTalismanConsumable(consumable) &&
    isAttributeResetTalismanScenario(consumable.spec.scenario)
  );
}

export function isSectTransferTalisman(consumable: Consumable): boolean {
  return (
    isTalismanConsumable(consumable) &&
    isSectTransferTalismanScenario(consumable.spec.scenario)
  );
}

export function isSectMeridianResetTalisman(consumable: Consumable): boolean {
  return (
    isTalismanConsumable(consumable) &&
    isSectMeridianResetTalismanScenario(consumable.spec.scenario)
  );
}

export function getTalismanScenarioLabel(scenario: string): string {
  if (isQiRestoreTalismanScenario(scenario)) {
    return QI_RESTORE_TALISMAN_SCENARIOS[scenario].label;
  }

  return TALISMAN_SCENARIO_LABELS[scenario] ?? '专属玩法符箓';
}

export function getTalismanActionHref(
  consumable: Consumable,
): string | undefined {
  if (!isTalismanConsumable(consumable)) return undefined;
  return TALISMAN_SCENARIO_HREFS[consumable.spec.scenario];
}

export function getTalismanActionLabel(consumable: Consumable): string | null {
  if (!isTalismanConsumable(consumable)) return null;
  return TALISMAN_SCENARIO_ACTION_LABELS[consumable.spec.scenario] ?? null;
}

export function getTalismanUsageHint(consumable: Consumable): string {
  if (!isTalismanConsumable(consumable)) {
    return '';
  }

  const restoreText = getQiRestoreEffectText(consumable.spec.scenario);
  if (isAttributeResetTalismanScenario(consumable.spec.scenario)) {
    return TALISMAN_USAGE_HINTS[ATTRIBUTE_RESET_TALISMAN_SCENARIO];
  }
  if (restoreText) {
    return `【可在背包中直接使用，${restoreText}】`;
  }

  return (
    TALISMAN_USAGE_HINTS[consumable.spec.scenario] ??
    '【需在对应玩法入口校验并锁定，终局结算后扣除】'
  );
}

export interface TalismanDetailRow {
  label?: string;
  value: string;
}

/** 具体效果与用途分离，详情预览和使用确认共享同一份结构化内容。 */
export function talismanDetailRows(
  consumable: Consumable,
): TalismanDetailRow[] {
  if (!isTalismanConsumable(consumable)) return [];
  const scenario = consumable.spec.scenario;
  if (scenario === TRADE_RESET_TALISMAN_SCENARIO) {
    return [
      {
        label: '效果',
        value: `消耗 1 张，恢复今日主动交易次数至 ${DAILY_TRADE_LIMIT} 次`,
      },
      { label: '使用', value: '次数用尽后可再次使用，每日不限张数' },
      { label: '计次', value: '仅自己发起且成交时扣次，北京时间零点刷新' },
    ];
  }
  if (scenario === QUICK_TRAVEL_TALISMAN_SCENARIO) {
    return [
      { label: '消耗', value: '每次消耗 1 张随身流光符' },
      { label: '使用方式', value: '仅在快速玩法中自动扣除，不能在背包中直接使用' },
    ];
  }
  if (scenario === AVATAR_TALISMAN_SCENARIO) {
    return [
      { value: '生成的头像永久收入账号收藏' },
      { label: '消耗', value: '头像可预览时消耗 1 枚，绘制失败自动归还' },
    ];
  }
  if (['draw_gongfa', 'draw_skill'].includes(scenario)) {
    return [
      {
        value: '旧版抽取已停用，符箓暂存；暂不转换、不补偿，后续玩法另行设计。',
      },
    ];
  }
  const restoreText = getQiRestoreEffectText(scenario);
  let rows: TalismanDetailRow[];
  if (isAttributeResetTalismanScenario(scenario)) {
    rows = [
      { label: '用途', value: '重置六维自由分配，返还已投入的可分配属性点' },
      {
        label: '使用方式',
        value: '可在背包中直接使用，也可在根基属性页确认启封',
      },
      {
        value:
          consumable.spec.notes ??
          `${ATTRIBUTE_RESET_TALISMAN_NAME}启封后，六维回到当前境界自然成长值。`,
      },
    ];
  } else if (isSectMeridianResetTalismanScenario(scenario)) {
    rows = [
      { label: '用途', value: '清空新版宗门两流派各一套节点方案' },
      { label: '保留', value: '共用经脉深度、心法等级、当前流派、道印与装备' },
      {
        label: '使用方式',
        value: '可在背包中直接使用；没有已选节点时不会消耗',
      },
      {
        value:
          consumable.spec.notes ??
          `${SECT_MERIDIAN_RESET_TALISMAN_NAME}启封后，可按已解锁的共用深度重新参悟；平时也可免费逐层调整节点。`,
      },
    ];
  } else {
    rows = [
      ...(restoreText ? [{ label: '用途', value: restoreText }] : []),
      {
        label: '使用方式',
        value: restoreText ? '可在背包中直接使用' : '需在对应玩法入口使用',
      },
      ...(consumable.spec.notes ? [{ value: consumable.spec.notes }] : []),
    ];
  }
  return rows.filter((row) => Boolean(row.value));
}

export function buildTalismanDetailText(consumable: Consumable): string {
  if (!isTalismanConsumable(consumable)) return consumable.description ?? '';
  const scenario = consumable.spec.scenario;
  const retired = ['draw_gongfa', 'draw_skill'].includes(scenario);
  const genericScenario =
    !retired &&
    scenario !== TRADE_RESET_TALISMAN_SCENARIO &&
    !isAttributeResetTalismanScenario(scenario) &&
    !isSectMeridianResetTalismanScenario(scenario) &&
    !getQiRestoreEffectText(scenario);
  return [
    ...(genericScenario
      ? [`适用玩法：${getTalismanScenarioLabel(scenario)}`]
      : []),
    ...talismanDetailRows(consumable).map((row) =>
      row.label ? `${row.label}：${row.value}` : row.value,
    ),
    ...(!retired && consumable.description ? [consumable.description] : []),
  ].join('\n');
}

export function buildTalismanUseConfirmText(consumable: Consumable): string {
  return buildTalismanDetailText(consumable);
}
