import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { InputField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { autoStatusChoices } from '@daoyou/game-content/combat/auto-status-options';
import type { AutoComparison } from '@daoyou/game-domain/combat/auto';
import { autoComparison } from '@daoyou/game-rules/combat/auto';
import {
  comparisonChoices,
  conditionChoices,
  newCondition,
  skillName,
  statusKey,
  targetChoices,
  targetScopeChoices,
  withStatusPresence,
  type Condition,
  type Rule,
  type StatusCondition,
  type StrategyView,
} from './combatAutoStrategyPresentation';

type StatusChoices = ReturnType<typeof autoStatusChoices>;

function ComparisonField({
  value,
  onChange,
}: {
  value: AutoComparison;
  onChange: (value: AutoComparison) => void;
}) {
  return (
    <SelectField
      label="比较关系"
      value={value}
      onValueChange={(next) => onChange(next as AutoComparison)}
    >
      {comparisonChoices.map((choice) => (
        <SelectOption key={choice.value} value={choice.value}>
          {choice.label}
        </SelectOption>
      ))}
    </SelectField>
  );
}

function StatusThresholdFields({
  condition,
  onChange,
}: {
  condition: StatusCondition;
  onChange: (condition: StatusCondition) => void;
}) {
  if (!condition.present) return null;
  return (
    <div className="col-span-2 space-y-2">
      {(['stacks', 'remainingRounds', 'iceAmount'] as const).map((key) => {
        if (key === 'iceAmount' && condition.kind !== 'guanghan.status.ice') return null;
        const threshold = condition[key];
        const label = key === 'stacks' ? '层数' : key === 'iceAmount' ? '冰量' : '剩余回合';
        return (
          <div key={key} className="border-ink/10 border-t">
            <label className="text-ink-secondary flex min-h-10 w-fit items-center gap-2 text-sm">
              <Checkbox
                checked={Boolean(threshold)}
                onCheckedChange={(checked) =>
                  onChange({
                    ...condition,
                    [key]: checked
                      ? {
                          comparison: key === 'stacks' ? 'gte' : 'lte',
                          amount: 1,
                        }
                      : undefined,
                  })
                }
              />
              限定{label}
            </label>
            {threshold && (
              <div className="grid grid-cols-2 items-end gap-2.5">
                <ComparisonField
                  value={threshold.comparison}
                  onChange={(comparison) =>
                    onChange({
                      ...condition,
                      [key]: { ...threshold, comparison },
                    })
                  }
                />
                <InputField
                  label={label}
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={threshold.amount}
                  onValueChange={(nextValue) =>
                    onChange({
                      ...condition,
                      [key]: { ...threshold, amount: Number(nextValue) },
                    })
                  }
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function conditionHint(view: StrategyView, condition: Condition) {
  switch (condition.type) {
    case 'ownPetHp':
    case 'ownPetMp':
      return '仅判断当前在场且存活的自己的灵兽。';
    case 'allyHpBelow':
      return condition.recoverySkillId
        ? `须能用「${skillName(view, condition.recoverySkillId)}」治疗其他非灵兽队友。`
        : '己方含自身与灵兽；如需限定本次出招对象，选择「出招目标气血」。';
    case 'enemyHpBelow':
      return '任一存活敌人符合即可；如需限定本次出招对象，选择「出招目标气血」。';
    default:
      return null;
  }
}

function ConditionFields({
  condition,
  view,
  statuses,
  allyStatuses,
  onChange,
}: {
  condition: Condition;
  view: StrategyView;
  statuses: StatusChoices;
  allyStatuses: StatusChoices['target'];
  onChange: (condition: Condition) => void;
}) {
  if (condition.type === 'allyDowned') return null;
  if (condition.type === 'ownPetPresent') {
    return (
      <SelectField
        containerClassName="col-span-2"
        label="是否在场"
        value={condition.present ? 'present' : 'absent'}
        onValueChange={(next) =>
          onChange({ ...condition, present: next === 'present' })
        }
      >
        <SelectOption value="present">在场</SelectOption>
        <SelectOption value="absent">未在场</SelectOption>
      </SelectField>
    );
  }

  if (
    condition.type === 'selfStatus' ||
    condition.type === 'targetStatus' ||
    condition.type === 'allyStatus'
  ) {
    const choices =
      condition.type === 'selfStatus'
        ? statuses.self
        : condition.type === 'allyStatus'
          ? allyStatuses
          : statuses.target;
    return (
      <>
        <SelectField
          label="状态"
          value={statusKey(condition.kind, condition.statusId)}
          onValueChange={(next) => {
            const choice = choices.find(
              (item) => statusKey(item.kind, item.statusId) === next,
            );
            if (choice) {
              const nextCondition = {
                ...condition,
                iceAmount: undefined,
                kind: choice.kind,
                statusId: choice.statusId,
              };
              onChange(
                nextCondition.type !== 'selfStatus' &&
                  'ownedBySelf' in choice &&
                  typeof choice.ownedBySelf === 'boolean'
                  ? { ...nextCondition, ownedBySelf: choice.ownedBySelf }
                  : nextCondition,
              );
            }
          }}
        >
          {choices.map((choice) => {
            const key = statusKey(choice.kind, choice.statusId);
            return (
              <SelectOption key={key} value={key}>
                {'side' in choice
                  ? choice.side === 'ally'
                    ? '己方 · '
                    : '敌方 · '
                  : ''}
                {choice.label}
              </SelectOption>
            );
          })}
        </SelectField>
        <SelectField
          label="状态关系"
          value={condition.present ? 'has' : 'lacks'}
          onValueChange={(next) =>
            onChange(withStatusPresence(condition, next === 'has'))
          }
        >
          <SelectOption value="has">已有</SelectOption>
          <SelectOption value="lacks">没有</SelectOption>
        </SelectField>
        <StatusThresholdFields condition={condition} onChange={onChange} />
      </>
    );
  }

  const number =
    'percent' in condition
      ? {
          label: condition.type === 'ownPetMp' ? '法力（%）' : '气血（%）',
          value: condition.percent,
          min: condition.type === 'ownPetMp' ? 0 : 1,
          max: 100,
          change: (percent: number) => onChange({ ...condition, percent }),
        }
      : 'count' in condition
        ? {
            label: '敌人数量',
            value: condition.count,
            min: 1,
            max: 6,
            change: (count: number) => onChange({ ...condition, count }),
          }
        : 'round' in condition
          ? {
              label: '回合数',
              value: condition.round,
              min: 1,
              max: 10000,
              change: (round: number) => onChange({ ...condition, round }),
            }
          : {
              label: '资源数量',
              value: condition.amount,
              min: 0,
              max: undefined,
              change: (amount: number) => onChange({ ...condition, amount }),
            };
  return (
    <>
      {condition.type === 'selfResourceAtLeast' && (
        <SelectField
          containerClassName="col-span-2"
          label="战斗资源"
          value={condition.resourceId}
          onValueChange={(resourceId) => onChange({ ...condition, resourceId })}
        >
          {view.availableResources.map((resource) => (
            <SelectOption key={resource.id} value={resource.id}>
              {resource.name}
            </SelectOption>
          ))}
        </SelectField>
      )}
      <ComparisonField
        value={autoComparison(condition)}
        onChange={(comparison) => onChange({ ...condition, comparison })}
      />
      <InputField
        label={number.label}
        type="number"
        min={number.min}
        max={number.max}
        step={1}
        value={number.value}
        onValueChange={(next) => number.change(Number(next))}
      />
    </>
  );
}

export function CombatAutoStrategyRuleEditor({
  id,
  index,
  rule,
  view,
  selfTarget,
  unavailable,
  busy,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  id: string;
  index: number;
  rule: Rule;
  view: StrategyView;
  selfTarget: boolean;
  unavailable: boolean;
  busy: boolean;
  last: boolean;
  onChange: (rule: Rule) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const statusChoices = autoStatusChoices(view.pathId);
  const hasTarget =
    !selfTarget &&
    (rule.action.type === 'skill' || rule.action.type === 'attack');
  const targetStatuses = !hasTarget
    ? []
    : rule.action.type === 'attack'
      ? statusChoices.target.filter((choice) => choice.side === 'enemy')
      : statusChoices.target;
  const allyStatuses = statusChoices.target.filter(
    (choice) => choice.side === 'ally',
  );
  const allowedConditions = conditionChoices.filter(
    (choice) =>
      (choice.value !== 'selfResourceAtLeast' ||
        view.availableResources.length > 0) &&
      (choice.value !== 'selfStatus' || statusChoices.self.length > 0) &&
      (choice.value !== 'targetStatus' || targetStatuses.length > 0) &&
      (choice.value !== 'allyStatus' || allyStatuses.length > 0) &&
      (choice.value !== 'targetHpBelow' || hasTarget),
  );

  const changeAction = (value: string) => {
    const action: Rule['action'] =
      value === 'attack' || value === 'defend' || value === 'summonNext'
        ? { type: value }
        : { type: 'skill', skillId: value };
    const nextSelfTarget =
      action.type === 'skill' &&
      Boolean(
        view.availableSkills.find((skill) => skill.id === value)?.selfTarget,
      );
    onChange({
      ...rule,
      action,
      conditions: rule.conditions
        .map((condition): Condition =>
          nextSelfTarget && condition.type === 'targetHpBelow'
            ? { ...condition, type: 'selfHpBelow' }
            : condition,
        )
        .filter((condition) => {
          if (condition.type === 'targetHpBelow')
            return action.type !== 'defend' && action.type !== 'summonNext';
          if (condition.type !== 'targetStatus') return true;
          return (
            !nextSelfTarget &&
            action.type !== 'defend' &&
            action.type !== 'summonNext' &&
            (action.type !== 'attack' ||
              statusChoices.target.some(
                (choice) =>
                  choice.kind === condition.kind &&
                  choice.statusId === condition.statusId &&
                  choice.side === 'enemy',
              ))
          );
        }),
      target:
        nextSelfTarget ||
        value === 'defend' ||
        value === 'summonNext' ||
        (value === 'attack' && rule.target === 'lowestHpAlly')
          ? 'best'
          : rule.target,
      targetScope:
        action.type === 'skill' && !nextSelfTarget
          ? rule.targetScope
          : undefined,
      onlyWhenMatched:
        action.type === 'skill' ? rule.onlyWhenMatched : undefined,
    });
  };

  return (
    <fieldset
      id={id}
      aria-label={`编辑第 ${index + 1} 条战术`}
      disabled={busy}
      className="bg-ink/[0.025] min-w-0 space-y-5 px-3 pt-4 pb-3 sm:px-4 [&_[role=combobox]]:w-full"
    >
      <section className="space-y-2.5" aria-labelledby={id + '-action'}>
        <h4 id={id + '-action'} className="font-semibold">
          行动与目标
        </h4>
        <div className="grid max-w-xl grid-cols-2 items-end gap-2.5 sm:grid-cols-3">
          <SelectField
            label="行动"
            containerClassName="col-span-2 sm:col-span-1"
            value={
              rule.action.type === 'skill'
                ? rule.action.skillId
                : rule.action.type
            }
            onValueChange={changeAction}
          >
            <SelectOption value="attack">普通攻击</SelectOption>
            <SelectOption value="defend">防御</SelectOption>
            <SelectOption value="summonNext">召唤下一只灵兽</SelectOption>
            {view.availableSkills.map((skill) => (
              <SelectOption key={skill.id} value={skill.id}>
                {skill.name}
              </SelectOption>
            ))}
            {rule.action.type === 'skill' && unavailable && (
              <SelectOption value={rule.action.skillId}>
                {skillName(view, rule.action.skillId)} · 未习得
              </SelectOption>
            )}
          </SelectField>
          {hasTarget && rule.action.type === 'skill' && (
            <SelectField
              label="目标范围"
              value={rule.targetScope ?? 'any'}
              onValueChange={(next) =>
                onChange({
                  ...rule,
                  targetScope: next as NonNullable<Rule['targetScope']>,
                })
              }
            >
              {targetScopeChoices.map((scope) => (
                <SelectOption key={scope.value} value={scope.value}>
                  {scope.label}
                </SelectOption>
              ))}
            </SelectField>
          )}
          {hasTarget && (
            <SelectField
              label="目标优先"
              value={rule.target}
              onValueChange={(next) =>
                onChange({ ...rule, target: next as Rule['target'] })
              }
            >
              {targetChoices
                .filter(
                  (target) =>
                    rule.action.type !== 'attack' ||
                    target.value !== 'lowestHpAlly',
                )
                .map((target) => (
                  <SelectOption key={target.value} value={target.value}>
                    {target.label}
                  </SelectOption>
                ))}
            </SelectField>
          )}
        </div>
        {rule.action.type === 'skill' && (
          <div className="space-y-1">
            <label className="flex min-h-9 w-fit items-center gap-2 text-sm">
              <Checkbox
                checked={Boolean(rule.onlyWhenMatched)}
                onCheckedChange={(checked) =>
                  onChange({ ...rule, onlyWhenMatched: checked })
                }
              />
              仅在规则命中时使用此招
            </label>
            {rule.onlyWhenMatched && (
              <p className="text-ink-secondary text-xs leading-5">
                此招可由其他命中的规则选出，临场应变时不会使用。
              </p>
            )}
          </div>
        )}
        {rule.action.type === 'summonNext' && (
          <p className="text-ink-secondary text-xs leading-5">
            灵兽缺位时，按出战顺序召唤尚未登场的一只。在场灵兽存活或等待复生时不换宠。没有可召唤的灵兽时尝试下一条。
          </p>
        )}
      </section>

      <section
        className="border-ink/15 space-y-3 border-t pt-3"
        aria-labelledby={id + '-conditions'}
      >
        <div className="flex max-w-xl flex-wrap items-center justify-between gap-x-2">
          <h4 id={id + '-conditions'} className="font-semibold">
            出招条件
          </h4>
          <Button
            className="pointer-coarse:min-h-11"
            disabled={busy || rule.conditions.length >= 3}
            onClick={() =>
              onChange({
                ...rule,
                conditions: [...rule.conditions, newCondition('selfHpBelow')],
              })
            }
          >
            添加条件
          </Button>
        </div>
        {rule.conditions.length === 0 ? (
          <p className="text-ink-secondary text-xs leading-5">
            随时尝试此行动。
          </p>
        ) : (
          <ol className="max-w-xl space-y-2.5">
            {rule.conditions.map((condition, at) => {
              const replace = (updated: Condition) =>
                onChange({
                  ...rule,
                  conditions: rule.conditions.map((item, position) =>
                    position === at ? updated : item,
                  ),
                });
              const hint = conditionHint(view, condition);
              return (
                <li
                  key={at}
                  className="border-ink/10 bg-bgpaper grid min-w-0 grid-cols-2 items-end gap-2.5 border px-2.5 py-2"
                >
                  <div className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5">
                    <SelectField
                      label={at === 0 ? '条件 1' : `且满足条件 ${at + 1}`}
                      value={condition.type}
                      onValueChange={(next) =>
                        replace(
                          newCondition(
                            next as Condition['type'],
                            view.availableResources[0]?.id,
                            {
                              ...statusChoices,
                              target:
                                next === 'allyStatus'
                                  ? allyStatuses
                                  : targetStatuses,
                            },
                          ),
                        )
                      }
                    >
                      {allowedConditions.map((choice) => (
                        <SelectOption key={choice.value} value={choice.value}>
                          {choice.value === 'allyHpBelow' &&
                          condition.type === 'allyHpBelow' &&
                          condition.recoverySkillId
                            ? '可治疗的队友气血'
                            : choice.label}
                        </SelectOption>
                      ))}
                    </SelectField>
                    <Button
                      variant="secondary"
                      className="min-h-9 pointer-coarse:min-h-11"
                      aria-label={`移除第 ${at + 1} 个条件`}
                      onClick={() =>
                        onChange({
                          ...rule,
                          conditions: rule.conditions.filter(
                            (_, position) => position !== at,
                          ),
                        })
                      }
                    >
                      移除
                    </Button>
                  </div>
                  <ConditionFields
                    condition={condition}
                    view={view}
                    statuses={{
                      self: statusChoices.self,
                      target: targetStatuses,
                    }}
                    allyStatuses={allyStatuses}
                    onChange={replace}
                  />
                  {hint && (
                    <p className="text-ink-secondary col-span-2 text-xs leading-5">
                      {hint}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <div className="border-ink/15 flex flex-wrap items-center justify-between gap-x-2 border-t pt-2">
        <div className="flex flex-wrap gap-x-1.5">
          <Button
            variant="secondary"
            className="pointer-coarse:min-h-11"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            前移
          </Button>
          <Button
            variant="secondary"
            className="pointer-coarse:min-h-11"
            disabled={last}
            onClick={() => onMove(1)}
          >
            后移
          </Button>
        </div>
        <Button
          variant="secondary"
          className="pointer-coarse:min-h-11"
          onClick={onRemove}
        >
          删除此招
        </Button>
      </div>
    </fieldset>
  );
}
