import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import {
  Disclosure,
  DisclosureButton,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Drawer } from '@app/components/design-system/drawer';
import { InputField } from '@app/components/design-system/input';
import { Tabs } from '@app/components/design-system/tabs';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import type { AutoDecision, AutoMutation } from '@daoyou/contracts/combat/auto';
import {
  AutoPlanV2Schema,
  AutoRuleV2Schema,
  AUTO_STRATEGY_SLOT_LABELS as labels,
  AUTO_V2_LIMITS as limits,
  type AutoPlanV2,
  type AutoStrategySlotIndex as Slot,
} from '@daoyou/game-domain/combat/auto';
import {
  clarityRule,
  validateAutoPolicyV2,
  type AutoCatalogV2,
} from '@daoyou/game-rules/combat/auto';
import { useEffect, useState } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { Pick } from './AutoFilters';
import {
  CombatAutoStrategyRuleEditor,
  TargetEditor,
} from './CombatAutoStrategyRuleEditor';
import { SettingsMessage } from './SettingsFields';
import {
  actionName,
  beasts,
  blank,
  character,
  clearPet,
  describe,
  fresh,
  modes,
  protect,
  reasons,
  type Policy,
  type Rule,
  type View,
} from './combatAutoStrategyPresentation';

async function request<T>(input?: AutoMutation, decision = false): Promise<T> {
  const res = await apiFetch(
    '/api/combat-v6/auto-strategy' + (decision ? '/decision' : ''),
    input
      ? {
          method:
            input.op === 'useDefault' || input.op === 'removeSlot'
              ? 'DELETE'
              : 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        }
      : { method: 'GET' },
  );
  const payload = await res.json();
  if (!res.ok || !payload.success)
    throw new Error(payload.error ?? '战术读取失败，请稍后重试');
  return payload.data;
}
function Recent() {
  const [recent, set] = useState<AutoDecision | null>();
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  async function read() {
    wait(true);
    fail('');
    try {
      set(await request<AutoDecision | null>(undefined, true));
    } catch {
      fail('暂时无法读取，请稍后重试');
    } finally {
      wait(false);
    }
  }
  return (
    <section className="border-ink/15 space-y-2 border-t pt-2 text-sm">
      <Button variant="secondary" disabled={busy} onClick={read}>
        {busy ? '读取中…' : '最近一次自动选择'}
      </Button>
      {error || (recent === null && '近一天暂无自动选择')}
      {recent && (
        <>
          <p className="text-ink-secondary">
            第 {recent.round} 回合 · 锁令时的选择，出手时可能转移目标或重选。
          </p>
          {recent.entries.map((e, i) => (
            <div key={i}>
              <strong>
                {e.name} · {e.action} {e.targets.join('、')}
              </strong>
              <p>{e.matched ?? reasons[e.fallback ?? '']}</p>
              {e.skipped.map((s, j) => (
                <p key={j} className="text-ink-secondary">
                  {s.rule} · {reasons[s.reason] ?? '已跳过'}
                </p>
              ))}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export function CombatAutoStrategyTab() {
  const [view, load] = useState<View>();
  const [error, fail] = useState('');
  const [retry, reload] = useState(0);
  useEffect(() => {
    let live = true;
    request<View>()
      .then((v) => {
        if (live) load(v);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [retry]);
  if (!view)
    return (
      <SettingsMessage>
        {error || '正在读取自动战术…'}
        {error && (
          <Button
            onClick={() => {
              fail('');
              reload(retry + 1);
            }}
          >
            重试
          </Button>
        )}
      </SettingsMessage>
    );
  return <Plans initial={view} />;
}
const slots = [0, 1, 2] as const;
const wide = () => window.matchMedia('(min-width: 960px)').matches;
function Plans({ initial }: { initial: View }) {
  const toast = Toast.useToastManager();
  const [view, load] = useState(initial);
  const { book } = view;
  const [slot, select] = useState<Slot>(book.activeSlot ?? 0);
  const saved = book.slots[slot];
  const [plan, write] = useState<AutoPlanV2>(() => saved ?? blank(slot));
  const [subject, focus] = useState('character');
  const [editing, edit] = useState<Rule>();
  const [desktop, resize] = useState(wide);
  const editingId = editing?.id;
  useEffect(() => {
    if (desktop && editingId) {
      const title = document.getElementById('auto-rule-heading');
      title?.focus({ preventScroll: true });
      title?.scrollIntoView({ block: 'nearest' });
    }
  }, [desktop, editingId]);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 960px)');
    function update() {
      resize(m.matches);
    }
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, []);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [pending, ask] = useState<Slot | 'remove' | 'default' | 'reload'>();
  const [remote, compare] = useState<View>();
  const dirty = JSON.stringify(plan) !== JSON.stringify(saved ?? blank(slot));
  const blocker = useBlocker(dirty || !!editing || busy);
  useBeforeUnload((e) => {
    if (dirty || editing || busy) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  const player = subject === 'character';
  const pet = view.beasts.find((b) => b.id === subject);
  const override = pet && plan.beasts.byInstance[pet.id];
  const policy = player ? plan.character : (override ?? plan.beasts.common);
  const catalog = player ? view.character : (pet?.catalog ?? view.common);
  const ctx = { catalog, resources: view.resources };
  const clarity = player && clarityRule(catalog, 'template');
  const custom = policy.mode === 'custom' || policy.mode === 'customFirst';
  const inherited = !!pet && !override;
  const limit = player ? limits.character : limits.beast;
  const stale = Object.keys(plan.beasts.byInstance).filter(
    (id) => !view.beasts.some((b) => b.id === id),
  );
  const parsed = AutoPlanV2Schema.safeParse(plan);
  const problems: string[] = [];
  function check(label: string, p: Policy, c: AutoCatalogV2, old?: Policy) {
    for (const issue of validateAutoPolicyV2(p, c)) {
      const index = /^rules\[(\d+)\]/.exec(issue.path)?.[1];
      const r = index === undefined ? undefined : p.rules[Number(index)];
      if (
        r &&
        !r.enabled &&
        old?.rules.some(
          (x) => JSON.stringify({ ...x, enabled: false }) === JSON.stringify(r),
        )
      )
        continue;
      problems.push(
        `${label} · ${index === undefined ? '' : '第 ' + (Number(index) + 1) + ' 条 · '}${issue.message}`,
      );
    }
  }
  if (!parsed.success)
    problems.push(
      !plan.name.trim() ? '请填写方案名' : parsed.error.issues[0].message,
    );
  check('人物', plan.character, view.character, saved?.character);
  check('灵兽通用', plan.beasts.common, view.common, saved?.beasts.common);
  for (const b of view.beasts) {
    const p = plan.beasts.byInstance[b.id];
    if (p) check(b.name, p, b.catalog, saved?.beasts.byInstance[b.id]);
  }
  if (stale.length) problems.push('请移除已失去所有权的灵兽设置');
  function change(next: Policy) {
    fail('');
    if (player) write({ ...plan, character: next as AutoPlanV2['character'] });
    else if (pet)
      write({
        ...plan,
        beasts: {
          ...plan.beasts,
          byInstance: {
            ...plan.beasts.byInstance,
            [pet.id]: next as AutoPlanV2['beasts']['common'],
          },
        },
      });
    else
      write({
        ...plan,
        beasts: {
          ...plan.beasts,
          common: next as AutoPlanV2['beasts']['common'],
        },
      });
  }
  function removePet(id: string) {
    const byInstance = { ...plan.beasts.byInstance };
    delete byInstance[id];
    write({ ...plan, beasts: { ...plan.beasts, byInstance } });
  }
  function switchTo(v: View, i: Slot) {
    load(v);
    select(i);
    write(v.book.slots[i] ?? blank(i));
    focus('character');
    edit(undefined);
    fail('');
    ask(undefined);
    compare(undefined);
  }
  function cancel() {
    ask(undefined);
    if (blocker.state === 'blocked') blocker.reset();
  }
  const base = { pathId: view.pathId, expectedRevision: book.revision };
  async function submit(op: AutoMutation['op'], next?: Slot) {
    if (busy) return;
    wait(true);
    fail('');
    const input: AutoMutation =
      op === 'saveAndActivate'
        ? { ...base, op, slot, plan }
        : op === 'useDefault'
          ? { ...base, op }
          : { ...base, op, slot };
    try {
      const v = await request<View>(input);
      if (next !== undefined) switchTo(v, next);
      else {
        load(v);
        write(v.book.slots[slot] ?? blank(slot));
        compare(undefined);
        ask(undefined);
      }
      toast.add({
        type: 'success',
        title:
          op === 'removeSlot'
            ? '已删除方案'
            : op === 'useDefault'
              ? '已恢复双智能'
              : '已启用，下一场生效',
      });
      if (blocker.state === 'blocked') blocker.proceed();
    } catch (e) {
      cancel();
      fail(e instanceof Error ? e.message : '保存失败，草稿已保留');
    } finally {
      wait(false);
    }
  }
  async function compareServer() {
    try {
      compare(await request<View>());
    } catch {
      fail('重新读取失败，草稿已保留');
    }
  }
  function move(i: number, by: number) {
    const rules = [...policy.rules];
    const [r] = rules.splice(i, 1);
    rules.splice(i + by, 0, r);
    change({ ...policy, rules });
  }
  const index = policy.rules.findIndex((r) => r.id === editing?.id);
  const ruleCheck = editing && AutoRuleV2Schema.safeParse(editing);
  const ruleError =
    editing &&
    (!ruleCheck?.success
      ? editing.title !== undefined && !editing.title.trim()
        ? '规则名称不能全是空格'
        : ruleCheck?.error.issues[0].message
      : validateAutoPolicyV2(
          {
            ...policy,
            permissions: {},
            rules: [editing],
            fallback: { type: 'defend' },
          },
          catalog,
        )[0]?.message);
  function finish() {
    if (!editing || ruleError) return;
    const rules =
      index < 0
        ? [...policy.rules, editing]
        : policy.rules.map((r) => (r.id === editing.id ? editing : r));
    change({
      ...policy,
      mode: custom ? policy.mode : player ? 'customFirst' : 'custom',
      rules,
    } as Policy);
    edit(undefined);
  }
  const footer = (
    <div className="space-y-2">
      {ruleError && (
        <p role="alert" className="text-crimson text-sm">
          {ruleError}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={() => edit(undefined)}>
          取消
        </Button>
        <Button variant="primary" disabled={!!ruleError} onClick={finish}>
          完成
        </Button>
      </div>
    </div>
  );
  const editor = editing && (
    <CombatAutoStrategyRuleEditor ctx={ctx} r={editing} set={edit} />
  );
  const leaving = typeof pending === 'number' || blocker.state === 'blocked';
  const message =
    pending === 'remove'
      ? `删除「${saved?.name}」的人物和所有灵兽设置。${slot === book.activeSlot ? '下一场恢复宗门智能和灵兽智能。' : ''}`
      : pending === 'default'
        ? '下一场使用宗门智能和灵兽智能，已保存的方案会保留。'
        : pending === 'reload'
          ? '将丢弃当前草稿，读取服务器上的战术。'
          : editing
            ? '本条规则尚未完成。放弃将清除当前槽的所有未保存修改。'
            : '离开将丢弃本槽修改。保存并启用会替换该槽人物及灵兽设置，下一场生效。';
  return (
    <div className="text-ink min-w-0 space-y-4 pt-3 pb-5">
      <div
        className={
          editing && desktop
            ? 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-6'
            : ''
        }
      >
        <fieldset
          disabled={busy || !!editing}
          inert={busy || !!editing}
          className="min-w-0 space-y-4"
        >
          <header className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h2 className="text-lg font-semibold">
                {view.pathName} · 自动战术
              </h2>
              <span className="text-teal text-sm">
                {book.activeSlot === null
                  ? '双智能生效中'
                  : `${labels[book.activeSlot]} 生效中`}
              </span>
            </div>
            <Tabs.Root
              value={slot}
              onValueChange={(i) => {
                if (i === slot) return;
                if (dirty) ask(i as Slot);
                else switchTo(view, i as Slot);
              }}
            >
              <Tabs.List aria-label="战术槽" className="grid grid-cols-3 gap-1">
                {slots.map((i) => (
                  <Tabs.Tab key={i} value={i}>
                    <span>
                      {labels[i]}
                      {book.activeSlot === i
                        ? ' ✓'
                        : !book.slots[i] && (
                            <span className="text-ink-secondary ml-1 text-xs">
                              空
                            </span>
                          )}
                    </span>
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.Root>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="wrap-anywhere">
                {plan.name || labels[slot]}{' '}
                {dirty && <span className="text-crimson text-xs">未保存</span>}
              </strong>
              <span className="text-ink-secondary text-xs">
                整套启用 · 下一场生效
              </span>
            </div>
            <Disclosure>
              <DisclosureSummary>方案管理</DisclosureSummary>
              <div className="space-y-2 py-2">
                <InputField
                  label="方案名"
                  maxLength={20}
                  value={plan.name}
                  onChange={(e) => write({ ...plan, name: e.target.value })}
                />
                {slots.map(
                  (i) =>
                    i !== slot &&
                    book.slots[i] && (
                      <Button
                        key={i}
                        disabled={dirty}
                        onClick={() =>
                          write({
                            ...structuredClone(book.slots[i]!),
                            name: labels[slot],
                          })
                        }
                      >
                        复制{labels[i]}到草稿
                      </Button>
                    ),
                )}
                <div className="flex flex-wrap gap-2">
                  {saved && (
                    <Button
                      variant="secondary"
                      disabled={dirty}
                      onClick={() => ask('remove')}
                    >
                      删除本槽
                    </Button>
                  )}
                  {book.activeSlot !== null && (
                    <Button
                      variant="secondary"
                      disabled={dirty}
                      onClick={() => ask('default')}
                    >
                      恢复双智能
                    </Button>
                  )}
                  {dirty && (
                    <Button variant="secondary" onClick={() => ask('reload')}>
                      放弃修改
                    </Button>
                  )}
                </div>
              </div>
            </Disclosure>
          </header>
          <Tabs.Root
            value={player ? 'character' : 'beasts'}
            onValueChange={(s) =>
              focus(s === 'character' ? 'character' : 'common')
            }
          >
            <Tabs.List aria-label="设置对象" className="grid grid-cols-2 gap-1">
              <Tabs.Tab value="character">人物</Tabs.Tab>
              <Tabs.Tab value="beasts">灵兽</Tabs.Tab>
            </Tabs.List>
          </Tabs.Root>
          {!player && (
            <div className="space-y-2">
              <Pick
                label="设置对象"
                value={subject}
                items={{
                  common: '灵兽通用',
                  ...Object.fromEntries(
                    view.beasts.map((b) => [
                      b.id,
                      `${b.name}${view.beasts.some((other) => other.id !== b.id && other.name === b.name && other.level === b.level) ? ' #' + b.id.slice(-4) : ''} · ${b.level}级 · ${b.lead ? '首发' : b.carried ? '携带' : '离队'} · ${plan.beasts.byInstance[b.id] ? '独立' : '继承'}`,
                    ]),
                  ),
                }}
                change={focus}
              />
              {!view.beasts.length && <p>暂无灵兽，可先设置通用倾向。</p>}
              {pet && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {inherited ? '继承通用' : '独立设置'} · {modes[policy.mode]}
                  </span>
                  {inherited ? (
                    <Button onClick={() => change(structuredClone(policy))}>
                      单独设置
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => removePet(pet.id)}
                    >
                      恢复继承
                    </Button>
                  )}
                </div>
              )}
              {stale.map((id, i) => (
                <Button key={id} onClick={() => removePet(id)}>
                  移除失效灵兽设置 {i + 1}
                </Button>
              ))}
            </div>
          )}
          {!inherited && (
            <>
              <section className="space-y-2">
                <Pick
                  label={player ? '人物模式' : '行动倾向'}
                  value={policy.mode}
                  items={player ? character : beasts}
                  change={(mode) => change({ ...policy, mode } as Policy)}
                />
                <p className="text-ink-secondary text-sm leading-6">
                  {policy.mode === 'sect'
                    ? `按${view.pathName}流派与当前战况出招。`
                    : policy.mode === 'customFirst'
                      ? '从上到下执行首条可用规则，未命中时交给宗门智能。'
                      : policy.mode === 'custom'
                        ? '执行首条可用规则，未命中时按下方兜底行动。'
                        : policy.mode === 'spell' || policy.mode === 'active'
                          ? pet &&
                            !catalog.skills.some(
                              (s) => policy.mode === 'active' || s.spell,
                            )
                            ? '没有对应技能，将优先普攻。'
                            : '技能不可用时普攻，再尝试防御。'
                          : policy.mode === 'protectOwner'
                            ? '无法保护主人时防御。'
                            : policy.mode === 'defend'
                              ? '优先防御，受强制行动时服从战局。'
                              : '根据当前技能、目标与收益选择行动。'}
                  {!custom &&
                    !!policy.rules.length &&
                    ` 已保留 ${policy.rules.length} 条未启用规则。`}
                </p>
              </section>
              {custom && (
                <ol className="divide-ink/15 border-ink/15 divide-y border-y">
                  {policy.rules.map((r, i) => (
                    <li key={r.id} className="py-2">
                      <DisclosureButton
                        className="w-full py-2 text-left"
                        expanded={editing?.id === r.id}
                        onClick={() => edit(r)}
                      >
                        <span className="font-mono text-sm">{i + 1} </span>
                        {!r.enabled && '已停用 · '}
                        <strong className="wrap-anywhere">
                          {r.title || actionName(r.action, catalog)}
                        </strong>
                        <span className="text-ink-secondary block text-sm leading-6">
                          {describe(r, catalog)}
                        </span>
                      </DisclosureButton>
                      {r.enabled &&
                        'always' in r.when &&
                        policy.rules.slice(i + 1).some((x) => x.enabled) && (
                          <p className="text-wood text-xs">
                            此条可执行时，后面的规则不会触发。
                          </p>
                        )}
                      <div className="flex flex-wrap gap-x-3 pr-14 sm:pr-0">
                        <Button
                          variant="secondary"
                          disabled={!i}
                          onClick={() => move(i, -1)}
                        >
                          上移
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={i === policy.rules.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          下移
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() =>
                            change({
                              ...policy,
                              rules: policy.rules.map((x) =>
                                x === r ? { ...r, enabled: !r.enabled } : x,
                              ),
                            })
                          }
                        >
                          {r.enabled ? '停用' : '启用'}
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={policy.rules.length >= limit}
                          onClick={() =>
                            edit({ ...r, id: crypto.randomUUID() })
                          }
                        >
                          复制
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() =>
                            change({
                              ...policy,
                              rules: policy.rules.filter((x) => x !== r),
                            })
                          }
                        >
                          删除
                        </Button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {policy.rules.length === limit && (
                <p className="text-ink-secondary text-sm">
                  已达 {limit} 条上限，删除后可再添加。
                </p>
              )}
              {policy.rules.length < limit && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button onClick={() => edit(fresh())}>添加规则</Button>
                  <Button variant="secondary" onClick={() => edit(clearPet())}>
                    优先清宠
                  </Button>
                  {clarity && (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        edit({ ...clarity, id: crypto.randomUUID() })
                      }
                    >
                      宁心诀解封
                    </Button>
                  )}
                  {!player && (
                    <Button variant="secondary" onClick={() => edit(protect())}>
                      危急护主
                    </Button>
                  )}
                  {!player && !custom && policy.mode !== 'smart' && (
                    <Button
                      onClick={() => {
                        const m = policy.mode;
                        const r =
                          m === 'protectOwner'
                            ? {
                                ...protect(),
                                when: { always: true as const },
                                title: '保护主人',
                              }
                            : fresh(
                                m === 'attack' || m === 'defend'
                                  ? { type: m }
                                  : {
                                      type: 'category',
                                      category: m as
                                        'spell' | 'active' | 'support',
                                    },
                              );
                        change({
                          ...policy,
                          mode: 'custom',
                          rules: [r, ...policy.rules],
                          fallback: {
                            type:
                              m === 'protectOwner' || m === 'defend'
                                ? 'defend'
                                : m === 'spell' || m === 'active'
                                  ? 'attack'
                                  : 'smart',
                          },
                        });
                      }}
                    >
                      转为规则
                    </Button>
                  )}
                  <span className="text-ink-secondary font-mono text-xs">
                    {policy.rules.length}/{limit}
                  </span>
                </div>
              )}
              {policy.mode === 'custom' && (
                <div className="space-y-2">
                  <Pick
                    label="兜底行动"
                    value={policy.fallback.type}
                    items={{
                      defend: '防御',
                      smart: '智能估分',
                      attack: '普通攻击',
                    }}
                    change={(type) => change({ ...policy, fallback: { type } })}
                  />
                  {policy.fallback.type === 'attack' && (
                    <TargetEditor
                      ctx={ctx}
                      a={{ type: 'attack' }}
                      v={policy.fallback.target}
                      set={(target) =>
                        change({
                          ...policy,
                          fallback: { type: 'attack', target },
                        })
                      }
                    />
                  )}
                </div>
              )}
              {subject !== 'common' && (
                <Disclosure>
                  <DisclosureSummary>技能使用权限</DisclosureSummary>
                  <div className="grid gap-3 py-3 sm:grid-cols-2">
                    {!catalog.skills.length && <p>尚无可配置的主动技能。</p>}
                    {catalog.skills.map((s) => (
                      <Pick
                        key={s.id}
                        label={s.name}
                        value={policy.permissions[s.id] ?? 'allowed'}
                        items={{
                          allowed: '允许自动使用',
                          namedOnly: '仅规则点名',
                          forbidden: '禁止自动使用',
                        }}
                        change={(value) =>
                          change({
                            ...policy,
                            permissions: {
                              ...policy.permissions,
                              [s.id]: value,
                            },
                          })
                        }
                      />
                    ))}
                    {Object.keys(policy.permissions)
                      .filter((id) => !catalog.skills.some((s) => s.id === id))
                      .map((id) => (
                        <Button
                          key={id}
                          onClick={() => {
                            const permissions = { ...policy.permissions };
                            delete permissions[id];
                            change({ ...policy, permissions });
                          }}
                        >
                          移除失效权限 · {id}
                        </Button>
                      ))}
                  </div>
                </Disclosure>
              )}
            </>
          )}
          <section className="border-ink/20 space-y-2 border-t pt-3">
            <div role="alert" className="text-crimson text-sm">
              {error || problems[0]}
            </div>
            {error && <Button onClick={compareServer}>读取服务器版本</Button>}
            {remote && (
              <div className="space-y-2">
                <p>
                  服务器 · {remote.pathName} · 版本 {remote.book.revision} ·{' '}
                  {remote.book.slots[slot]?.name ?? '空槽'}
                </p>
                {remote.book.slots[slot] && (
                  <p>
                    人物 · {modes[remote.book.slots[slot].character.mode]} ·
                    灵兽 · {modes[remote.book.slots[slot].beasts.common.mode]}
                  </p>
                )}
                {remote.book.slots[slot]?.character.rules.map((r) => (
                  <p key={r.id}>{describe(r, remote.character)}</p>
                ))}
                {Object.entries(
                  remote.book.slots[slot]?.beasts.byInstance ?? {},
                ).map(([id, p]) => {
                  const b = remote.beasts.find((item) => item.id === id);
                  return (
                    <div key={id}>
                      {b?.name ?? '失效灵兽'} · {modes[p.mode]}
                      {b &&
                        p.rules.map((r) => (
                          <p key={r.id}>{describe(r, b.catalog)}</p>
                        ))}
                    </div>
                  );
                })}
                <Button onClick={() => ask('reload')}>使用服务器版本</Button>
              </div>
            )}
            {saved && dirty && (
              <p className="text-ink-secondary text-sm">
                将替换{labels[slot]}「{saved.name}」的人物及所有灵兽设置。
              </p>
            )}
            <Button
              variant="primary"
              disabled={
                busy ||
                !!problems.length ||
                (!dirty && book.activeSlot === slot)
              }
              onClick={() =>
                submit(saved && !dirty ? 'activate' : 'saveAndActivate')
              }
            >
              {busy
                ? '保存中…'
                : saved && !dirty
                  ? slot === book.activeSlot
                    ? '已启用'
                    : '启用本槽'
                  : '保存并启用'}
            </Button>
          </section>
        </fieldset>
        {desktop && editing && (
          <aside className="border-ink/15 min-w-0 space-y-4 border-l pl-4">
            <h3 id="auto-rule-heading" tabIndex={-1} className="font-semibold">
              {index < 0 ? '新增规则' : `编辑第 ${index + 1} 条`}
            </h3>
            {editor}
            {footer}
          </aside>
        )}
      </div>
      <Recent />
      <Drawer.Root
        open={!!editing && !desktop && !leaving}
        onOpenChange={(open) => {
          if (!open) edit(undefined);
        }}
      >
        <Drawer.Surface
          title={index < 0 ? '新增规则' : `编辑第 ${index + 1} 条`}
          footer={footer}
        >
          {!desktop && editor}
        </Drawer.Surface>
      </Drawer.Root>
      <AlertDialog.Root
        open={leaving || pending !== undefined}
        onOpenChange={(open) => {
          if (!open) cancel();
        }}
      >
        <AlertDialog.Surface
          title={leaving ? '战术尚未保存' : '确认变更'}
          description={message}
          footer={
            <DialogActions>
              <Button variant="secondary" disabled={busy} onClick={cancel}>
                继续编辑
              </Button>
              {leaving ? (
                <>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (blocker.state === 'blocked') blocker.proceed();
                      else if (typeof pending === 'number')
                        switchTo(view, pending);
                    }}
                  >
                    放弃修改
                  </Button>
                  {!editing && (
                    <Button
                      variant="primary"
                      disabled={busy || !!problems.length}
                      onClick={() =>
                        submit(
                          'saveAndActivate',
                          typeof pending === 'number' ? pending : undefined,
                        )
                      }
                    >
                      保存并启用
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() =>
                    pending === 'reload'
                      ? switchTo(remote ?? view, slot)
                      : submit(
                          pending === 'remove' ? 'removeSlot' : 'useDefault',
                        )
                  }
                >
                  确认
                </Button>
              )}
            </DialogActions>
          }
        />
      </AlertDialog.Root>
    </div>
  );
}
