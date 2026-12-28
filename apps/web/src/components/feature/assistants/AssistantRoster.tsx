import { StatusLabel } from '@app/components/design-system/badge';
import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { InfoPopover } from '@app/components/design-system/popover';
import {
  HorizontalScroll,
  VerticalScroll,
} from '@app/components/design-system/scroll-area';
import { GameIcon } from '@app/components/ui/GameIcon';
import { apiFetch } from '@app/lib/api/fetch';
import { cn } from '@app/lib/cn';
import type {
  AssistantDirectory,
  AssistantInfo,
} from '@daoyou/contracts/assistants';
import {
  ASSISTANT_ROLES,
  type AssistantPreset,
} from '@daoyou/game-domain/assistants';
import { useEffect, useState } from 'react';
import { describeCost } from '../skills/describeCost';
import { AssistantAvatar } from './AssistantAvatar';
import { combatProfiles } from './combatProfiles';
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
  const profile = combatProfiles[id];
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
  return (
    <div className="space-y-3 text-sm leading-5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 sm:gap-5">
        <AssistantAvatar person={person} large />
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-baseline gap-x-3">
            <span className="font-heading text-[1.375rem] leading-[1.35]">
              {person.name}
            </span>
            <span className="text-ink-secondary whitespace-nowrap">
              {info.realm}
              {info.realmStage} ·{' '}
              <span className="font-mono">{info.level}</span> 级
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3">
            <span className="text-ink-secondary inline-flex items-center gap-1">
              <GameIcon value={roleIcons[person.role]} className="size-5" />
              {roles[person.role]}型
            </span>
            {profile && (
              <strong className="text-crimson font-medium">
                {profile.specialty}
              </strong>
            )}
          </div>
          {profile && <p className="mt-1">{profile.summary}</p>}
          <div className="flex flex-wrap items-center gap-x-3">
            {info.biography && (
              <InfoPopover
                label="人物小传"
                title={person.name + ' · 人物小传'}
                trigger={
                  <Button
                    variant="secondary"
                    className="min-h-11 px-0 text-sm tracking-normal"
                  >
                    人物小传
                  </Button>
                }
              >
                <p className="whitespace-pre-line">{info.biography}</p>
              </InfoPopover>
            )}
            <InfoPopover
              label="出招策略"
              title={person.name + ' · 出招策略'}
              trigger={
                <Button
                  variant="secondary"
                  className="min-h-11 px-0 text-sm tracking-normal"
                >
                  出招策略
                </Button>
              }
            >
              <p>{info.behavior}</p>
            </InfoPopover>
          </div>
        </div>
      </div>
      <div className="border-ink/15 grid gap-3 border-t pt-3 sm:grid-cols-2 sm:items-center sm:gap-5">
        <dl
          aria-label="属性"
          className="grid grid-cols-2 gap-x-5 gap-y-1 sm:gap-y-2"
        >
          {(Object.keys(stats) as (keyof typeof stats)[]).map((k) => (
            <div key={k} className="flex items-baseline justify-between">
              <dt className="text-ink-secondary">{stats[k]}</dt>
              <dd className="font-mono font-semibold tracking-tight">
                {info.stats[k] ?? '—'}
              </dd>
            </div>
          ))}
        </dl>
        <section
          aria-label="神通"
          className="border-ink/15 grid gap-2 max-sm:border-t max-sm:pt-3 sm:border-l sm:pl-4"
        >
          {(['active', 'passive'] as const).map((kind) => (
            <div
              key={kind}
              className="grid grid-cols-[2rem_repeat(3,minmax(0,4.5rem))] items-center gap-1.5"
            >
              <span className="text-ink-secondary">
                {kind === 'active' ? '主动' : '被动'}
              </span>
              {info.skills
                .filter((skill) => skill.kind === kind)
                .map((skill) => (
                  <AssistantSkillTile key={skill.id} skill={skill} />
                ))}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
function AssistantSkillTile({
  skill,
}: {
  skill: AssistantInfo['skills'][number];
}) {
  const cost = [
    describeCost(skill.costMp, '法力'),
    describeCost(skill.costHp, '气血'),
  ]
    .filter(Boolean)
    .join('，');
  return (
    <InfoPopover
      label={`查看${skill.name}说明`}
      title={`${skill.name} · ${skill.kind === 'active' ? '主动' : '被动'}`}
      trigger={
        <Button
          variant="icon"
          className="border-ink/20 bg-bgpaper text-ink hover:border-ink/40 data-popup-open:border-crimson data-popup-open:text-crimson focus-visible:outline-teal [container-type:inline-size] flex aspect-square w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xs border p-0 tracking-normal whitespace-normal transition-colors"
        >
          <GameIcon
            value={skill.icon}
            className={
              skill.name.length > 5
                ? 'text-[min(30px,44cqw)] leading-none'
                : 'text-[min(36px,52cqw)] leading-none'
            }
          />
          <span className="max-w-full px-1 text-center text-xs leading-[1.15] text-balance">
            {skill.name}
          </span>
        </Button>
      }
    >
      {skill.kind === 'active' && (
        <div className="text-ink-secondary flex flex-wrap gap-x-3">
          {cost && <span>基础消耗 {cost}</span>}
          {!!skill.cooldownRounds && (
            <span>
              冷却 <span className="font-mono">{skill.cooldownRounds}</span>{' '}
              回合
            </span>
          )}
          {!!skill.initialCooldownRounds && (
            <span>
              初始冷却{' '}
              <span className="font-mono">{skill.initialCooldownRounds}</span>{' '}
              回合
            </span>
          )}
        </div>
      )}
      <p className="whitespace-pre-line">{skill.description}</p>
    </InfoPopover>
  );
}

const roleIcons = {
  physical: 'icon:invasion-assault',
  magical: 'icon:invasion-focus',
  healer: 'icon:invasion-healing',
  control: 'icon:invasion-guard',
  support: 'icon:invasion-haste',
  defender: 'icon:invasion-shield',
};
export function AssistantRoster({
  directory,
  slots,
  onRemove,
  onSelect,
  busy,
}: {
  directory: AssistantDirectory;
  slots: AssistantPreset['slots'];
  onRemove: (index: number) => void;
  onSelect: (c: Companion) => void;
  busy: boolean;
}) {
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
    .filter((c) => filter === 'all' || filter === c.role)
    .sort((a, b) => Number(b.available) - Number(a.available));
  const open = (c: Companion) => setDetail(c.id);
  function toggle(c: Companion) {
    const current = position(c);
    if (current >= 0) onRemove(current);
    else if (c.available) onSelect(c);
    else open(c);
  }
  return (
    <section
      aria-label="道友名册"
      className="flex min-h-0 min-w-0 flex-1 flex-col md:col-start-1 md:row-start-1 md:[contain:size]"
    >
      <VerticalScroll key={filter} label="道友列表" className="flex-1">
        <ul className="space-y-1.5 pr-1">
          {candidates.map((c) => {
            const selected = position(c) >= 0;
            return (
              <li
                key={c.id}
                className={cn(
                  'flex items-center border',
                  selected
                    ? 'border-crimson/60 bg-crimson/5'
                    : 'border-ink/15 hover:border-ink/40',
                )}
              >
                <Button
                  variant="icon"
                  disabled={busy}
                  aria-label={`${selected ? '撤下' : c.available ? '上阵' : '查看'}${c.name}`}
                  aria-pressed={selected}
                  className="min-w-0 flex-1 justify-start gap-2 px-1.5 py-1.5 text-left tracking-normal md:gap-3"
                  onClick={() => toggle(c)}
                >
                  <span className="border-ink/20 relative flex shrink-0 border">
                    <AssistantAvatar person={c} />
                    {selected && (
                      <span className="bg-crimson text-paper absolute -top-1 -left-1 px-1 text-xs leading-5">
                        战
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col lg:flex-row lg:items-center lg:gap-3">
                    <strong className="truncate">{c.name}</strong>
                    <span className="text-ink-secondary flex shrink-0 items-center gap-1 text-sm lg:mr-4 lg:ml-auto">
                      <GameIcon value={roleIcons[c.role]} className="size-5" />
                      {roles[c.role]}型
                    </span>
                  </span>
                  <StatusLabel
                    tone={c.weekly ? 'good' : c.owned ? 'info' : 'neutral'}
                    className={cn('shrink-0 px-1', c.weekly && 'bg-teal/10')}
                  >
                    {c.weekly ? '本周免费' : availability(c)}
                  </StatusLabel>
                </Button>
                <Button
                  variant="icon"
                  aria-label={`查看${c.name}详情`}
                  className="text-ink-secondary size-11 shrink-0"
                  onClick={() => open(c)}
                >
                  详情
                </Button>
              </li>
            );
          })}
        </ul>
        {!candidates.length && (
          <ContentState kind="no-results">暂无符合条件的道友。</ContentState>
        )}
      </VerticalScroll>
      <nav
        aria-label="道友职责"
        className="border-ink/15 mt-1 shrink-0 border-t pt-1"
      >
        <HorizontalScroll ariaLabel="职责分类" contentClassName="gap-1">
          <ChoiceButton
            pressed={filter === 'all'}
            onClick={() => setFilter('all')}
            className="min-w-11 flex-1 px-1"
          >
            全部
          </ChoiceButton>
          {ASSISTANT_ROLES.map((value) => (
            <ChoiceButton
              key={value}
              pressed={filter === value}
              onClick={() => setFilter(value)}
              aria-label={roles[value]}
              className="flex min-w-11 flex-1 flex-col items-center justify-center gap-0.5 p-0"
            >
              <GameIcon value={roleIcons[value]} className="size-6" />
              <span className="text-xs">{roles[value]}</span>
            </ChoiceButton>
          ))}
        </HorizontalScroll>
      </nav>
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
            title={<span className="sr-only">{person.name}</span>}
            footer={
              <DialogActions>
                <DialogDismiss />
                {(person.available || position(person) >= 0) && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      setDetail(undefined);
                      toggle(person);
                    }}
                  >
                    {position(person) >= 0 ? '下阵' : '上阵'}
                  </Button>
                )}
              </DialogActions>
            }
          >
            <Details key={person.id} person={person} />
          </Dialog.Surface>
        )}
      </Dialog.Root>
    </section>
  );
}
