export const QUICK_TRAVEL_TALISMAN_SCENARIO = 'quick_travel';

export const TALISMAN_SCENARIO_OPTIONS = [
  {
    value: 'attribute_reset',
    label: '归元洗髓·属性重置',
  },
  {
    value: 'sect_transfer',
    label: '欺天符·无损转宗',
  },
  {
    value: 'sect_meridian_reset',
    label: '洗脉符·流派节点重置',
  },
  {
    value: 'trade_reset',
    label: '通商符·恢复主动交易次数',
  },
  {
    value: 'fate_reshape',
    label: '天机逆命·命格重塑',
  },
  {
    value: 'identity_reshape',
    label: '改天换地·身份重塑',
  },
  {
    value: 'qi_restore_small',
    label: '小聚灵符·恢复灵气',
  },
  {
    value: 'qi_restore_medium',
    label: '中聚灵符·恢复灵气',
  },
  {
    value: 'qi_restore_large',
    label: '大聚灵符·恢复灵气',
  },
  {
    value: 'qi_restore_fill_to_max',
    label: '天地引气符·补满灵气',
  },
  {
    value: 'cultivator_avatar',
    label: '写影符·绘制头像',
  },
  {
    value: QUICK_TRAVEL_TALISMAN_SCENARIO,
    label: '流光符·快速探秘或快速除魔',
  },
] as const;

export type TalismanScenario =
  (typeof TALISMAN_SCENARIO_OPTIONS)[number]['value'];

export function isTalismanScenario(value: string): value is TalismanScenario {
  return TALISMAN_SCENARIO_OPTIONS.some((option) => option.value === value);
}
