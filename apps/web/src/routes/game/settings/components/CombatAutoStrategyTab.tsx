import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Disclosure,
  DisclosureButton,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Tabs } from '@app/components/design-system/tabs';
import { apiFetch } from '@app/lib/api/fetch';
import {
  AUTO_STRATEGY_SLOT_LABELS,
  MAX_AUTO_STRATEGY_RULES,
  SaveAutoStrategySchema,
  type AutoStrategy,
  type AutoStrategySlotIndex,
} from '@daoyou/game-domain/combat/auto';
import { useEffect, useId, useRef, useState } from 'react';
import {
  actionName,
  conditionName,
  fallbackChoices,
  targetChoices,
  targetScopeChoices,
  type Rule,
  type StrategyView,
} from './combatAutoStrategyPresentation';
import { CombatAutoStrategyRuleEditor } from './CombatAutoStrategyRuleEditor';
import { SettingsMessage } from './SettingsFields';

function normalizeView(loaded: StrategyView): StrategyView {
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

async function request(
  method: 'GET' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<StrategyView> {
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
    data?: StrategyView;
  };
  if (!response.ok || !payload.success || !payload.data)
    throw new Error(
      payload.error ??
        `暂时无法${method === 'GET' ? '读取' : '更新'}自动战术，请稍后重试。`,
    );
  return normalizeView(payload.data);
}

function openSlot(
  loaded: StrategyView,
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
  const pageId = useId();
  const addedRuleTrigger = useRef<HTMLButtonElement>(null);
  const focusAddedRule = useRef(false);
  const [view, setView] = useState<StrategyView | null>(null);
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

  useEffect(() => {
    if (focusAddedRule.current && addedRuleTrigger.current) {
      focusAddedRule.current = false;
      addedRuleTrigger.current.focus();
    }
  }, [draft?.rules.length]);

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
    return message ? (
      <ContentState kind="error">{message}</ContentState>
    ) : (
      <SettingsMessage>正在读取自动战术…</SettingsMessage>
    );

  const selectedSaved = view.slots[selectedSlot] !== null;
  const selectedActive = view.activeSlot === selectedSlot;
  const maxReached = draft.rules.length >= MAX_AUTO_STRATEGY_RULES;
  const activeName =
    view.activeSlot === null
      ? '流派战术'
      : AUTO_STRATEGY_SLOT_LABELS[view.activeSlot];
  const canActivate = selectedSaved && !changed && !selectedActive;
  const saveLabel = canActivate
    ? '用这套出战'
    : selectedActive
      ? '保存战术'
      : '保存并出战';

  return (
    <Tabs.Root
      value={selectedSlot}
      onValueChange={selectSlot}
      className="text-ink min-w-0"
    >
      <header className="space-y-3 pt-3 pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-lg font-semibold">{view.pathName}战术</h2>
          <StatusLabel tone="accent">出战 · {activeName}</StatusLabel>
        </div>
        <Tabs.List className="grid grid-cols-3 gap-1.5" aria-label="选择战术">
          {AUTO_STRATEGY_SLOT_LABELS.map((label, index) => (
            <Tabs.Tab key={label} value={index} disabled={busy}>
              {label}
              {view.slots[index] === null && (
                <span className="text-xs">空</span>
              )}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </header>

      <Tabs.Panel value={selectedSlot} className="space-y-5">
        <section aria-labelledby={pageId + '-order'}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 px-3 sm:px-4">
            <h3 id={pageId + '-order'} className="font-semibold">
              出招顺序
              <span className="text-ink-secondary ml-2 font-mono text-xs font-normal">
                {draft.rules.length}/{MAX_AUTO_STRATEGY_RULES}
              </span>
            </h3>
            <Button
              className="pointer-coarse:min-h-11"
              disabled={busy || maxReached}
              onClick={() => {
                focusAddedRule.current = true;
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
            <p className="text-ink-secondary w-full text-xs leading-5">
              每回合从上往下判断，采用首条符合条件且可用的行动。
            </p>
            {draft.rules.length > MAX_AUTO_STRATEGY_RULES && (
              <p className="text-crimson w-full text-xs leading-5">
                旧战术超过上限，请删减后保存。
              </p>
            )}
          </div>

          {draft.rules.length ? (
            <ol className="border-ink/15 divide-ink/10 divide-y border-y">
              {draft.rules.map((rule, index) => {
                const editing = editingIndex === index;
                const { action } = rule;
                const skill =
                  action.type === 'skill'
                    ? view.availableSkills.find(
                        ({ id }) => id === action.skillId,
                      )
                    : undefined;
                const unavailable = action.type === 'skill' && !skill;
                const selfTarget = Boolean(skill?.selfTarget);
                const canTarget =
                  action.type === 'skill' || action.type === 'attack';
                const editorId = `${pageId}-rule-${index}`;
                return (
                  <li key={index} className="min-w-0">
                    <DisclosureButton
                      ref={
                        index === draft.rules.length - 1
                          ? addedRuleTrigger
                          : undefined
                      }
                      className="hover:bg-ink/[0.025] aria-expanded:bg-ink/5 scroll-mt-28 px-3 py-2.5 sm:px-4"
                      expanded={editing}
                      aria-controls={editing ? editorId : undefined}
                      onClick={() => setEditingIndex(editing ? null : index)}
                    >
                      <span className="grid grid-cols-[2ch_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-0.5">
                        <span
                          className={
                            editing
                              ? 'text-crimson font-mono text-sm'
                              : 'text-ink-secondary font-mono text-sm'
                          }
                        >
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                          <strong className="font-semibold">
                            {actionName(view, rule.action)}
                          </strong>
                          {unavailable && (
                            <StatusLabel tone="info">未习得</StatusLabel>
                          )}
                          {canTarget && (
                            <span className="text-ink-secondary text-xs">
                              {selfTarget
                                ? '自身'
                                : [
                                    targetChoices.find(
                                      (target) => target.value === rule.target,
                                    )?.label,
                                    targetScopeChoices.find(
                                      (scope) =>
                                        scope.value !== 'any' &&
                                        scope.value === rule.targetScope,
                                    )?.label,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                          )}
                          {rule.action.type === 'skill' &&
                            rule.onlyWhenMatched && (
                              <StatusLabel>仅规则命中时使用</StatusLabel>
                            )}
                        </span>
                        <span className="text-ink-secondary col-start-2 text-xs leading-5">
                          {rule.conditions.length
                            ? rule.conditions
                                .map((condition) =>
                                  conditionName(view, condition),
                                )
                                .join('，且')
                            : '随时出招'}
                        </span>
                      </span>
                    </DisclosureButton>

                    {editing && (
                      <CombatAutoStrategyRuleEditor
                        id={editorId}
                        index={index}
                        rule={rule}
                        view={view}
                        selfTarget={selfTarget}
                        unavailable={unavailable}
                        busy={busy}
                        last={index === draft.rules.length - 1}
                        onChange={(next) => replaceRule(index, next)}
                        onMove={(direction) => moveRule(index, direction)}
                        onRemove={() => {
                          setDraft({
                            ...draft,
                            rules: draft.rules.filter((_, at) => at !== index),
                          });
                          setEditingIndex(null);
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <ContentState kind="empty">
              还没有出招规则，每回合会采用下方的兜底行动。
            </ContentState>
          )}
        </section>

        <section className="border-ink/15 grid items-end gap-x-6 gap-y-2 border-b px-3 pb-4 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,14rem)] sm:px-4">
          <div>
            <h3 className="font-semibold">兜底行动</h3>
            <p className="text-ink-secondary mt-1 text-xs leading-5">
              没有任何规则能执行时，改用此行动。
            </p>
          </div>
          <SelectField
            aria-label="兜底行动"
            value={draft.fallback ?? 'utility'}
            containerClassName="[&>[role=combobox]]:w-full"
            disabled={busy}
            onValueChange={(nextValue) =>
              setDraft({
                ...draft,
                fallback: nextValue as NonNullable<AutoStrategy['fallback']>,
              })
            }
          >
            {fallbackChoices.map((choice) => (
              <SelectOption key={choice.value} value={choice.value}>
                {choice.label}
              </SelectOption>
            ))}
          </SelectField>
        </section>

        <div className="space-y-1 px-3 pb-2 sm:px-4">
          {(view.activeSlot !== null || selectedSaved) && (
            <Disclosure>
              <DisclosureSummary>管理已存战术</DisclosureSummary>
              {view.activeSlot !== null && (
                <p className="text-ink-secondary mt-1 text-xs leading-5">
                  恢复流派战术会保留已存方案。
                  {selectedActive && '删除这套战术后会改用流派战术。'}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-x-2">
                {view.activeSlot !== null && (
                  <Button
                    variant="secondary"
                    className="pointer-coarse:min-h-11"
                    disabled={busy}
                    onClick={() => void reset()}
                  >
                    恢复流派战术
                  </Button>
                )}
                {selectedSaved && (
                  <Button
                    variant="secondary"
                    className="pointer-coarse:min-h-11"
                    disabled={busy}
                    onClick={() => void removeSlot()}
                  >
                    删除此套
                  </Button>
                )}
              </div>
            </Disclosure>
          )}
          <Disclosure>
            <DisclosureSummary>战术说明</DisclosureSummary>
            <p className="text-ink-secondary mt-1 text-xs leading-5">
              出战方案从下一场战斗生效。未习得的招式会跳过，最低血按气血比例判断，灵兽自行选择法术或普攻。
            </p>
          </Disclosure>
        </div>

        <footer className="bg-bgpaper border-ink/15 sticky bottom-(--game-bottom-offset) z-10 space-y-1 border-y px-3 py-1.5 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <StatusLabel tone={changed ? 'accent' : 'neutral'}>
              {changed ? '改动未保存' : selectedSaved ? '已保存' : '尚未保存'}
            </StatusLabel>
            <div className="ml-auto flex flex-wrap items-center gap-x-1.5">
              {changed && (
                <Button
                  variant="secondary"
                  className="pointer-coarse:min-h-11"
                  disabled={busy}
                  onClick={() => {
                    setDraft(structuredClone(baseline));
                    setEditingIndex(null);
                    setMessage(null);
                  }}
                >
                  撤销改动
                </Button>
              )}
              {(!selectedActive || changed) && (
                <Button
                  variant="primary"
                  className="pointer-coarse:min-h-11"
                  loading={busy}
                  disabled={
                    draft.rules.length > MAX_AUTO_STRATEGY_RULES && !canActivate
                  }
                  onClick={() => void (canActivate ? activate() : save())}
                >
                  {saveLabel}
                </Button>
              )}
            </div>
          </div>
          {message && (
            <p role="status">
              <SettingsMessage>{message}</SettingsMessage>
            </p>
          )}
        </footer>
      </Tabs.Panel>
    </Tabs.Root>
  );
}
