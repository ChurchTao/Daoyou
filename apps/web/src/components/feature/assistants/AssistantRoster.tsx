import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { OptionStrip } from '@app/components/design-system/tabs';
import { GameIcon } from '@app/components/ui/GameIcon';
import { apiFetch } from '@app/lib/api/fetch';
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
  if (!c.available) return '暂不可用';
  return c.owned ? '已解锁' : '本周免费';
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
          <p className="text-ink-secondary">{info.behavior}</p>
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
                <GameIcon className="text-xl" value={s.icon} />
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
                  基础消耗{' '}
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
      {info.biography && (
        <Disclosure>
          <DisclosureSummary>人物小传</DisclosureSummary>
          <p className="mt-2 break-words whitespace-pre-line">
            {info.biography}
          </p>
        </Disclosure>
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
  busy,
}: {
  directory: AssistantDirectory;
  slots: AssistantPreset['slots'];
  swapping: boolean;
  onRemove: (index: number) => void;
  onSelect: (c: Companion) => void;
  busy: boolean;
}) {
  const [scope, setScope] = useState('all');
  const [filter, setFilter] = useState('all');
  const [detail, setDetail] = useState<string>();
  const { characters } = directory;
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
        (scope === 'all' || c.weekly),
    )
    .sort((a, b) => Number(b.available) - Number(a.available));
  const at = candidates.findIndex((c) => c.id === detail);
  const open = (c: Companion) => setDetail(c.id);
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
        label="周免状态"
        value={scope}
        onValueChange={setScope}
        options={[
          { value: 'all', label: '全部' },
          { value: 'weekly', label: '本周免费' },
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
                <StatusLabel tone={c.available ? 'good' : 'neutral'}>
                  {c.available && !c.owned ? '周免' : availability(c)}
                </StatusLabel>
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
          }
        }}
      >
        {person && (
          <Dialog.Surface
            size="wide"
            title={`${person.name} · ${roles[person.role]}`}
            description={availability(person)}
            headerAction={
              at >= 0 && candidates.length > 1 ? (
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
                <DialogDismiss />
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
              </DialogActions>
            }
          >
            <div className="space-y-3 text-sm leading-6">
              <Details key={person.id} person={person} />
            </div>
          </Dialog.Surface>
        )}
      </Dialog.Root>
    </section>
  );
}
