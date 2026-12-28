import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { OptionStrip } from '@app/components/design-system/tabs';
import { GameIcon } from '@app/components/ui/GameIcon';
import { apiFetch } from '@app/lib/api/fetch';
import { useCultivatorCurrency } from '@app/lib/resources/player';
import type {
  AssistantDirectory,
  AssistantInfo,
} from '@daoyou/contracts/assistants';
import type { AssistantPreset } from '@daoyou/game-domain/assistants';
import { useEffect, useState } from 'react';
import { describeCost } from '../skills/describeCost';
import { AssistantAvatar } from './AssistantAvatar';
import { roles } from './roles';

export type Companion = AssistantDirectory['characters'][number];
function availability(c: Companion) {
  if (!c.available) return c.price === null ? '暂不可用' : '未结识';
  return c.owned ? '已结识' : '本周免费';
}
const stats = {
  maxHp: '气血',
  maxMp: '法力',
  physicalAtk: '物攻',
  magicAtk: '法攻',
  physicalDef: '物防',
  magicDef: '法防',
  speed: '速度',
  healPower: '治疗强度',
  sealHit: '封印命中',
  sealResist: '封印抵抗',
};
// 首版神通占位图。相同神通在不同道友处使用相同图标。
const icons: Record<string, string> = {
  'assistant.skill.finish': '⚔️',
  'assistant.skill.cut': '🗡️',
  'assistant.skill.wave': '🌊',
  'assistant.skill.drop': '💧',
  'assistant.skill.revive': '🪷',
  'assistant.skill.heal': '🌿',
  'assistant.skill.seal': '📜',
  'assistant.skill.spark': '✨',
  'assistant.skill.break': '🔨',
  'assistant.skill.gust': '🌪️',
  'assistant.skill.shield': '🛡️',
  'assistant.skill.blunt': '🪓',
  'assistant.skill.sweep': '🌙',
  'assistant.skill.storm': '⚡',
  'assistant.skill.spring': '⛲',
  'assistant.skill.disarm': '⛓️',
  'assistant.passive.opening': '🎯',
  'assistant.passive.thrift': '🔮',
  'assistant.passive.breathe': '🍃',
  'assistant.passive.focus': '🧿',
  'assistant.passive.calm': '🕯️',
  'assistant.passive.brace': '🪨',
};
function Details({ person }: { person: Companion }) {
  const { id } = person;
  const [index, setIndex] = useState(0);
  const [info, setInfo] = useState<AssistantInfo>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/api/assistants/${id}`, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: AssistantInfo = await r.json();
        if (!controller.signal.aborted) setInfo(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [id]);
  if (error)
    return (
      <ContentState kind="error">暂时无法查阅神通，请稍后重试。</ContentState>
    );
  if (!info) return <p>正在查阅神通……</p>;
  const skill = info.skills[index];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <AssistantAvatar person={person} large />
        <div>
          <p>{person.identity}</p>
          <p>
            {info.realm}
            {info.realmStage} · <span className="font-mono">{info.level}</span>{' '}
            级
          </p>
          <p className="text-ink-secondary">{person.behavior}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-1">
        {(Object.keys(stats) as (keyof typeof stats)[]).map((k) => (
          <div key={k} className="flex items-baseline justify-between">
            <dt className="text-ink-secondary">{stats[k]}</dt>
            <dd className="font-mono">{info.stats[k] ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {skill && (
        <section className="border-ink/15 space-y-2 border-t pt-3">
          <div className="flex flex-wrap gap-1">
            {info.skills.map((s, i) => (
              <ChoiceButton
                key={s.id}
                className="px-2"
                pressed={i === index}
                onPressedChange={() => setIndex(i)}
                aria-label={`${s.kind === 'passive' ? '被动' : '主动'} · ${s.name}`}
                title={s.name}
              >
                <GameIcon className="text-xl" value={icons[s.id] ?? '✨'} />
              </ChoiceButton>
            ))}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <strong>{skill.name}</strong>
            <span className="text-ink-secondary">
              {skill.kind === 'passive' ? '被动' : '主动'}
            </span>
            {skill.kind === 'active' && (
              <>
                <span className="text-ink-secondary">
                  基础消耗
                  {[
                    describeCost(skill.costMp, '法力'),
                    describeCost(skill.costHp, '气血'),
                  ]
                    .filter(Boolean)
                    .join('，')}
                </span>
                {!!skill.cooldownRounds && (
                  <span>
                    冷却{' '}
                    <span className="font-mono">{skill.cooldownRounds}</span>{' '}
                    回合
                  </span>
                )}
                {!!skill.initialCooldownRounds && (
                  <span>
                    初始冷却{' '}
                    <span className="font-mono">
                      {skill.initialCooldownRounds}
                    </span>{' '}
                    回合
                  </span>
                )}
              </>
            )}
          </div>
          <p>{skill.description}</p>
        </section>
      )}
    </div>
  );
}
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Shanghai',
  hourCycle: 'h23',
});

export function AssistantRoster({
  directory,
  slots,
  swapping,
  onRemove,
  onSelect,
  onPurchase,
  busy,
}: {
  directory: AssistantDirectory;
  slots: AssistantPreset['slots'];
  swapping: boolean;
  onRemove: (index: number) => void;
  onSelect: (c: Companion) => void;
  onPurchase: (c: Companion) => Promise<void>;
  busy: boolean;
}) {
  const [scope, setScope] = useState('all');
  const [filter, setFilter] = useState('all');
  const [detail, setDetail] = useState<string>();
  const [quote, setQuote] = useState<number>();
  const { characters } = directory;
  const currency = useCultivatorCurrency(quote !== undefined);
  const reputation =
    currency.error || currency.isRefreshing
      ? undefined
      : currency.data?.reputation;
  const person = characters.find((c) => c.id === detail);
  const position = (c: Companion) =>
    slots.findIndex(
      (id) =>
        characters.find((other) => other.id === id)?.personId === c.personId,
    );
  const candidates = characters
    .filter(
      (c) =>
        (filter === 'all' || filter === c.role) &&
        (scope === 'all' || (scope === 'weekly' ? c.weekly : c.owned)),
    )
    .sort((a, b) => Number(b.available) - Number(a.available));
  const at = candidates.findIndex((c) => c.id === detail);
  const open = (c: Companion, price?: number) => {
    setDetail(c.id);
    setQuote(price);
  };
  function invite(c: Companion) {
    const action = swapping ? '换上' : '上阵';
    return (
      <Button
        disabled={busy}
        aria-label={`${action}${c.name}`}
        onClick={() => {
          setDetail(undefined);
          onSelect(c);
        }}
      >
        {action}
      </Button>
    );
  }
  return (
    <section
      aria-label="道友名册"
      className="min-w-0 space-y-1 lg:col-start-1 lg:row-start-1 lg:flex lg:min-h-0 lg:flex-col lg:[contain:size]"
    >
      <OptionStrip
        label="结识状态"
        value={scope}
        onValueChange={setScope}
        options={[
          { value: 'all', label: '全部' },
          { value: 'weekly', label: '本周免费' },
          { value: 'owned', label: '已结识' },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SelectField
          size="sm"
          aria-label="职责"
          value={filter}
          onValueChange={setFilter}
        >
          <SelectOption value="all">全部职责</SelectOption>
          {Object.entries(roles).map(([value, label]) => (
            <SelectOption key={value} value={value}>
              {label}
            </SelectOption>
          ))}
        </SelectField>
        {scope === 'weekly' && (
          <span className="text-ink-secondary text-sm">
            <span className="font-mono">
              {dateFormat.format(new Date(directory.expiresAt))}
            </span>{' '}
            换周
          </span>
        )}
      </div>
      <VerticalScroll
        key={scope + filter}
        label="道友列表"
        className="max-h-[55dvh] lg:h-0 lg:max-h-none lg:flex-1"
      >
        <ul className="divide-ink/10 divide-y">
          {candidates.map((c) => (
            <li
              key={c.id}
              className="flex items-center gap-1 py-1 pr-14 sm:pr-2"
            >
              <Button
                variant="icon"
                className="min-w-0 flex-1 justify-start gap-1 px-0 sm:gap-3"
                aria-label={`查看${c.name}`}
                onClick={() => open(c)}
              >
                <AssistantAvatar person={c} />
                <span className="min-w-0 truncate text-left">
                  {c.name}
                  <span className="text-ink-secondary block text-sm">
                    {roles[c.role]}
                  </span>
                </span>
              </Button>
              <span className="text-center">
                {(c.owned || c.weekly || c.price === null) && (
                  <StatusLabel tone={c.available ? 'good' : 'neutral'}>
                    {c.owned || !c.available ? availability(c) : '周免'}
                  </StatusLabel>
                )}
              </span>
              {position(c) >= 0 ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  aria-label={`撤下${c.name}`}
                  onClick={() => onRemove(position(c))}
                >
                  下阵
                </Button>
              ) : c.available ? (
                invite(c)
              ) : c.price !== null ? (
                <Button
                  aria-label={`结识${c.name}`}
                  disabled={busy}
                  onClick={() => open(c, c.price!)}
                >
                  结识
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {!candidates.length && (
          <ContentState kind="no-results">暂无符合条件的道友。</ContentState>
        )}
      </VerticalScroll>
      <Dialog.Root
        open={!!person}
        onOpenChange={(open) => {
          if (!open) {
            setDetail(undefined);
            setQuote(undefined);
          }
        }}
      >
        {person && (
          <Dialog.Surface
            size={quote === undefined ? 'wide' : 'default'}
            title={
              quote === undefined
                ? `${person.name} · ${roles[person.role]}`
                : `永久结识${person.name}`
            }
            description={quote === undefined ? availability(person) : undefined}
            headerAction={
              quote === undefined && at >= 0 && candidates.length > 1 ? (
                <div className="flex">
                  <Button
                    variant="icon"
                    className="size-11"
                    aria-label="上一位"
                    onClick={() =>
                      open(
                        candidates[
                          (at + candidates.length - 1) % candidates.length
                        ],
                      )
                    }
                  >
                    ‹
                  </Button>
                  <Button
                    variant="icon"
                    className="size-11"
                    aria-label="下一位"
                    onClick={() =>
                      open(candidates[(at + 1) % candidates.length])
                    }
                  >
                    ›
                  </Button>
                </div>
              ) : undefined
            }
            footer={
              <DialogActions>
                {quote === undefined ? (
                  <>
                    <DialogDismiss />
                    {person.price !== null && (
                      <Button
                        disabled={busy}
                        onClick={() => setQuote(person.price!)}
                      >
                        结识 · <span className="font-mono">{person.price}</span>{' '}
                        声望
                      </Button>
                    )}
                    {position(person) >= 0 ? (
                      <Button
                        disabled={busy}
                        onClick={() => {
                          setDetail(undefined);
                          onRemove(position(person));
                        }}
                      >
                        下阵
                      </Button>
                    ) : (
                      person.available && invite(person)
                    )}
                  </>
                ) : (
                  <>
                    <Button
                      disabled={busy}
                      variant="secondary"
                      onClick={() => setQuote(undefined)}
                    >
                      返回
                    </Button>
                    {quote === person.price &&
                      reputation !== undefined &&
                      reputation >= quote && (
                        <DialogSubmit
                          action={async () => {
                            try {
                              await onPurchase(person);
                            } catch (error) {
                              await currency.reload();
                              throw error;
                            }
                          }}
                          onComplete={() => {
                            setDetail(undefined);
                            setQuote(undefined);
                          }}
                        >
                          确认结识
                        </DialogSubmit>
                      )}
                  </>
                )}
              </DialogActions>
            }
          >
            <div className="space-y-3 text-sm leading-6">
              {quote === undefined ? (
                person.available || person.price !== null ? (
                  <Details key={person.id} person={person} />
                ) : (
                  <p>道友暂不可用。</p>
                )
              ) : (
                <>
                  {person.weekly && (
                    <p className="text-teal">
                      本周可免费同行，结识后不受轮换影响。
                    </p>
                  )}
                  {currency.error ? (
                    <ContentState
                      kind="error"
                      action={
                        <Button onClick={() => void currency.retry()}>
                          重试
                        </Button>
                      }
                    >
                      暂时无法读取声望。
                    </ContentState>
                  ) : reputation === undefined ? (
                    <p>正在读取声望……</p>
                  ) : (
                    <p>
                      现有声望 <span className="font-mono">{reputation}</span>
                      ，消耗 <span className="font-mono">{quote}</span>，
                      {reputation >= quote ? '结余' : '还差'}{' '}
                      <span className="font-mono">
                        {Math.abs(reputation - quote)}
                      </span>
                      。
                    </p>
                  )}
                  <p className="text-crimson">
                    仅当前修士永久拥有，确认后不可撤销。
                  </p>
                  {quote !== person.price && (
                    <p role="alert">报价已变化，请返回重新查看。</p>
                  )}
                </>
              )}
            </div>
          </Dialog.Surface>
        )}
      </Dialog.Root>
    </section>
  );
}
