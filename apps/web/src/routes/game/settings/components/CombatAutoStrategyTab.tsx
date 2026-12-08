import { Button } from '@app/components/design-system/button';
import { Checkbox } from '@app/components/design-system/choices';
import { Input } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Tabs } from '@app/components/design-system/tabs';

import { apiFetch } from '@app/lib/api/fetch';
import { autoStatusChoices } from '@daoyou/game-content/combat/auto-status-options';
import {
  AUTO_STRATEGY_SLOT_LABELS,
  MAX_AUTO_STRATEGY_RULES,
  SaveAutoStrategySchema,
  type AutoComparison,
  type AutoStrategy,
  type AutoStrategyBook,
  type AutoStrategySlotIndex,
} from '@daoyou/game-domain/combat/auto';
import { autoComparison } from '@daoyou/game-rules/combat/auto';
import { useEffect, useState } from 'react';
import { SettingsMessage } from './SettingsFields';

type Rule = AutoStrategy['rules'][number];
type Condition = Rule['conditions'][number];
type StatusCondition = Extract<
  Condition,
  { type: 'selfStatus' | 'targetStatus' | 'allyStatus' }
>;
type View = {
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

function normalizeView(loaded: View): View {
  const slots = loaded.slots ?? [loaded.customStrategy, null, null];
  return {
    ...loaded,
    slots,
    activeSlot:
      loaded.activeSlot === undefined
        ? loaded.customStrategy
          ? 0
          : null
        : loaded.activeSlot,
  };
}

const conditionChoices: { value: Condition['type']; label: string }[] = [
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
const comparisonChoices: { value: AutoComparison; label: string }[] = [
  { value: 'lt', label: '低于' },
  { value: 'lte', label: '至多' },
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '至少' },
  { value: 'eq', label: '等于' },
];
const fallbackChoices: {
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
const targetChoices: { value: Rule['target']; label: string }[] = [
  { value: 'best', label: '收益最高' },
  { value: 'lowestHpEnemy', label: '最低血敌人' },
  { value: 'lowestHpAlly', label: '最低血己方' },
];
const targetScopeChoices: {
  value: NonNullable<Rule['targetScope']>;
  label: string;
}[] = [
  { value: 'any', label: '不限制' },
  { value: 'self', label: '自身' },
  { value: 'allyPet', label: '己方灵兽' },
  { value: 'ownPet', label: '自己的灵兽' },
  { value: 'teammatePlayer', label: '其他队友人物' },
];
const fieldClass =
  'border-ink/20 bg-paper text-ink focus:border-crimson min-h-10 min-w-0 border px-2 py-2 text-base outline-none';

function newCondition(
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

const statusKey = (kind: string, statusId?: string) =>
  `${kind}|${statusId ?? ''}`;

function skillName(view: View, id: string) {
  return (
    view.availableSkills.find((skill) => skill.id === id)?.name ??
    view.skillNames[id] ??
    '未知招式'
  );
}

function actionName(view: View, action: Rule['action']) {
  if (action.type === 'attack') return '普通攻击';
  if (action.type === 'defend') return '防御';
  if (action.type === 'summonNext') return '召唤下一只灵兽';
  return skillName(view, action.skillId);
}

function statusThresholdName(condition: StatusCondition) {
  if (!condition.present) return '';
  return [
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

function withStatusPresence(
  condition: StatusCondition,
  present: boolean,
): StatusCondition {
  return {
    ...condition,
    present,
    stacks: present ? condition.stacks : undefined,
    remainingRounds: present ? condition.remainingRounds : undefined,
  };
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
    <div className="basis-full space-y-2 pl-7">
      {(['stacks', 'remainingRounds'] as const).map((key) => {
        const threshold = condition[key];
        const label = key === 'stacks' ? '层数' : '剩余回合';
        return (
          <div key={key} className="flex flex-wrap items-center gap-2">
            <label className="text-ink-secondary flex min-w-24 items-center gap-2 text-sm">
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
              {label}
            </label>
            {threshold ? (
              <>
                <SelectField
                  aria-label={`${label}比较关系`}
                  className={fieldClass}
                  value={threshold.comparison}
                  onValueChange={(nextValue) =>
                    onChange({
                      ...condition,
                      [key]: {
                        ...threshold,
                        comparison: nextValue as AutoComparison,
                      },
                    })
                  }
                >
                  {comparisonChoices.map((choice) => (
                    <SelectOption key={choice.value} value={choice.value}>
                      {choice.label}
                    </SelectOption>
                  ))}
                </SelectField>
                <Input
                  aria-label={label}
                  className={`${fieldClass} w-20 text-center font-mono`}
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={threshold.amount}
                  onValueChange={(nextValue) =>
                    onChange({
                      ...condition,
                      [key]: {
                        ...threshold,
                        amount: Number(nextValue),
                      },
                    })
                  }
                />
                <span className="text-ink-secondary text-sm">
                  {key === 'stacks' ? '层' : '回合'}
                </span>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function conditionName(view: View, condition: Condition) {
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

async function request(
  method: 'GET' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<View> {
  const response = await apiFetch('/api/combat-v6/auto-strategy', {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  });
  const payload = (await response.json()) as {
    success?: boolean;
    error?: string;
    data?: View;
  };
  if (!response.ok || !payload.success || !payload.data)
    throw new Error(
      payload.error ??
        `暂时无法${method === 'GET' ? '读取' : '更新'}自动战术，请稍后重试。`,
    );
  return normalizeView(payload.data);
}

function openSlot(
  loaded: View,
  index: AutoStrategySlotIndex,
  from?: AutoStrategySlotIndex,
) {
  return structuredClone(
    loaded.slots[index] ??
      (from === undefined ? null : loaded.slots[from]) ??
      loaded.defaultStrategy,
  );
}

export function CombatAutoStrategyTab() {
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<AutoStrategy | null>(null);
  const [baseline, setBaseline] = useState<AutoStrategy | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AutoStrategySlotIndex>(0);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const changed =
    Boolean(draft && baseline) &&
    JSON.stringify(draft) !== JSON.stringify(baseline);

  useEffect(() => {
    let active = true;
    void request('GET')
      .then((loaded) => {
        if (!active) return;
        const savedIndex = loaded.slots.findIndex((slot) => slot);
        const selected = (loaded.activeSlot ??
          (savedIndex >= 0 ? savedIndex : 0)) as AutoStrategySlotIndex;
        const opened = openSlot(loaded, selected);
        setView(loaded);
        setSelectedSlot(selected);
        setDraft(opened);
        setBaseline(structuredClone(opened));
      })
      .catch((error: unknown) => {
        if (active)
          setMessage(error instanceof Error ? error.message : '读取失败');
      });
    return () => {
      active = false;
    };
  }, []);

  const replaceRule = (index: number, rule: Rule) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          rules: current.rules.map((item, at) => (at === index ? rule : item)),
        },
    );
  const moveRule = (index: number, direction: -1 | 1) => {
    if (!draft) return;
    const next = [...draft.rules];
    [next[index], next[index + direction]] = [
      next[index + direction],
      next[index],
    ];
    setDraft({ ...draft, rules: next });
    setEditingIndex(index + direction);
  };
  const selectSlot = (index: AutoStrategySlotIndex) => {
    if (!view || index === selectedSlot || busy) return;
    if (changed) {
      setMessage('先保存或撤销当前改动，再切换战术。');
      return;
    }
    const opened = openSlot(view, index, selectedSlot);
    setSelectedSlot(index);
    setDraft(opened);
    setBaseline(structuredClone(opened));
    setEditingIndex(null);
    setMessage(null);
  };
  const save = async () => {
    if (!view || !draft) return;
    if (draft.rules.length > MAX_AUTO_STRATEGY_RULES) {
      setMessage(`最多保留 ${MAX_AUTO_STRATEGY_RULES} 条战术，请删减后保存`);
      return;
    }
    const parsed = SaveAutoStrategySchema.safeParse(draft);
    if (!parsed.success) {
      setMessage('请检查战术条件中的数值和资源');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const next = await request('PUT', {
        pathId: view.pathId,
        slot: selectedSlot,
        strategy: parsed.data,
      });
      const saved = next.slots[selectedSlot] ?? parsed.data;
      setView(next);
      setDraft(structuredClone(saved));
      setBaseline(structuredClone(saved));
      setEditingIndex(null);
      setMessage(
        `${AUTO_STRATEGY_SLOT_LABELS[selectedSlot]}已保存，从下一场战斗生效。`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败');
    } finally {
      setBusy(false);
    }
  };
  const activate = async () => {
    if (!view) return;
    setBusy(true);
    setMessage(null);
    try {
      const next = await request('PUT', {
        pathId: view.pathId,
        slot: selectedSlot,
        activate: true,
      });
      setView(next);
      setMessage(
        `${AUTO_STRATEGY_SLOT_LABELS[selectedSlot]}将从下一场战斗生效。`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '切换失败');
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (!view) return;
    setBusy(true);
    setMessage(null);
    try {
      const next = await request('DELETE', { pathId: view.pathId });
      setView(next);
      setMessage('已改用流派战术，已保存的战术仍在。从下一场战斗生效。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '恢复失败');
    } finally {
      setBusy(false);
    }
  };
  const removeSlot = async () => {
    if (!view) return;
    if (changed) {
      setMessage('先保存或撤销当前改动，再删除这套战术。');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const next = await request('DELETE', {
        pathId: view.pathId,
        slot: selectedSlot,
      });
      const opened = structuredClone(next.defaultStrategy);
      setView(next);
      setDraft(opened);
      setBaseline(structuredClone(opened));
      setEditingIndex(null);
      setMessage(`已删除${AUTO_STRATEGY_SLOT_LABELS[selectedSlot]}。`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '删除失败');
    } finally {
      setBusy(false);
    }
  };

  if (!view || !draft)
    return <SettingsMessage>{message ?? '正在读取自动战术…'}</SettingsMessage>;

  const selectedSaved = view.slots[selectedSlot] !== null;
  const selectedActive = view.activeSlot === selectedSlot;
  const learned = new Set(view.availableSkills.map((skill) => skill.id));
  const selfSkills = new Set(
    view.availableSkills
      .filter((skill) => skill.selfTarget)
      .map((skill) => skill.id),
  );
  const selfTargeting = (action: Rule['action']) =>
    action.type === 'skill' && selfSkills.has(action.skillId);
  const statusChoices = autoStatusChoices(view.pathId);
  return (
    <Tabs.Root
      value={selectedSlot}
      onValueChange={selectSlot}
      className="text-ink space-y-4"
    >
      <div className="border-ink/15 flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div>
          <p className="text-ink-secondary text-xs tracking-[0.16em]">
            {view.pathName} · 自动战术
          </p>
          <p className="mt-1 text-sm leading-6">
            每回合从第一条开始判断，执行首条符合条件且可用的行动。本流派可存三套，保存只覆盖选中的一套。
          </p>
        </div>
        <span className="border-crimson/30 bg-crimson/6 text-crimson border px-2 py-1 text-xs">
          {view.activeSlot === null
            ? '流派战术'
            : `${AUTO_STRATEGY_SLOT_LABELS[view.activeSlot]}出战`}
        </span>
      </div>

      <Tabs.List className="grid grid-cols-3 gap-2" aria-label="已存战术">
        {AUTO_STRATEGY_SLOT_LABELS.map((label, index) => {
          const slot = index as AutoStrategySlotIndex;
          const selected = selectedSlot === slot;
          const filled = view.slots[slot] !== null;
          const active = view.activeSlot === slot;
          return (
            <Tabs.Tab
              key={label}
              value={slot}
              className={`min-h-10 border px-2 py-2 text-sm ${selected ? 'border-crimson bg-crimson/6 text-ink' : 'border-ink/20 text-ink-secondary hover:text-ink'}`}
            >
              {label}
              {active ? <span className="text-crimson"> 出战</span> : null}
              {filled ? null : <span> 空</span>}
            </Tabs.Tab>
          );
        })}
      </Tabs.List>

      <Tabs.Panel value={selectedSlot} className="space-y-4">
        <ol className="border-ink/15 border-b">
          {draft.rules.map((rule, index) => {
            const editing = editingIndex === index;
            const selfTarget = selfTargeting(rule.action);
            const targetStatusChoices =
              selfTarget ||
              rule.action.type === 'defend' ||
              rule.action.type === 'summonNext'
                ? []
                : rule.action.type === 'attack'
                  ? statusChoices.target.filter(
                      (choice) => choice.side === 'enemy',
                    )
                  : statusChoices.target;
            const allyStatusChoices = statusChoices.target.filter(
              (choice) => choice.side === 'ally',
            );
            const unavailable =
              rule.action.type === 'skill' && !learned.has(rule.action.skillId);
            return (
              <li
                key={index}
                className="border-ink/10 border-b last:border-b-0"
              >
                <button
                  type="button"
                  className={`hover:bg-ink/5 focus-visible:outline-crimson flex w-full items-start gap-3 px-2 py-3 text-left transition-colors focus-visible:outline-2 sm:px-3 ${editing ? 'bg-ink/5' : ''}`}
                  aria-expanded={editing}
                  onClick={() => setEditingIndex(editing ? null : index)}
                >
                  <span className="text-crimson min-w-7 pt-0.5 font-mono text-sm">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="text-ink-secondary block text-xs leading-5">
                      {rule.conditions.length
                        ? rule.conditions
                            .map((condition) => conditionName(view, condition))
                            .join(' · ')
                        : '随时出招'}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <strong className="font-semibold">
                        {actionName(view, rule.action)}
                      </strong>
                      {unavailable ? (
                        <span className="text-ink-secondary text-xs">
                          未习得
                        </span>
                      ) : null}
                      {rule.action.type === 'skill' ||
                      rule.action.type === 'attack' ? (
                        <span className="text-ink-secondary text-xs">
                          {selfTarget
                            ? '自身'
                            : (targetChoices.find(
                                (target) => target.value === rule.target,
                              )?.label ?? '收益最高')}
                          {!selfTarget &&
                          rule.targetScope &&
                          rule.targetScope !== 'any'
                            ? ` · ${targetScopeChoices.find((scope) => scope.value === rule.targetScope)?.label}`
                            : ''}
                        </span>
                      ) : null}
                      {rule.action.type === 'skill' && rule.onlyWhenMatched ? (
                        <span className="text-ink-secondary text-xs">
                          仅命中规则时使用
                        </span>
                      ) : null}
                    </span>
                  </span>
                  <span className="text-ink-secondary shrink-0 text-xs">
                    {editing ? '收起 ↑' : '调整 ↓'}
                  </span>
                </button>

                {editing ? (
                  <div className="border-crimson/35 bg-ink/[0.025] ml-2 space-y-4 border-l-2 px-3 py-3 sm:ml-3 sm:px-4">
                    <div>
                      <p className="text-ink-secondary mb-2 text-xs tracking-[0.12em]">
                        出招时机
                      </p>
                      <div className="space-y-2">
                        {rule.conditions.map((condition, at) => (
                          <div
                            key={at}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <span className="text-ink-secondary w-5 text-xs">
                              {at === 0 ? '若' : '且'}
                            </span>
                            <SelectField
                              aria-label={`第 ${index + 1} 条战术的第 ${at + 1} 个条件`}
                              className={`${fieldClass} max-w-48 flex-[1_0_9rem]`}
                              value={condition.type}
                              onValueChange={(nextValue) =>
                                replaceRule(index, {
                                  ...rule,
                                  conditions: rule.conditions.map((item, i) =>
                                    i === at
                                      ? newCondition(
                                          nextValue as Condition['type'],
                                          view.availableResources[0]?.id,
                                          {
                                            ...statusChoices,
                                            target:
                                              nextValue === 'allyStatus'
                                                ? allyStatusChoices
                                                : targetStatusChoices,
                                          },
                                        )
                                      : item,
                                  ),
                                })
                              }
                            >
                              {conditionChoices
                                .filter(
                                  (choice) =>
                                    (choice.value !== 'selfResourceAtLeast' ||
                                      view.availableResources.length > 0) &&
                                    (choice.value !== 'selfStatus' ||
                                      statusChoices.self.length > 0) &&
                                    (choice.value !== 'targetStatus' ||
                                      targetStatusChoices.length > 0) &&
                                    (choice.value !== 'allyStatus' ||
                                      allyStatusChoices.length > 0) &&
                                    (choice.value !== 'targetHpBelow' ||
                                      (!selfTarget &&
                                        rule.action.type !== 'defend' &&
                                        rule.action.type !== 'summonNext')),
                                )
                                .map((choice) => (
                                  <SelectOption
                                    key={choice.value}
                                    value={choice.value}
                                  >
                                    {choice.value === 'allyHpBelow' &&
                                    condition.type === 'allyHpBelow' &&
                                    condition.recoverySkillId
                                      ? '可治疗的队友气血'
                                      : choice.label}
                                  </SelectOption>
                                ))}
                            </SelectField>
                            {'percent' in condition ||
                            'count' in condition ||
                            'amount' in condition ||
                            'round' in condition ? (
                              <SelectField
                                aria-label="比较关系"
                                className={fieldClass}
                                value={autoComparison(condition)}
                                onValueChange={(nextValue) =>
                                  replaceRule(index, {
                                    ...rule,
                                    conditions: rule.conditions.map(
                                      (item, i) =>
                                        i === at
                                          ? {
                                              ...condition,
                                              comparison:
                                                nextValue as AutoComparison,
                                            }
                                          : item,
                                    ),
                                  })
                                }
                              >
                                {comparisonChoices.map((choice) => (
                                  <SelectOption
                                    key={choice.value}
                                    value={choice.value}
                                  >
                                    {choice.label}
                                  </SelectOption>
                                ))}
                              </SelectField>
                            ) : null}
                            {'percent' in condition ? (
                              <>
                                <Input
                                  aria-label={
                                    condition.type === 'ownPetMp'
                                      ? '灵兽法力百分比'
                                      : '气血百分比'
                                  }
                                  className={`${fieldClass} w-16 text-center font-mono`}
                                  type="number"
                                  min={condition.type === 'ownPetMp' ? 0 : 1}
                                  max={100}
                                  value={condition.percent}
                                  onValueChange={(nextValue) =>
                                    replaceRule(index, {
                                      ...rule,
                                      conditions: rule.conditions.map(
                                        (item, i) =>
                                          i === at
                                            ? {
                                                ...condition,
                                                percent: Number(nextValue),
                                              }
                                            : item,
                                      ),
                                    })
                                  }
                                />
                                <span className="text-ink-secondary text-sm">
                                  %
                                </span>
                              </>
                            ) : null}
                            {condition.type === 'ownPetPresent' ? (
                              <SelectField
                                aria-label="自己的灵兽是否在场"
                                className={fieldClass}
                                value={condition.present ? 'present' : 'absent'}
                                onValueChange={(nextValue) =>
                                  replaceRule(index, {
                                    ...rule,
                                    conditions: rule.conditions.map(
                                      (item, i) =>
                                        i === at
                                          ? {
                                              ...condition,
                                              present: nextValue === 'present',
                                            }
                                          : item,
                                    ),
                                  })
                                }
                              >
                                <SelectOption value="present">
                                  在场
                                </SelectOption>
                                <SelectOption value="absent">
                                  未在场
                                </SelectOption>
                              </SelectField>
                            ) : null}
                            {condition.type === 'roundNumber' ? (
                              <Input
                                aria-label="回合数"
                                className={`${fieldClass} w-20 text-center font-mono`}
                                type="number"
                                min={1}
                                max={10000}
                                step={1}
                                value={condition.round}
                                onValueChange={(nextValue) =>
                                  replaceRule(index, {
                                    ...rule,
                                    conditions: rule.conditions.map(
                                      (item, i) =>
                                        i === at
                                          ? {
                                              ...condition,
                                              round: Number(nextValue),
                                            }
                                          : item,
                                    ),
                                  })
                                }
                              />
                            ) : null}
                            {condition.type === 'ownPetHp' ||
                            condition.type === 'ownPetMp' ? (
                              <span className="text-ink-secondary text-xs">
                                仅判断当前在场且存活的自己的灵兽。
                              </span>
                            ) : null}
                            {condition.type === 'allyHpBelow' &&
                            condition.recoverySkillId ? (
                              <span className="text-ink-secondary text-xs">
                                须能用「
                                {skillName(view, condition.recoverySkillId)}
                                」治疗其他非灵兽队友。
                              </span>
                            ) : null}
                            {condition.type === 'allyHpBelow' &&
                            !condition.recoverySkillId ? (
                              <span className="text-ink-secondary text-xs">
                                己方含自身与灵兽；如需限定本次出招对象，选择“出招目标气血”。
                              </span>
                            ) : null}
                            {condition.type === 'enemyHpBelow' ? (
                              <span className="text-ink-secondary text-xs">
                                任一存活敌人符合即可；如需限定本次出招对象，选择“出招目标气血”。
                              </span>
                            ) : null}
                            {'count' in condition ? (
                              <>
                                <Input
                                  aria-label="敌人数量"
                                  className={`${fieldClass} w-16 text-center font-mono`}
                                  type="number"
                                  min={1}
                                  max={6}
                                  value={condition.count}
                                  onValueChange={(nextValue) =>
                                    replaceRule(index, {
                                      ...rule,
                                      conditions: rule.conditions.map(
                                        (item, i) =>
                                          i === at
                                            ? {
                                                ...condition,
                                                count: Number(nextValue),
                                              }
                                            : item,
                                      ),
                                    })
                                  }
                                />
                                <span className="text-ink-secondary text-sm">
                                  名
                                </span>
                              </>
                            ) : null}
                            {condition.type === 'selfResourceAtLeast' ? (
                              <>
                                <SelectField
                                  aria-label="战斗资源"
                                  className={fieldClass}
                                  value={condition.resourceId}
                                  onValueChange={(nextValue) =>
                                    replaceRule(index, {
                                      ...rule,
                                      conditions: rule.conditions.map(
                                        (item, i) =>
                                          i === at
                                            ? {
                                                ...condition,
                                                resourceId: nextValue,
                                              }
                                            : item,
                                      ),
                                    })
                                  }
                                >
                                  {view.availableResources.map((resource) => (
                                    <SelectOption
                                      key={resource.id}
                                      value={resource.id}
                                    >
                                      {resource.name}
                                    </SelectOption>
                                  ))}
                                </SelectField>
                                <Input
                                  aria-label="资源数量"
                                  className={`${fieldClass} w-20 text-center font-mono`}
                                  type="number"
                                  min={0}
                                  value={condition.amount}
                                  onValueChange={(nextValue) =>
                                    replaceRule(index, {
                                      ...rule,
                                      conditions: rule.conditions.map(
                                        (item, i) =>
                                          i === at
                                            ? {
                                                ...condition,
                                                amount: Number(nextValue),
                                              }
                                            : item,
                                      ),
                                    })
                                  }
                                />
                              </>
                            ) : null}
                            {condition.type === 'selfStatus' ? (
                              <>
                                <SelectField
                                  aria-label="自身状态"
                                  className={fieldClass}
                                  value={statusKey(
                                    condition.kind,
                                    condition.statusId,
                                  )}
                                  onValueChange={(nextValue) => {
                                    const choice = statusChoices.self.find(
                                      (item) =>
                                        statusKey(item.kind, item.statusId) ===
                                        nextValue,
                                    );
                                    if (choice)
                                      replaceRule(index, {
                                        ...rule,
                                        conditions: rule.conditions.map(
                                          (item, i) =>
                                            i === at
                                              ? {
                                                  ...condition,
                                                  kind: choice.kind,
                                                  statusId: choice.statusId,
                                                }
                                              : item,
                                        ),
                                      });
                                  }}
                                >
                                  {statusChoices.self.map((choice) => (
                                    <SelectOption
                                      key={statusKey(
                                        choice.kind,
                                        choice.statusId,
                                      )}
                                      value={statusKey(
                                        choice.kind,
                                        choice.statusId,
                                      )}
                                    >
                                      {choice.label}
                                    </SelectOption>
                                  ))}
                                </SelectField>
                                <SelectField
                                  aria-label="自身状态关系"
                                  className={fieldClass}
                                  value={condition.present ? 'has' : 'lacks'}
                                  onValueChange={(nextValue) =>
                                    replaceRule(index, {
                                      ...rule,
                                      conditions: rule.conditions.map(
                                        (item, i) =>
                                          i === at
                                            ? withStatusPresence(
                                                condition,
                                                nextValue === 'has',
                                              )
                                            : item,
                                      ),
                                    })
                                  }
                                >
                                  <SelectOption value="has">已有</SelectOption>
                                  <SelectOption value="lacks">
                                    没有
                                  </SelectOption>
                                </SelectField>
                              </>
                            ) : null}
                            {condition.type === 'targetStatus' ||
                            condition.type === 'allyStatus' ? (
                              <>
                                <SelectField
                                  aria-label={
                                    condition.type === 'allyStatus'
                                      ? '己方状态'
                                      : '目标状态'
                                  }
                                  className={fieldClass}
                                  value={statusKey(
                                    condition.kind,
                                    condition.statusId,
                                  )}
                                  onValueChange={(nextValue) => {
                                    const choices =
                                      condition.type === 'allyStatus'
                                        ? allyStatusChoices
                                        : targetStatusChoices;
                                    const choice = choices.find(
                                      (item) =>
                                        statusKey(item.kind, item.statusId) ===
                                        nextValue,
                                    );
                                    if (choice)
                                      replaceRule(index, {
                                        ...rule,
                                        conditions: rule.conditions.map(
                                          (item, i) =>
                                            i === at
                                              ? {
                                                  ...condition,
                                                  kind: choice.kind,
                                                  statusId: choice.statusId,
                                                  ownedBySelf:
                                                    choice.ownedBySelf,
                                                }
                                              : item,
                                        ),
                                      });
                                  }}
                                >
                                  {(condition.type === 'allyStatus'
                                    ? allyStatusChoices
                                    : targetStatusChoices
                                  ).map((choice) => (
                                    <SelectOption
                                      key={statusKey(
                                        choice.kind,
                                        choice.statusId,
                                      )}
                                      value={statusKey(
                                        choice.kind,
                                        choice.statusId,
                                      )}
                                    >
                                      {choice.side === 'ally' ? '己方' : '敌方'}{' '}
                                      · {choice.label}
                                    </SelectOption>
                                  ))}
                                </SelectField>
                                <SelectField
                                  aria-label={
                                    condition.type === 'allyStatus'
                                      ? '己方状态关系'
                                      : '目标状态关系'
                                  }
                                  className={fieldClass}
                                  value={condition.present ? 'has' : 'lacks'}
                                  onValueChange={(nextValue) =>
                                    replaceRule(index, {
                                      ...rule,
                                      conditions: rule.conditions.map(
                                        (item, i) =>
                                          i === at
                                            ? withStatusPresence(
                                                condition,
                                                nextValue === 'has',
                                              )
                                            : item,
                                      ),
                                    })
                                  }
                                >
                                  <SelectOption value="has">已有</SelectOption>
                                  <SelectOption value="lacks">
                                    没有
                                  </SelectOption>
                                </SelectField>
                              </>
                            ) : null}
                            {condition.type === 'selfStatus' ||
                            condition.type === 'targetStatus' ||
                            condition.type === 'allyStatus' ? (
                              <StatusThresholdFields
                                condition={condition}
                                onChange={(next) =>
                                  replaceRule(index, {
                                    ...rule,
                                    conditions: rule.conditions.map(
                                      (item, i) => (i === at ? next : item),
                                    ),
                                  })
                                }
                              />
                            ) : null}
                            <button
                              type="button"
                              className="text-ink-secondary hover:text-crimson px-1 text-sm"
                              aria-label={`移除第 ${at + 1} 个条件`}
                              onClick={() =>
                                replaceRule(index, {
                                  ...rule,
                                  conditions: rule.conditions.filter(
                                    (_, i) => i !== at,
                                  ),
                                })
                              }
                            >
                              移除
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="text-crimson hover:text-crimson/75 mt-2 text-sm disabled:opacity-40"
                        disabled={busy || rule.conditions.length >= 3}
                        onClick={() =>
                          replaceRule(index, {
                            ...rule,
                            conditions: [
                              ...rule.conditions,
                              newCondition('selfHpBelow'),
                            ],
                          })
                        }
                      >
                        ＋ {rule.conditions.length ? '再加条件' : '设置条件'}
                      </button>
                      {!rule.conditions.length ? (
                        <span className="text-ink-secondary ml-2 text-xs">
                          留空则随时尝试
                        </span>
                      ) : null}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-ink-secondary flex flex-col gap-1 text-xs">
                        优先行动
                        <SelectField
                          className={fieldClass}
                          value={
                            rule.action.type === 'skill'
                              ? rule.action.skillId
                              : rule.action.type
                          }
                          onValueChange={(nextValue) => {
                            const value = nextValue;
                            const action: Rule['action'] =
                              value === 'attack' ||
                              value === 'defend' ||
                              value === 'summonNext'
                                ? { type: value }
                                : { type: 'skill', skillId: value };
                            const nextSelfTarget = selfTargeting(action);
                            replaceRule(index, {
                              ...rule,
                              action,
                              conditions: rule.conditions
                                .map((condition): Condition =>
                                  nextSelfTarget &&
                                  condition.type === 'targetHpBelow'
                                    ? { ...condition, type: 'selfHpBelow' }
                                    : condition,
                                )
                                .filter((condition) => {
                                  if (condition.type === 'targetHpBelow')
                                    return (
                                      action.type !== 'defend' &&
                                      action.type !== 'summonNext'
                                    );
                                  if (condition.type !== 'targetStatus')
                                    return true;
                                  return (
                                    !nextSelfTarget &&
                                    action.type !== 'defend' &&
                                    action.type !== 'summonNext' &&
                                    (action.type !== 'attack' ||
                                      statusChoices.target.some(
                                        (choice) =>
                                          choice.kind === condition.kind &&
                                          choice.statusId ===
                                            condition.statusId &&
                                          choice.side === 'enemy',
                                      ))
                                  );
                                }),
                              target:
                                nextSelfTarget ||
                                value === 'defend' ||
                                value === 'summonNext' ||
                                (value === 'attack' &&
                                  rule.target === 'lowestHpAlly')
                                  ? 'best'
                                  : rule.target,
                              targetScope:
                                action.type === 'skill' && !nextSelfTarget
                                  ? rule.targetScope
                                  : undefined,
                              onlyWhenMatched:
                                action.type === 'skill'
                                  ? rule.onlyWhenMatched
                                  : undefined,
                            });
                          }}
                        >
                          <SelectOption value="attack">普通攻击</SelectOption>
                          <SelectOption value="defend">防御</SelectOption>
                          <SelectOption value="summonNext">
                            召唤下一只灵兽
                          </SelectOption>
                          {view.availableSkills.map((skill) => (
                            <SelectOption key={skill.id} value={skill.id}>
                              {skill.name}
                            </SelectOption>
                          ))}
                          {rule.action.type === 'skill' && unavailable ? (
                            <SelectOption value={rule.action.skillId}>
                              {skillName(view, rule.action.skillId)} · 未习得
                            </SelectOption>
                          ) : null}
                        </SelectField>
                      </label>
                      {rule.action.type === 'skill' && !selfTarget ? (
                        <label className="text-ink-secondary flex flex-col gap-1 text-xs">
                          目标范围
                          <SelectField
                            className={fieldClass}
                            value={rule.targetScope ?? 'any'}
                            onValueChange={(nextValue) =>
                              replaceRule(index, {
                                ...rule,
                                targetScope: nextValue as NonNullable<
                                  Rule['targetScope']
                                >,
                              })
                            }
                          >
                            {targetScopeChoices.map((scope) => (
                              <SelectOption
                                key={scope.value}
                                value={scope.value}
                              >
                                {scope.label}
                              </SelectOption>
                            ))}
                          </SelectField>
                        </label>
                      ) : null}
                      {!selfTarget &&
                      (rule.action.type === 'skill' ||
                        rule.action.type === 'attack') ? (
                        <label className="text-ink-secondary flex flex-col gap-1 text-xs">
                          目标
                          <SelectField
                            className={fieldClass}
                            value={rule.target}
                            onValueChange={(nextValue) =>
                              replaceRule(index, {
                                ...rule,
                                target: nextValue as Rule['target'],
                              })
                            }
                          >
                            {targetChoices
                              .filter(
                                (target) =>
                                  rule.action.type !== 'attack' ||
                                  target.value !== 'lowestHpAlly',
                              )
                              .map((target) => (
                                <SelectOption
                                  key={target.value}
                                  value={target.value}
                                >
                                  {target.label}
                                </SelectOption>
                              ))}
                          </SelectField>
                        </label>
                      ) : null}
                    </div>
                    {rule.action.type === 'skill' ? (
                      <label className="text-ink-secondary flex items-start gap-2 text-sm leading-6">
                        <Checkbox
                          className="mt-1.5"
                          checked={Boolean(rule.onlyWhenMatched)}
                          onCheckedChange={(checked) =>
                            replaceRule(index, {
                              ...rule,
                              onlyWhenMatched: checked,
                            })
                          }
                        />
                        <span>仅在规则命中时使用此招</span>
                      </label>
                    ) : null}
                    {rule.action.type === 'skill' && rule.onlyWhenMatched ? (
                      <p className="text-ink-secondary text-xs leading-5">
                        此招仍可由其他命中的规则选出，临场应变时不会使用。
                      </p>
                    ) : null}
                    {rule.action.type === 'summonNext' ? (
                      <p className="text-ink-secondary text-xs leading-5">
                        仅在自己的灵兽缺位时，按出战顺序召唤尚未登场的一只。在场灵兽存活或等待复生时不换宠；没有可召唤的灵兽时尝试下一条。
                      </p>
                    ) : null}
                    <div className="border-ink/10 flex flex-wrap gap-x-3 border-t pt-2 text-sm">
                      <Button
                        variant="secondary"
                        disabled={busy || index === 0}
                        onClick={() => moveRule(index, -1)}
                      >
                        前移
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy || index === draft.rules.length - 1}
                        onClick={() => moveRule(index, 1)}
                      >
                        后移
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          setDraft({
                            ...draft,
                            rules: draft.rules.filter((_, at) => at !== index),
                          });
                          setEditingIndex(null);
                        }}
                      >
                        删除此招
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
          <li className="text-ink-secondary flex items-center gap-3 px-2 py-3 text-sm sm:px-3">
            <span className="min-w-7 font-mono">—</span>
            <label className="flex flex-wrap items-center gap-2">
              其余情况
              <SelectField
                aria-label="没有规则命中时的行动"
                className={fieldClass}
                value={draft.fallback ?? 'utility'}
                disabled={busy}
                onValueChange={(nextValue) =>
                  setDraft({
                    ...draft,
                    fallback: nextValue as NonNullable<
                      AutoStrategy['fallback']
                    >,
                  })
                }
              >
                {fallbackChoices.map((choice) => (
                  <SelectOption key={choice.value} value={choice.value}>
                    {choice.label}
                  </SelectOption>
                ))}
              </SelectField>
            </label>
          </li>
        </ol>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            variant="outline"
            disabled={busy || draft.rules.length >= MAX_AUTO_STRATEGY_RULES}
            onClick={() => {
              setDraft({
                ...draft,
                rules: [
                  ...draft.rules,
                  {
                    conditions: [],
                    action: { type: 'attack' },
                    target: 'best',
                  },
                ],
              });
              setEditingIndex(draft.rules.length);
            }}
          >
            添一招
          </Button>
          {changed ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (!baseline) return;
                setDraft(structuredClone(baseline));
                setEditingIndex(null);
                setMessage(null);
              }}
            >
              撤销改动
            </Button>
          ) : null}
          <Button
            variant="primary"
            loading={busy}
            disabled={selectedSaved && !changed && selectedActive}
            onClick={() =>
              void (selectedSaved && !changed && !selectedActive
                ? activate()
                : save())
            }
          >
            {!selectedSaved
              ? '保存到此套'
              : changed
                ? '保存战术'
                : selectedActive
                  ? '当前出战'
                  : '用这套出战'}
          </Button>
          {view.activeSlot !== null ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void reset()}
            >
              恢复流派战术
            </Button>
          ) : null}
          {selectedSaved ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void removeSlot()}
            >
              删除此套
            </Button>
          ) : null}
        </div>
        {draft.rules.length > MAX_AUTO_STRATEGY_RULES ? (
          <p className="text-crimson text-xs">
            旧战术超过 {MAX_AUTO_STRATEGY_RULES} 条，请删减后保存。
          </p>
        ) : null}
        <p className="text-ink-secondary text-xs leading-5">
          未习得的招式会自动略过；出战的一套从下一场战斗生效。最低血按气血比例选择，灵兽自行选择法术或普攻。
        </p>
        {message ? <SettingsMessage>{message}</SettingsMessage> : null}
      </Tabs.Panel>
    </Tabs.Root>
  );
}
