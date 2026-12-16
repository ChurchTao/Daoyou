import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';
import type { AutoMutation } from '@daoyou/contracts/combat/auto';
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
import { ActorList, PlanTabs } from './AutoPlanHeader';
import { AutoRuleOrder, RuleTools } from './AutoRuleOrder';
import {
  CombatAutoStrategyRuleEditor,
  TargetEditor,
} from './CombatAutoStrategyRuleEditor';
import { SettingsMessage } from './SettingsFields';
import {
  beasts,
  blank,
  character,
  clearPet,
  describe,
  fresh,
  modes,
  protect,
  type Policy,
  type Rule,
  type View,
} from './combatAutoStrategyPresentation';

async function request<T>(input?: AutoMutation): Promise<T> {
  const res = await apiFetch(
    '/api/combat-v6/auto-strategy',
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
  const [drafts, setDrafts] = useState<Partial<Record<Slot, AutoPlanV2>>>({});
  const [subjects, setSubjects] = useState<Partial<Record<Slot, string>>>({});
  const [undo, setUndo] = useState<{ i: number; rule: Rule }>();
  const [permissions, showPermissions] = useState(false);
  const [copySource, setCopySource] = useState<Slot>();
  const plan = drafts[slot] ?? saved ?? blank(slot);
  const selected = subjects[slot];
  const subject =
    selected === 'common' || view.beasts.some((b) => b.id === selected)
      ? selected!
      : 'character';
  function clearDraft() {
    setDrafts((current) => ({ ...current, [slot]: undefined }));
    setUndo(undefined);
    fail('');
  }
  function write(next: AutoPlanV2) {
    const same = JSON.stringify(next) === JSON.stringify(saved ?? blank(slot));
    setDrafts((current) => ({ ...current, [slot]: same ? undefined : next }));
  }
  function copyFrom(i: Slot) {
    const source = book.slots[i];
    if (source) write({ ...structuredClone(source), name: plan.name });
    setUndo(undefined);
  }
  const [editing, edit] = useState<Rule>();
  const [desktop, resize] = useState(wide);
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
  const [pending, ask] = useState<
    'copy' | 'discard' | 'remove' | 'default' | 'reload'
  >();
  const [remote, compare] = useState<View>();
  const dirtySlots = slots.filter((i) => drafts[i]);
  const dirty = !!drafts[slot];
  const resetSlots = dirtySlots.filter(
    (i) =>
      i === slot ||
      remote?.pathId !== view.pathId ||
      JSON.stringify(remote?.book.slots[i]) !== JSON.stringify(book.slots[i]),
  );
  const blocker = useBlocker(!!dirtySlots.length || !!editing || busy);
  useBeforeUnload((e) => {
    if (dirtySlots.length || editing || busy) {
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
  function cancel() {
    ask(undefined);
    if (blocker.state === 'blocked') blocker.reset();
  }
  const base = { pathId: view.pathId, expectedRevision: book.revision };
  async function submit(op: AutoMutation['op']) {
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
      load(v);
      if (op !== 'useDefault') clearDraft();
      compare(undefined);
      ask(undefined);
      toast.add({
        type: 'success',
        title:
          op === 'removeSlot'
            ? '已删除方案'
            : op === 'useDefault'
              ? '已恢复默认打法'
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
  function remove(i: number) {
    setUndo({ i, rule: policy.rules[i] });
    change({ ...policy, rules: policy.rules.filter((_, j) => i !== j) });
    edit(undefined);
  }
  function duplicate(i: number) {
    if (policy.rules.length >= limit) return;
    const rules = [...policy.rules];
    rules.splice(i + 1, 0, { ...rules[i], id: crypto.randomUUID() });
    change({ ...policy, rules });
    setUndo(undefined);
    edit(undefined);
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
    setUndo(undefined);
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
  const modeHelp =
    policy.mode === 'sect'
      ? `按${view.pathName}流派与当前战况出招。`
      : policy.mode === 'customFirst'
        ? '从上到下执行首条可用规则，未命中时交给宗门智能。'
        : policy.mode === 'custom'
          ? '执行首条可用规则，未命中时按下方兜底行动。'
          : policy.mode === 'spell' || policy.mode === 'active'
            ? pet &&
              !catalog.skills.some((s) => policy.mode === 'active' || s.spell)
              ? '没有对应技能，将优先普攻。'
              : '技能不可用时普攻，再尝试防御。'
            : policy.mode === 'protectOwner'
              ? '无法保护主人时防御。'
              : policy.mode === 'defend'
                ? '优先防御，受强制行动时服从战局。'
                : '根据当前技能、目标与收益选择行动。';
  const leaving = blocker.state === 'blocked';
  const draftName = (i: Slot) => `「${drafts[i]?.name || labels[i]}」`;
  const leaveSave = dirty && dirtySlots.length === 1 && !editing;
  const message = leaving
    ? `离开会丢弃${dirtySlots.map(draftName).join('、') || '当前规则'}的未保存修改。${editing ? '当前规则尚未完成。' : ''}`
    : pending === 'remove'
      ? `删除「${saved?.name}」的人物和所有灵兽设置，无法撤销。${slot === book.activeSlot ? '下一场恢复默认打法。' : ''}`
      : pending === 'default'
        ? '下一场恢复宗门智能和灵兽智能，保留现有方案。'
        : pending === 'reload'
          ? resetSlots.length
            ? `读取服务器版本，放弃${resetSlots.map(draftName).join('、')}的本地修改。`
            : '读取服务器版本，保留未冲突的草稿。'
          : pending === 'discard'
            ? '仅撤销当前方案未保存的修改。'
            : `复制「${copySource !== undefined ? book.slots[copySource]?.name : ''}」的人物和灵兽设置，替换当前草稿。保存前可撤销。`;
  function confirm() {
    if (pending === 'reload' && remote) {
      const keep = { ...drafts };
      for (const i of resetSlots) delete keep[i];
      setDrafts(keep);
      load(remote);
      if (remote.pathId !== view.pathId) select(remote.book.activeSlot ?? 0);
      compare(undefined);
      fail('');
    } else if (pending === 'discard') clearDraft();
    else if (pending === 'copy' && copySource !== undefined)
      copyFrom(copySource);
    else if (pending === 'remove' || pending === 'default') {
      void submit(pending === 'remove' ? 'removeSlot' : 'useDefault');
      return;
    }
    setUndo(undefined);
    ask(undefined);
  }
  const full = policy.rules.length >= limit;
  const actions = (
    <RuleTools
      full={full}
      duplicate={() => duplicate(index)}
      remove={() => remove(index)}
    />
  );
  const selectedName = player ? '人物' : (pet?.name ?? '灵兽默认');
  return (
    <div className="text-ink min-w-0 py-2">
      <fieldset className="min-w-0" inert={busy} disabled={busy}>
        <PlanTabs
          view={view}
          slot={slot}
          drafts={drafts}
          select={(i) => {
            select(i);
            setUndo(undefined);
          }}
          rename={(name) => write({ ...plan, name })}
        />
        <div
          className={
            desktop
              ? 'grid grid-cols-[12rem_minmax(0,1fr)] gap-5 pt-3'
              : 'space-y-2 pt-1'
          }
        >
          <ActorList
            view={view}
            plan={plan}
            subject={subject}
            choose={(id) => {
              setSubjects({ ...subjects, [slot]: id });
              setUndo(undefined);
            }}
            wide={desktop}
          />
          <section className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="font-semibold wrap-anywhere">{selectedName}</h2>
                <SelectField
                  aria-label="行动方式"
                  value={inherited ? 'inherit' : policy.mode}
                  onValueChange={(value) => {
                    setUndo(undefined);
                    if (value === 'inherit' && pet) removePet(pet.id);
                    else change({ ...policy, mode: value } as Policy);
                  }}
                >
                  {pet && (
                    <SelectOption value="inherit">
                      随默认 · {modes[plan.beasts.common.mode]}
                    </SelectOption>
                  )}
                  {Object.entries(player ? character : beasts).map(
                    ([key, name]) => (
                      <SelectOption key={key} value={key}>
                        {name}
                      </SelectOption>
                    ),
                  )}
                </SelectField>
              </div>
              {subject !== 'common' && (
                <Button
                  variant="secondary"
                  onClick={() => showPermissions(true)}
                >
                  技能权限
                  {Object.values(policy.permissions).filter(
                    (x) => x !== 'allowed',
                  ).length || ''}
                </Button>
              )}
            </div>
            {inherited && (
              <p className="text-ink-secondary text-sm">
                修改后只对这只灵兽生效。
              </p>
            )}
            {subject === 'common' && (
              <p className="text-ink-secondary text-sm">
                适用于没有单独设置的灵兽。
              </p>
            )}
            {stale.map((id, i) => (
              <Button key={id} onClick={() => removePet(id)}>
                移除失效灵兽设置 {i + 1}
              </Button>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3 className="font-semibold">
                规则顺序{' '}
                <span className="text-ink-secondary font-mono text-sm">
                  {policy.rules.length}/{limit}
                </span>
              </h3>
              {!full && (
                <Button variant="primary" onClick={() => edit(fresh())}>
                  ＋ 添加规则
                </Button>
              )}
            </div>
            {full && (
              <p className="text-ink-secondary text-sm">
                已达上限，删除后可再添加。
              </p>
            )}
            {custom ? (
              <>
                <p className="text-ink-secondary text-sm">
                  {policy.rules.length > 1
                    ? '拖动左侧手柄排序，只执行第一条可用规则。'
                    : policy.rules.length
                      ? '规则不可用时，执行下方行动。'
                      : '还没有规则，将直接执行下方行动。'}
                </p>
                {policy.rules.length > 0 && (
                  <AutoRuleOrder
                    rules={policy.rules}
                    ctx={ctx}
                    edit={edit}
                    update={(rules) => change({ ...policy, rules })}
                    duplicate={duplicate}
                    remove={remove}
                    full={full}
                  />
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>都不可用时</span>
                  <SelectField
                    aria-label="都不可用时"
                    value={
                      policy.mode === 'customFirst'
                        ? 'sect'
                        : policy.fallback.type
                    }
                    onValueChange={(type) => {
                      if (type === 'sect') {
                        change({ ...policy, mode: 'customFirst' } as Policy);
                        return;
                      }
                      if (
                        type === 'attack' ||
                        type === 'smart' ||
                        type === 'defend'
                      )
                        change({
                          ...policy,
                          mode: 'custom',
                          fallback:
                            type === policy.fallback.type
                              ? policy.fallback
                              : { type },
                        });
                    }}
                  >
                    {player && (
                      <SelectOption value="sect">宗门智能</SelectOption>
                    )}
                    <SelectOption value="defend">防御</SelectOption>
                    <SelectOption value="attack">普通攻击</SelectOption>
                    <SelectOption value="smart">自动选择</SelectOption>
                  </SelectField>
                </div>
                {policy.mode === 'custom' &&
                  policy.fallback.type === 'attack' && (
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
              </>
            ) : (
              <div className="text-ink-secondary text-sm">
                <p>{modeHelp}</p>
                {!!policy.rules.length && (
                  <Button
                    onClick={() =>
                      change({
                        ...policy,
                        mode: player ? 'customFirst' : 'custom',
                      } as Policy)
                    }
                  >
                    恢复 {policy.rules.length} 条规则
                  </Button>
                )}
              </div>
            )}
            {undo && (
              <div className="flex items-center justify-between">
                <span>已删除第 {undo.i + 1} 条</span>
                <Button
                  disabled={full}
                  onClick={() => {
                    const rules = [...policy.rules];
                    rules.splice(undo.i, 0, undo.rule);
                    change({ ...policy, rules });
                    setUndo(undefined);
                  }}
                >
                  撤销删除
                </Button>
              </div>
            )}
            {!full && (
              <div className="flex flex-wrap items-center gap-x-2">
                <Button variant="secondary" onClick={() => edit(clearPet())}>
                  只打灵兽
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
              </div>
            )}
          </section>
        </div>
        <div className="border-ink/15 mt-3 flex flex-wrap items-center justify-between gap-1 border-t py-2">
          {slots.some((i) => i !== slot && book.slots[i]) && (
            <SelectField
              aria-label="复制其他方案"
              value=""
              onValueChange={(value) => {
                const i = slots.find((x) => String(x) === value);
                if (i === undefined) return;
                if (saved || dirty) {
                  setCopySource(i);
                  ask('copy');
                } else copyFrom(i);
              }}
            >
              <SelectOption value="" disabled>
                复制其他方案
              </SelectOption>
              {slots.map(
                (i) =>
                  i !== slot &&
                  book.slots[i] && (
                    <SelectOption key={i} value={String(i)}>
                      {book.slots[i]?.name}
                    </SelectOption>
                  ),
              )}
            </SelectField>
          )}
          {saved && (
            <Button
              variant="secondary"
              disabled={dirty}
              onClick={() => ask('remove')}
            >
              删除方案
            </Button>
          )}
          {book.activeSlot !== null && (
            <Button variant="secondary" onClick={() => ask('default')}>
              恢复默认
            </Button>
          )}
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
                人物 · {modes[remote.book.slots[slot].character.mode]} · 灵兽 ·{' '}
                {modes[remote.book.slots[slot].beasts.common.mode]}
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

        <div
          data-auto-save=""
          className="bg-paper border-ink/20 sticky bottom-(--game-bottom-offset) z-10 flex flex-wrap items-center justify-between gap-1 border-t py-2"
        >
          <div className="text-ink-secondary min-w-32 flex-1 text-sm wrap-anywhere max-sm:basis-full">
            {error || problems[0] ? (
              <p className="text-crimson" role="alert">
                {error || problems[0]}
              </p>
            ) : dirty ? (
              `保存${saved ? '将替换「' + saved.name + '」' : '当前方案'}，下一场生效`
            ) : book.activeSlot === slot ? (
              `${view.pathName} · 使用中`
            ) : (
              `当前使用${book.activeSlot === null ? '默认打法' : '「' + book.slots[book.activeSlot]?.name + '」'}`
            )}
          </div>
          {dirty && (
            <Button variant="secondary" onClick={() => ask('discard')}>
              撤销修改
            </Button>
          )}
          {(dirty || book.activeSlot !== slot) && (
            <Button
              variant="primary"
              disabled={busy || !!problems.length}
              onClick={() =>
                submit(saved && !dirty ? 'activate' : 'saveAndActivate')
              }
            >
              {busy
                ? '处理中…'
                : saved && !dirty
                  ? '启用'
                  : book.activeSlot === slot
                    ? '保存'
                    : '保存并启用'}
            </Button>
          )}
        </div>
      </fieldset>
      <Drawer.Root
        open={permissions && !leaving}
        onOpenChange={showPermissions}
      >
        <Drawer.Surface
          title={`${selectedName} · 技能权限`}
          footer={
            <Button variant="primary" onClick={() => showPermissions(false)}>
              完成
            </Button>
          }
        >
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
        </Drawer.Surface>
      </Drawer.Root>
      <Drawer.Root
        open={!!editing && !leaving}
        onOpenChange={(open) => {
          if (!open) edit(undefined);
        }}
      >
        <Drawer.Surface
          title={index < 0 ? '新增规则' : `编辑第 ${index + 1} 条`}
          footer={
            <div className="space-y-2">
              {ruleError && (
                <p role="alert" className="text-crimson text-sm">
                  {ruleError}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-end gap-1">
                {index >= 0 && <div className="mr-auto flex">{actions}</div>}
                <Button variant="secondary" onClick={() => edit(undefined)}>
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={!!ruleError}
                  onClick={finish}
                >
                  完成
                </Button>
              </div>
            </div>
          }
        >
          {editing && (
            <>
              <CombatAutoStrategyRuleEditor ctx={ctx} r={editing} set={edit} />
              {!custom && (
                <p className="text-ink-secondary mt-3 text-sm">
                  完成后将按规则出招
                  {policy.rules.length ? '，并恢复已有规则' : ''}。都不可用时
                  {player
                    ? '交给宗门智能'
                    : policy.fallback.type === 'defend'
                      ? '防御'
                      : policy.fallback.type === 'attack'
                        ? '普通攻击'
                        : '自动选择'}
                  。
                </p>
              )}
            </>
          )}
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
                    }}
                  >
                    放弃修改
                  </Button>
                  {leaveSave && (
                    <Button
                      variant="primary"
                      disabled={busy || !!problems.length}
                      onClick={() => submit('saveAndActivate')}
                    >
                      保存并启用
                    </Button>
                  )}
                </>
              ) : (
                <Button variant="primary" disabled={busy} onClick={confirm}>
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
