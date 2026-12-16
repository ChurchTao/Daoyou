import { Button } from '@app/components/design-system/button';
import { Input } from '@app/components/design-system/input';
import {
  HorizontalScroll,
  VerticalScroll,
} from '@app/components/design-system/scroll-area';
import { Tabs } from '@app/components/design-system/tabs';
import { BeastIcon } from '@app/components/feature/beasts/BeastIcon';
import { CultivatorAvatar } from '@app/components/feature/cultivator/CultivatorAvatar';
import { GameIcon } from '@app/components/ui/GameIcon';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import type {
  AutoPlanV2,
  AutoStrategySlotIndex as Slot,
} from '@daoyou/game-domain/combat/auto';
import { useState } from 'react';
import { modes, type View } from './combatAutoStrategyPresentation';

export function PlanTabs({
  view,
  slot,
  drafts,
  select,
  rename,
}: {
  view: View;
  slot: Slot;
  drafts: Partial<Record<Slot, AutoPlanV2>>;
  select: (slot: Slot) => void;
  rename: (name: string) => void;
}) {
  const [before, setBefore] = useState<string>();
  return (
    <div
      className="border-ink/15 grid grid-cols-3 gap-1 border-b pb-2"
      role="group"
      aria-label="战术方案"
    >
      {([0, 1, 2] as const).map((i) => {
        const active = view.book.activeSlot === i;
        const name = (drafts[i] ?? view.book.slots[i])?.name;
        const selected = i === slot;
        const status = (
          <span className="flex flex-wrap justify-center gap-x-1 text-xs">
            {active && <span className="text-teal">使用中</span>}
            {drafts[i] && <span className="text-crimson">未保存</span>}
          </span>
        );
        if (!selected)
          return (
            <Button
              key={i}
              variant="icon"
              className="min-h-12 min-w-0 flex-col"
              aria-label={name === undefined ? `新建方案${i + 1}` : undefined}
              onClick={() => select(i)}
            >
              <span className="max-w-full truncate" title={name}>
                {name || (name === undefined ? '+ 新方案' : '未命名')}
              </span>
              {status}
            </Button>
          );
        const title = name ?? ['战术一', '战术二', '战术三'][i];
        return (
          <div
            key={i}
            className="bg-crimson/5 text-crimson flex min-h-12 min-w-0 flex-col justify-center text-center"
            aria-current="true"
          >
            {before === undefined ? (
              <Button
                variant="icon"
                className="min-w-0 gap-1 px-1 font-semibold"
                title="点击改名"
                aria-label={`修改方案名 ${title}`}
                onClick={() => setBefore(title)}
              >
                <span className="truncate">{title || '未命名'}</span>
                <GameIcon value="icon:rename" monochrome />
              </Button>
            ) : (
              <Input
                aria-label="方案名称"
                autoFocus
                maxLength={20}
                value={title}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => rename(e.target.value)}
                onBlur={() => setBefore(undefined)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') rename(before);
                  if (e.key === 'Escape' || e.key === 'Enter')
                    setBefore(undefined);
                }}
              />
            )}
            {status}
          </div>
        );
      })}
    </div>
  );
}

export function ActorList({
  view,
  plan,
  subject,
  choose,
  wide,
}: {
  view: View;
  plan: AutoPlanV2;
  subject: string;
  choose: (id: string) => void;
  wide: boolean;
}) {
  const actor = useCultivatorIdentity().data?.cultivator;
  const beasts = [...view.beasts].sort(
    (a, b) => Number(b.lead) - Number(a.lead),
  );
  const list = (
    <Tabs.Root
      value={subject}
      orientation={wide ? 'vertical' : 'horizontal'}
      onValueChange={(value) => choose(String(value))}
    >
      <Tabs.List
        aria-label="出手单位"
        className={wide ? 'flex flex-col gap-1' : 'flex w-max gap-1'}
      >
        <Tabs.Tab value="character">
          {actor && (
            <CultivatorAvatar {...actor} decorative className="size-8" />
          )}
          <span>
            人物
            {wide && (
              <small className="text-ink-secondary block">
                {modes[plan.character.mode]}
              </small>
            )}
          </span>
        </Tabs.Tab>
        <Tabs.Tab value="common">
          <span>
            灵兽默认
            {wide && (
              <small className="text-ink-secondary block">
                {modes[plan.beasts.common.mode]}
              </small>
            )}
          </span>
        </Tabs.Tab>
        {beasts.map((b) => {
          const own = plan.beasts.byInstance[b.id];
          const same = beasts.some(
            (other) =>
              other.id !== b.id &&
              other.name === b.name &&
              other.level === b.level,
          );
          return (
            <Tabs.Tab value={b.id} key={b.id}>
              <BeastIcon
                speciesId={b.speciesId}
                isMutant={b.isMutant}
                className="text-3xl"
              />
              <span className="min-w-0 wrap-anywhere">
                {b.name}
                {same && ` #${b.id.slice(-4)}`}
                <small className="text-ink-secondary block">
                  <span className="font-mono">{b.level}</span>级 ·{' '}
                  {b.lead ? '首发' : b.carried ? '后备' : '未携带'}
                  {wide && (
                    <span className="block">
                      {own ? modes[own.mode] : '随默认'}
                    </span>
                  )}
                </small>
              </span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
    </Tabs.Root>
  );
  return wide ? (
    <VerticalScroll label="出手单位列表" className="max-h-[54dvh]">
      {list}
    </VerticalScroll>
  ) : (
    <HorizontalScroll ariaLabel="出手单位列表">{list}</HorizontalScroll>
  );
}
