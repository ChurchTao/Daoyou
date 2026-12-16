import { Button } from '@app/components/design-system/button';
import { NumberField } from '@app/components/design-system/number-field';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import {
  AUTO_V2_LIMITS as limits,
  type AutoPredicateV2 as Predicate,
  type AutoScopeV2 as Scope,
  type AutoStatusV2 as Status,
  type AutoTargetV2 as Target,
  type AutoNumberTestV2 as Test,
} from '@daoyou/game-domain/combat/auto';
import {
  categories,
  fields,
  kinds,
  lives,
  low,
  names,
  ops,
  relations,
  seal,
  type Context,
} from './combatAutoStrategyPresentation';
export const grid =
  'grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.5rem),1fr))] items-end gap-2';
export function Pick<K extends string>({
  label,
  value,
  items,
  change,
}: {
  label: string;
  value: K;
  items: Partial<Record<K, string>>;
  change: (k: K) => void;
}) {
  return (
    <SelectField
      label={label}
      value={value}
      onValueChange={(s) => change(s as K)}
      containerClassName="min-w-0"
    >
      {Object.keys(items).map((k) => (
        <SelectOption key={k} value={k}>
          {items[k as K]}
        </SelectOption>
      ))}
      {!Object.hasOwn(items, value) && (
        <SelectOption value={value} disabled>
          已失效，请重选
        </SelectOption>
      )}
    </SelectField>
  );
}
export function Num({
  label,
  n,
  set,
  min = 0,
  max = 1000000000,
}: {
  label: string;
  n: number;
  set: (n: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <NumberField.Root
      value={n}
      min={min}
      max={max}
      onValueChange={(v) => {
        if (v !== null) set(v);
      }}
      className="min-w-0"
    >
      <div className="text-ink-secondary text-sm">{label}</div>
      <NumberField.Group>
        <NumberField.Decrement aria-label={'减少' + label} />
        <NumberField.Input aria-label={label} />
        <NumberField.Increment aria-label={'增加' + label} />
      </NumberField.Group>
    </NumberField.Root>
  );
}
export function Compare({
  v,
  set,
  percent = false,
  min = 0,
}: {
  v: Test;
  set: (t: Test) => void;
  percent?: boolean;
  min?: number;
}) {
  const base = v.op === 'between' ? v.min : v.value;
  const bounds = { min, max: percent ? 100 : undefined };
  return (
    <div className={grid}>
      <Pick
        label="比较"
        value={v.op}
        items={ops}
        change={(op) =>
          set(
            op === 'between'
              ? { op, min: base, max: base }
              : { op, value: base },
          )
        }
      />
      {v.op === 'between' ? (
        <>
          <Num
            label="下限"
            n={v.min}
            {...bounds}
            set={(min) => set({ ...v, min })}
          />
          <Num
            label="上限"
            n={v.max}
            {...bounds}
            set={(max) => set({ ...v, max })}
          />
        </>
      ) : (
        <Num
          label={percent ? '比例 (%)' : '数值'}
          n={base}
          {...bounds}
          set={(value) => set({ ...v, value })}
        />
      )}
    </div>
  );
}
type Source = 'self' | 'owner' | 'ownPet';
export function StatusPick({
  ctx,
  v,
  set,
  source,
  setSource,
}: {
  ctx: Context;
  v: Status;
  set: (v: Status) => void;
  source?: Source;
  setSource: (s?: Source) => void;
}) {
  const list = ctx.catalog.statuses;
  const types: Partial<Record<Status['by'], string>> = {
    category: '通用类别',
    ...(list.length ? { id: '指定状态', kind: '同类状态' } : {}),
  };
  return (
    <div className={grid}>
      <Pick
        label="状态范围"
        value={v.by}
        items={types}
        change={(by) =>
          set(
            by === 'id'
              ? { by, statusId: list[0].id }
              : by === 'kind'
                ? { by, kind: list[0].kind }
                : seal,
          )
        }
      />
      {v.by === 'category' ? (
        <Pick
          label="状态类别"
          value={v.category}
          items={categories}
          change={(category) => set({ ...v, category })}
        />
      ) : v.by === 'id' ? (
        <Pick
          label="状态"
          value={v.statusId}
          items={names(list)}
          change={(statusId) => set({ ...v, statusId })}
        />
      ) : (
        <Pick
          label="同类状态"
          value={v.kind}
          items={Object.fromEntries(list.map((s) => [s.kind, s.name]))}
          change={(kind) => set({ ...v, kind })}
        />
      )}
      <Pick
        label="施加者"
        value={source ?? 'any'}
        items={{
          any: '不限',
          self: '自身',
          ...(ctx.catalog.actor === 'character'
            ? { ownPet: '本宠' }
            : { owner: '主人' }),
        }}
        change={(s) => setSource(s === 'any' ? undefined : s)}
      />
    </div>
  );
}
const threshold: Test = { op: 'gte', value: 1 };
function Filter({
  ctx,
  p,
  set,
  enemy,
}: {
  ctx: Context;
  p: Predicate;
  set: (p: Predicate) => void;
  enemy: boolean;
}) {
  const skills = ctx.catalog.skills.filter((s) => s.changeStatuses);
  const options = { ...fields } as Partial<typeof fields>;
  if (enemy) {
    delete options.hp;
    delete options.mp;
    delete options.healingBlocked;
  }
  if (!skills.length) delete options.eligibleStatuses;
  if (!ctx.resources.length) delete options.resource;
  function init(type: Predicate['type']) {
    switch (type) {
      case 'status':
        return set({ type, status: seal, present: true });
      case 'statusCount':
        return set({ type, status: seal, test: threshold });
      case 'healingBlocked':
        return set({ type, present: true });
      case 'eligibleStatuses':
        return set({ type, skillId: skills[0].id, test: threshold });
      case 'resource':
        return set({ type, resourceId: ctx.resources[0].id, test: threshold });
      default:
        set({ type, test: threshold });
    }
  }
  return (
    <div className="space-y-2">
      <Pick label="判断项" value={p.type} items={options} change={init} />
      {'status' in p && (
        <StatusPick
          ctx={ctx}
          v={p.status}
          source={p.source}
          setSource={(source) => set({ ...p, source })}
          set={(status) =>
            set(
              p.type === 'status'
                ? { ...p, status, iceAmount: undefined }
                : { ...p, status },
            )
          }
        />
      )}
      {p.type === 'resource' && (
        <Pick
          label="资源"
          value={p.resourceId}
          items={names(ctx.resources)}
          change={(resourceId) => set({ ...p, resourceId })}
        />
      )}
      {p.type === 'eligibleStatuses' && (
        <Pick
          label="处理技能"
          value={p.skillId}
          items={names(skills)}
          change={(skillId) => set({ ...p, skillId })}
        />
      )}
      {'test' in p && (
        <Compare
          v={p.test}
          percent={p.type.endsWith('Ratio')}
          set={(test) => set({ ...p, test })}
        />
      )}
      {'present' in p && (
        <Pick
          label="要求"
          value={p.present ? 'yes' : 'no'}
          items={{ yes: '存在', no: '不存在' }}
          change={(v) =>
            set(
              p.type === 'status'
                ? {
                    type: 'status',
                    status: p.status,
                    source: p.source,
                    present: v === 'yes',
                    eligibleFor: p.eligibleFor,
                  }
                : { ...p, present: v === 'yes' },
            )
          }
        />
      )}
      {p.type === 'status' && (
        <>
          {!!skills.length && (
            <Pick
              label="处理资格"
              value={p.eligibleFor ?? '-'}
              items={{ '-': '不限', ...names(skills) }}
              change={(id) =>
                set({ ...p, eligibleFor: id === '-' ? undefined : id })
              }
            />
          )}
          {p.present && (
            <>
              <Pick
                label="持续时间"
                value={
                  p.permanent === undefined
                    ? 'all'
                    : p.permanent
                      ? 'permanent'
                      : 'temporary'
                }
                items={{ all: '不限', permanent: '整场', temporary: '限时' }}
                change={(v) =>
                  set({
                    ...p,
                    permanent: v === 'all' ? undefined : v === 'permanent',
                    remaining: v === 'permanent' ? undefined : p.remaining,
                  })
                }
              />
              {(['stacks', 'remaining', 'iceAmount'] as const).map((k) => {
                if (
                  (k === 'remaining' && p.permanent) ||
                  (k === 'iceAmount' &&
                    !(
                      p.status.by === 'category' && p.status.category === 'ice'
                    ))
                )
                  return null;
                const t = p[k];
                return (
                  <div key={k}>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        set({ ...p, [k]: t ? undefined : threshold })
                      }
                    >
                      {t ? '取消' : '限定'}
                      {
                        {
                          stacks: '层数',
                          remaining: '剩余回合',
                          iceAmount: '冰量',
                        }[k]
                      }
                    </Button>
                    {t && <Compare v={t} set={(v) => set({ ...p, [k]: v })} />}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
}
export function Filters({
  ctx,
  v,
  set,
  side,
  lifeChoices = lives,
  excludeSelf = false,
}: {
  ctx: Context;
  v: Pick<Target, 'scope' | 'where'>;
  set: (v: Pick<Target, 'scope' | 'where'>) => void;
  side?: string;
  lifeChoices?: Partial<typeof lives>;
  excludeSelf?: boolean;
}) {
  const { scope, where } = v;
  const rel: Partial<typeof relations> = { ...relations };
  if (ctx.catalog.actor === 'character') delete rel.owner;
  else delete rel.ownPet;
  if (side === 'enemy')
    for (const k of Object.keys(rel) as Scope['relation'][]) {
      if (k !== 'enemy') delete rel[k];
    }
  if (side === 'ally') delete rel.enemy;
  if (excludeSelf) delete rel.self;
  const life = { ...lifeChoices };
  if (scope.relation === 'enemy') delete life.waiting;
  return (
    <div className="space-y-2">
      <div className={grid}>
        <Pick
          label="范围"
          value={scope.relation}
          items={rel}
          change={(relation) =>
            set({
              scope: {
                relation,
                kind: 'any',
                life:
                  relation === 'enemy' && scope.life === 'waiting'
                    ? 'standing'
                    : scope.life,
              },
              where,
            })
          }
        />
        {!['self', 'owner', 'ownPet'].includes(scope.relation) && (
          <Pick
            label="单位类型"
            value={scope.kind}
            items={kinds}
            change={(kind) => set({ ...v, scope: { ...scope, kind } })}
          />
        )}
        <Pick
          label="生命状态"
          value={scope.life}
          items={life}
          change={(life) => set({ ...v, scope: { ...scope, life } })}
        />
      </div>
      {where.map((p, i) => (
        <div key={i} className="border-ink/15 space-y-1 border-l pl-3">
          <Filter
            ctx={ctx}
            p={p}
            enemy={scope.relation === 'enemy'}
            set={(n) =>
              set({ ...v, where: where.map((x, j) => (j === i ? n : x)) })
            }
          />
          <Button
            variant="secondary"
            onClick={() =>
              set({ ...v, where: where.filter((_, j) => i !== j) })
            }
          >
            移除判断
          </Button>
        </div>
      ))}
      <Button
        disabled={where.length >= limits.predicates}
        onClick={() => set({ ...v, where: [...where, low] })}
      >
        {where.length ? '并且满足' : '添加判断'}
      </Button>
    </div>
  );
}
