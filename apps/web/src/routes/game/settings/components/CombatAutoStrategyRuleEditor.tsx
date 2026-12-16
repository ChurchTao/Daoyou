import { Button } from '@app/components/design-system/button';
import { InputField } from '@app/components/design-system/input';
import {
  AUTO_V2_LIMITS as limits,
  type AutoConditionV2 as Condition,
  type AutoTargetV2 as Target,
} from '@daoyou/game-domain/combat/auto';
import { Compare, Filters, Num, Pick, StatusPick, grid } from './AutoFilters';
import {
  describe,
  kinds,
  low,
  names,
  seal,
  type Context,
  type Rule,
} from './combatAutoStrategyPresentation';
const initial = (): Condition => ({
  type: 'units',
  scope: { relation: 'self', kind: 'any', life: 'standing' },
  where: [low],
  quantifier: 'exists',
});
function Trigger({
  ctx,
  v,
  set,
}: {
  ctx: Context;
  v: Condition;
  set: (v: Condition) => void;
}) {
  const skills = ctx.catalog.skills;
  const id = skills[0]?.id;
  function init(type: Condition['type']) {
    switch (type) {
      case 'units':
        return set(initial());
      case 'round':
        return set({ type, test: { op: 'eq', value: 1 } });
      case 'period':
        return set({ type, start: 1, every: 2 });
      case 'battle':
        return set({ type, mode: 'pve' });
      case 'canSummon':
        return set({ type, expected: true });
      case 'skill':
        return set({ type, skillId: id, test: 'available' });
      case 'reserveMp':
        return set({ type, skillId: id, minimum: 0 });
    }
  }
  const q = v.type === 'units' ? v.quantifier : 'exists';
  const eligible: Record<string, string> = {
    '-': '不限',
    attack: '可普攻',
    protect: '可保护',
  };
  for (const s of skills) {
    eligible['skill:' + s.id] = '可选 · ' + s.name;
    for (const k of ['heal', 'revive', 'changeStatuses'] as const)
      if (s[k])
        eligible[k + ':' + s.id] =
          { heal: '可治疗', revive: '可复活', changeStatuses: '可处理状态' }[
            k
          ] +
          ' · ' +
          s.name;
  }
  return (
    <div className="space-y-2">
      <Pick
        label="触发条件"
        value={v.type}
        items={{
          units: '单位状态与数量',
          round: '回合数',
          period: '周期',
          battle: '战斗类型',
          ...(ctx.catalog.actor === 'character'
            ? { canSummon: '补召资格' }
            : {}),
          ...(id ? { skill: '技能可用性', reserveMp: '施法后留蓝' } : {}),
        }}
        change={init}
      />
      {v.type === 'units' && (
        <>
          <Filters ctx={ctx} v={v} set={(patch) => set({ ...v, ...patch })} />
          <div className={grid}>
            <Pick
              label="符合条件的单位"
              value={typeof q === 'string' ? q : 'count'}
              items={{
                exists: '存在',
                none: '不存在',
                all: '全部符合',
                count: '按数量',
              }}
              change={(x) =>
                set({
                  ...v,
                  quantifier:
                    x === 'count' ? { count: { op: 'gte', value: 1 } } : x,
                })
              }
            />
            <Pick
              label="行动资格"
              value={
                v.eligible
                  ? v.eligible.type +
                    ('skillId' in v.eligible ? ':' + v.eligible.skillId : '')
                  : '-'
              }
              items={eligible}
              change={(s) => {
                const [type, ...rest] = s.split(':');
                set({
                  ...v,
                  eligible:
                    s === '-'
                      ? undefined
                      : type === 'attack' || type === 'protect'
                        ? { type }
                        : {
                            type: type as
                              'skill' | 'heal' | 'revive' | 'changeStatuses',
                            skillId: rest.join(':'),
                          },
                });
              }}
            />
          </div>
          {typeof q !== 'string' && (
            <Compare
              v={q.count}
              set={(count) => set({ ...v, quantifier: { count } })}
            />
          )}
        </>
      )}
      {v.type === 'round' && (
        <Compare v={v.test} min={1} set={(test) => set({ ...v, test })} />
      )}
      {v.type === 'period' && (
        <div className={grid}>
          <Num
            label="起始回合"
            min={1}
            n={v.start}
            set={(start) => set({ ...v, start })}
          />
          <Num
            label="每隔几轮"
            min={1}
            n={v.every}
            set={(every) => set({ ...v, every })}
          />
        </div>
      )}
      {v.type === 'battle' && (
        <Pick
          label="战斗"
          value={v.mode}
          items={{ pve: '历练（PVE）', pvp: '对战（PVP）' }}
          change={(mode) => set({ ...v, mode })}
        />
      )}
      {v.type === 'canSummon' && (
        <Pick
          label="后备灵兽"
          value={v.expected ? 'yes' : 'no'}
          items={{ yes: '可补召', no: '不可补召' }}
          change={(s) => set({ ...v, expected: s === 'yes' })}
        />
      )}
      {'skillId' in v && (
        <Pick
          label="技能"
          value={v.skillId}
          items={names(skills)}
          change={(skillId) => set({ ...v, skillId })}
        />
      )}
      {v.type === 'skill' && (
        <Pick
          label="要求"
          value={v.test}
          items={{
            available: '可用',
            unavailable: '不可用',
            hasTarget: '有目标',
          }}
          change={(test) => set({ ...v, test })}
        />
      )}
      {v.type === 'reserveMp' && (
        <>
          <Pick
            label="再预留一招"
            value={v.afterSkillId ?? '-'}
            items={{ '-': '无需预留', ...names(skills) }}
            change={(s) =>
              set({ ...v, afterSkillId: s === '-' ? undefined : s })
            }
          />
          <Num
            label="至少剩余法力"
            n={v.minimum}
            set={(minimum) => set({ ...v, minimum })}
          />
        </>
      )}
    </div>
  );
}
type Priority = Target['order'][number];
function PriorityField({
  ctx,
  p,
  set,
  used,
}: {
  ctx: Context;
  p: Priority;
  set: (p: Priority) => void;
  used: Priority['key'][];
}) {
  const skills = ctx.catalog.skills.filter((s) => s.changeStatuses);
  const keys: Partial<Record<Priority['key'], string>> = {
    kindFirst: '单位类型优先',
    hpRatio: '气血比例',
    mpRatio: '法力比例',
    relationFirst: '关系优先',
    statusFirst: '状态优先',
    expiresFirst: '即将到期优先',
    smart: '智能估分',
    ...(skills.length ? { eligibleStatuses: '可处理状态最多' } : {}),
  };
  for (const key of used) delete keys[key];
  function init(key: Priority['key']) {
    switch (key) {
      case 'hpRatio':
      case 'mpRatio':
        return set({ key, direction: 'asc' });
      case 'kindFirst':
        return set({ key, kind: 'pet' });
      case 'relationFirst':
        return set({
          key,
          relation: ctx.catalog.actor === 'character' ? 'self' : 'owner',
        });
      case 'statusFirst':
        return set({ key, status: seal, present: true });
      case 'expiresFirst':
        return set({ key, status: seal });
      case 'eligibleStatuses':
        return set({ key, skillId: skills[0].id });
      case 'smart':
        return set({ key });
    }
  }
  return (
    <div className="space-y-2">
      <div className={grid}>
        <Pick label="排序依据" value={p.key} items={keys} change={init} />
        {'direction' in p && (
          <Pick
            label="顺序"
            value={p.direction}
            items={{ asc: '从低到高', desc: '从高到低' }}
            change={(direction) => set({ ...p, direction })}
          />
        )}
        {p.key === 'kindFirst' && (
          <Pick
            label="优先选择"
            value={p.kind}
            items={{ pet: kinds.pet, player: kinds.player, npc: kinds.npc }}
            change={(kind) => set({ ...p, kind })}
          />
        )}
        {p.key === 'relationFirst' && (
          <Pick
            label="优先选择"
            value={p.relation}
            items={{
              self: '自身',
              otherAlly: '其他友方',
              ...(ctx.catalog.actor === 'character'
                ? { ownPet: '本宠' }
                : { owner: '主人' }),
            }}
            change={(relation) => set({ ...p, relation })}
          />
        )}
        {p.key === 'eligibleStatuses' && (
          <Pick
            label="技能"
            value={p.skillId}
            items={names(skills)}
            change={(skillId) => set({ ...p, skillId })}
          />
        )}
        {p.key === 'statusFirst' && (
          <Pick
            label="优先选择"
            value={p.present ? 'yes' : 'no'}
            items={{ yes: '有此状态', no: '无此状态' }}
            change={(x) => set({ ...p, present: x === 'yes' })}
          />
        )}
      </div>
      {'status' in p && (
        <StatusPick
          ctx={ctx}
          v={p.status}
          set={(status) => set({ ...p, status })}
          source={p.source}
          setSource={(source) => set({ ...p, source })}
        />
      )}
    </div>
  );
}
export function TargetEditor({
  ctx,
  a,
  v,
  set,
}: {
  ctx: Context;
  a: Rule['action'];
  v?: Target;
  set: (v?: Target) => void;
}) {
  const skill =
    a.type === 'skill'
      ? ctx.catalog.skills.find((s) => s.id === a.skillId)
      : undefined;
  if (a.type === 'defend' || a.type === 'summonNext') return null;
  if (
    (a.type === 'category' && a.category !== 'spell') ||
    (skill && !skill.manual)
  )
    return (
      <p className="text-ink-secondary text-sm">
        由技能自动选择目标，无法指定首目标。
      </p>
    );
  const side = skill?.side ?? (a.type === 'protect' ? 'ally' : 'enemy');
  const defaults: Target = {
    scope: {
      relation:
        side === 'enemy' ? 'enemy' : skill?.ownedPet ? 'ownPet' : 'ally',
      kind: 'any',
      life:
        skill && !skill.standing
          ? skill.downed
            ? 'downed'
            : 'dead'
          : 'standing',
    },
    where: [],
    order: [],
  };
  const lifeChoices = {
    ...(!skill || skill.standing ? { standing: '存活' } : {}),
    ...(skill?.downed ? { downed: '倒地' } : {}),
    ...(skill?.dead ? { dead: '死亡' } : {}),
    ...(skill?.downed || skill?.dead
      ? { waiting: '等待复生', onField: '全部在场' }
      : {}),
  };
  return (
    <div className="space-y-2">
      <Pick
        label="目标选择"
        value={v ? 'filter' : 'auto'}
        items={{ auto: '智能选择', filter: '指定范围与排序' }}
        change={(s) => set(s === 'auto' ? undefined : defaults)}
      />
      {skill?.mode === 'fill' && (
        <p className="text-ink-secondary text-sm">
          最多指定 {skill.maxSelected ?? 1} 个目标，其余由技能补齐。
        </p>
      )}
      {v && (
        <>
          <p className="text-ink-secondary text-sm">
            范围内无目标时跳过本条。
            {side === 'enemy' &&
              '只想优先打宠，可保留全部单位，在排序中选灵兽优先。'}
          </p>
          <Filters
            ctx={ctx}
            v={v}
            side={side}
            lifeChoices={lifeChoices}
            excludeSelf={a.type === 'protect' || skill?.excludeSelf}
            set={(patch) => set({ ...v, ...patch })}
          />
          {v.order.map((p, i) => (
            <div key={i} className="border-ink/15 border-t pt-2">
              <div className="flex items-center justify-between">
                <span>{i === 0 ? '优先' : `并列时第 ${i + 1} 顺位`}</span>
                <Button
                  variant="secondary"
                  onClick={() =>
                    set({ ...v, order: v.order.filter((_, j) => i !== j) })
                  }
                >
                  移除排序
                </Button>
              </div>
              <PriorityField
                ctx={ctx}
                p={p}
                used={v.order.filter((_, j) => i !== j).map((x) => x.key)}
                set={(n) =>
                  set({ ...v, order: v.order.map((x, j) => (i === j ? n : x)) })
                }
              />
            </div>
          ))}
          {v.order.length < limits.priorities && (
            <Button
              onClick={() => {
                const choices: Priority[] = [
                  { key: 'kindFirst', kind: 'pet' },
                  { key: 'hpRatio', direction: 'asc' },
                  { key: 'smart' },
                ];
                set({
                  ...v,
                  order: [
                    ...v.order,
                    choices.find((x) => !v.order.some((y) => y.key === x.key))!,
                  ],
                });
              }}
            >
              添加排序
            </Button>
          )}
        </>
      )}
    </div>
  );
}
export function CombatAutoStrategyRuleEditor({
  ctx,
  r,
  set,
}: {
  ctx: Context;
  r: Rule;
  set: (v: Rule) => void;
}) {
  const player = ctx.catalog.actor === 'character';
  const groups = 'any' in r.when ? r.when.any : [];
  const actions: Record<string, string> = {
    attack: '普通攻击',
    defend: '防御',
    protect: '保护',
    ...(player
      ? { summonNext: '补召下一只' }
      : { spell: '攻击法术', active: '主动技能', support: '辅助技能' }),
    ...Object.fromEntries(
      ctx.catalog.skills.map((s) => ['id:' + s.id, s.name]),
    ),
  };
  function action(k: string): Rule['action'] {
    if (k.startsWith('id:')) return { type: 'skill', skillId: k.slice(3) };
    if (k === 'spell' || k === 'active' || k === 'support')
      return { type: 'category', category: k };
    return { type: k as 'attack' | 'defend' | 'protect' | 'summonNext' };
  }
  function update(any: typeof groups) {
    set({ ...r, when: any.length ? { any } : { always: true } });
  }
  return (
    <div className="text-ink space-y-4">
      <InputField
        label="规则名称（可选）"
        value={r.title ?? ''}
        maxLength={20}
        onChange={(e) => set({ ...r, title: e.target.value || undefined })}
      />
      <section className="space-y-2">
        <h4 className="font-semibold">
          何时执行{!groups.length ? ' · 始终' : ''}
        </h4>
        {groups.map(({ all }, i) => {
          function replace(next: Condition[]) {
            update(
              groups
                .map((x, j) => (i === j ? { all: next } : x))
                .filter((g) => g.all.length),
            );
          }
          return (
            <div key={i} className="border-ink/20 space-y-3 border-l-2 pl-3">
              {i > 0 && <strong className="text-crimson">或者</strong>}
              {all.map((v, j) => (
                <div key={j}>
                  <Trigger
                    ctx={ctx}
                    v={v}
                    set={(n) => replace(all.map((x, k) => (k === j ? n : x)))}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => replace(all.filter((_, k) => j !== k))}
                  >
                    移除条件
                  </Button>
                </div>
              ))}
              {all.length < limits.conditions && (
                <Button onClick={() => replace([...all, initial()])}>
                  且满足
                </Button>
              )}
            </div>
          );
        })}
        {groups.length < limits.groups && (
          <Button onClick={() => update([...groups, { all: [initial()] }])}>
            {groups.length ? '或者满足另一组' : '添加条件'}
          </Button>
        )}
      </section>
      <section className="border-ink/15 space-y-3 border-t pt-3">
        <Pick
          label="执行行动"
          value={
            r.action.type === 'skill'
              ? 'id:' + r.action.skillId
              : r.action.type === 'category'
                ? r.action.category
                : r.action.type
          }
          items={actions}
          change={(k) => set({ ...r, action: action(k), target: undefined })}
        />
        <TargetEditor
          ctx={ctx}
          a={r.action}
          v={r.target}
          set={(target) => set({ ...r, target })}
        />
      </section>
      <p className="text-teal border-ink/15 border-t pt-3 text-sm leading-6">
        {describe(r, ctx.catalog)}
      </p>
    </div>
  );
}
