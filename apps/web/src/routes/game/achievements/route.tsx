import { Button } from '@app/components/design-system/button';
import { Progress } from '@app/components/design-system/progress';
import { Options } from '@app/components/design-system/tabs';
import { achievementCategoryIcon } from '@app/components/feature/achievements/achievementIcons';
import {
  socialRequest,
  useSocialQuery,
} from '@app/components/feature/friends/socialApi';
import { GameLoadingState, GameSceneFrame } from '@app/components/game-shell';
import { GameIcon } from '@app/components/ui/GameIcon';

import { useAuth } from '@app/lib/auth/useAuth';
import { useDesktopLayout } from '@app/lib/hooks/useDesktopLayout';
import { usePlayerSession } from '@app/lib/resources/player';
import type {
  AchievementView,
  ClaimAchievementRewardsResult,
} from '@daoyou/contracts/achievements';
import { ACHIEVEMENT_CATEGORY_IDS } from '@daoyou/game-domain/achievements';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { groupAchievementSeries } from './achievementPresentation';
import { AchievementEntry } from './components/AchievementEntry';

export default function AchievementsPage() {
  const { user } = useAuth();
  const actorId = usePlayerSession().data?.activeCultivator?.id;
  return actorId ? (
    <AchievementsWorkspace key={(user?.id ?? '') + ':' + actorId} />
  ) : (
    <GameSceneFrame>
      <GameLoadingState message="正在读取当前角色……" variant="inline" />
    </GameSceneFrame>
  );
}

function AchievementsWorkspace() {
  const isDesktop = useDesktopLayout();
  const query = useSocialQuery<{ achievements: AchievementView[] }>(
    '/api/achievements',
  );
  const claimInFlight = useRef(false);
  const [claiming, setClaiming] = useState(false);
  const [claimMessage, setClaimMessage] = useState('');
  const [claimError, setClaimError] = useState('');
  const [params, setParams] = useSearchParams();
  const achievements = query.data?.achievements ?? [];
  const series = groupAchievementSeries(achievements);
  const categories = ACHIEVEMENT_CATEGORY_IDS.flatMap((id) => {
    const items = achievements.filter((item) => item.category === id);
    return items.length
      ? [
          {
            id,
            label: items[0].categoryLabel,
            total: items.length,
            unlocked: items.filter((item) => item.unlocked).length,
          },
        ]
      : [];
  });
  const selectedId = params.get('achievement');
  const selected = achievements.find((item) => item.id === selectedId);
  const category =
    categories.find(
      (item) => item.id === (selected?.category ?? params.get('category')),
    ) ?? categories[0];
  const visible = series.filter((item) => item.category === category?.id);
  const unlocked = achievements.filter((item) => item.unlocked).length;

  const claimable = achievements.filter(
    (item) => item.unlocked && !item.rewardClaimedAt,
  );
  const pendingReputation = claimable.reduce(
    (sum, item) => sum + item.reputationReward,
    0,
  );
  async function claim(ids: string[]) {
    if (claimInFlight.current) return;
    claimInFlight.current = true;
    setClaiming(true);
    setClaimMessage('');
    setClaimError('');
    try {
      const response = await socialRequest<{
        data: ClaimAchievementRewardsResult;
      }>('/api/achievements/claim', { achievementIds: ids });
      setClaimMessage(
        response.data.reputationGranted > 0
          ? `已领取 ${response.data.reputationGranted} 点声望`
          : '所选成就奖励已领取',
      );
      await query.reload();
    } catch (error) {
      setClaimError(
        error instanceof Error ? error.message : '领取失败，请重试',
      );
    } finally {
      claimInFlight.current = false;
      setClaiming(false);
    }
  }

  function selectCategory(id: string) {
    setParams({ category: id });
  }

  function toggleAchievement(item: AchievementView) {
    const next = new URLSearchParams({ category: item.category });
    if (selectedId !== item.id) next.set('achievement', item.id);
    setParams(next, { replace: selectedId === item.id });
  }

  return (
    <GameSceneFrame>
      {query.loading && !query.data ? (
        <GameLoadingState message="正在翻阅成就簿……" variant="inline" />
      ) : null}
      {query.error ? (
        <div
          role="alert"
          className="border-crimson/25 space-y-2 border-l-2 pl-4"
        >
          <p className="text-crimson text-sm leading-7">{query.error}</p>
          <Button
            onClick={() => void query.reload()}
            loading={query.loading}
            className="min-h-11"
          >
            重新读取成就
          </Button>
        </div>
      ) : null}
      {query.data ? (
        <>
          <section
            aria-label="成就总览"
            className="border-ink/15 flex items-center gap-4 border-b py-4 sm:gap-5"
          >
            <GameIcon value="🏆" className="text-4xl" />
            <div className="shrink-0">
              <p className="text-ink-secondary text-xs tracking-widest">
                已获成就
              </p>
              <p className="mt-1 flex items-baseline gap-2">
                <span className="text-teal font-mono text-3xl font-semibold tracking-tight">
                  {unlocked}
                </span>
                <span className="text-ink-secondary text-sm">
                  / <span className="font-mono">{achievements.length}</span>
                </span>
              </p>
            </div>
            <Progress
              aria-label="成就收集进度"
              size="thick"
              max={achievements.length || 1}
              value={unlocked}
              className="ml-auto w-24 sm:w-44"
            />
          </section>
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <p className="text-ink-secondary text-sm">
              每项成就奖励仅可领取一次，已获得的成就也可补领。
            </p>
            {claimable.length ? (
              <Button
                variant="primary"
                loading={claiming}
                onClick={() => void claim(claimable.map((item) => item.id))}
              >
                一键领取 <span className="font-mono">{pendingReputation}</span>{' '}
                声望
              </Button>
            ) : (
              <span className="text-ink-secondary text-sm">暂无待领奖励</span>
            )}
          </div>
          {claimMessage ? (
            <p role="status" className="text-teal pb-3 text-sm">
              {claimMessage}
            </p>
          ) : null}
          {claimError ? (
            <p role="alert" className="text-crimson pb-3 text-sm">
              {claimError}
            </p>
          ) : null}
          {categories.length ? (
            <div className="grid min-w-0 gap-6 md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8">
              <Options.Group
                aria-label="成就分类"
                orientation={isDesktop ? 'vertical' : 'horizontal'}
                value={[category.id]}
                onValueChange={([next]) => {
                  if (next) selectCategory(next);
                }}
                className="flex min-w-0 flex-wrap gap-1 md:sticky md:top-4 md:grid md:self-start"
              >
                {categories.map((item) => (
                  <Options.Item
                    key={item.id}
                    value={item.id}
                    aria-controls="achievement-catalogue"
                  >
                    <GameIcon value={achievementCategoryIcon(item.id)} />
                    <span>{item.label}</span>
                    <span className="font-mono text-xs md:ml-auto">
                      <span className="sr-only">已获</span>
                      {item.unlocked}/{item.total}
                    </span>
                  </Options.Item>
                ))}
              </Options.Group>
              <div id="achievement-catalogue" className="min-w-0">
                <div className="mb-5 flex items-baseline gap-3">
                  <h2 className="text-xl font-semibold">{category.label}</h2>
                  <p className="text-ink-secondary text-xs">
                    <span className="font-mono">{visible.length}</span> 个系列
                  </p>
                </div>
                {selectedId && !selected ? (
                  <div
                    role="status"
                    className="text-ink-secondary mb-4 text-sm"
                  >
                    <p>这项成就暂未收录。</p>
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      onClick={() => selectCategory(category.id)}
                    >
                      收起详情
                    </Button>
                  </div>
                ) : null}
                <div className="space-y-7">
                  {visible.map((group) => {
                    const attained = group.items.filter(
                      (item) => item.unlocked,
                    ).length;
                    const next = group.items.find(
                      (item) => !item.unlocked && !item.blockedReason,
                    );
                    return (
                      <section
                        key={group.id}
                        aria-labelledby={'series-' + group.id}
                      >
                        <div className="border-ink/20 flex items-center justify-between gap-3 border-b pb-2">
                          <h3
                            id={'series-' + group.id}
                            className="border-ink/40 border-l-2 pl-2.5 text-base font-semibold"
                          >
                            {group.name}
                          </h3>
                          <p className="text-ink-secondary shrink-0 text-xs">
                            已获{' '}
                            <span className="font-mono">
                              {attained}/{group.items.length}
                            </span>
                          </p>
                        </div>
                        <ul className="divide-ink/8 divide-y">
                          {group.items.map((item) => (
                            <AchievementEntry
                              key={item.id}
                              achievement={item}
                              next={item.id === next?.id}
                              expanded={selectedId === item.id}
                              onToggle={() => toggleAchievement(item)}
                              onRefresh={() => void query.reload()}
                              loading={query.loading}
                              claiming={claiming}
                              onClaim={() => void claim([item.id])}
                            />
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-ink-secondary py-8 text-sm">
              成就簿暂未收录成就。
            </p>
          )}
        </>
      ) : null}
    </GameSceneFrame>
  );
}
