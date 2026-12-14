import { Drawer } from '@app/components/design-system/drawer';
import { Button } from '@app/components/design-system/button';
import { WeeklyActivityHeader } from '@app/components/feature/weekly-activity/WeeklyActivity';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';

import { useStory } from '@app/lib/story/useStory';
import { CONTEST_NODE_ID } from '@daoyou/game-domain/alchemy/contest';
import { storyGateOpen } from '@daoyou/game-domain/story/gates';
import { useState } from 'react';
import './contest.css';
import { ContestLobby, ContestRewards } from './ContestLobby';
import { ContestScoringRules } from './ContestModal';
import { ContestWorkbench } from './ContestWorkbench';
import { useContestSession } from './useContestSession';

const rankHref = '/game/rankings?tab=alchemy';
const mapHref = `/game/map-v2?nodeId=${CONTEST_NODE_ID}`;

export default function AlchemyContestPage() {
  const { story, loading: storyLoading } = useStory();
  const { status, now, pending, error, refresh, send } = useContestSession();
  const session = status?.session;
  const seconds = session
    ? Math.max(0, Math.ceil((Date.parse(session.deadline) - now) / 1000))
    : 0;
  const [rulesOpen, setRulesOpen] = useState(false);
  const rulesTitle = session ? '评分规则' : '规则与奖励';
  return (
    <div className="contest-page">
      <WeeklyActivityHeader
        title="炼丹大会"
        place="丹塔"
        mapHref={mapHref}
        onRules={() => setRulesOpen(true)}
        rulesLabel={rulesTitle}
        disabled={!!pending}
      />
      {error && (
        <div className="contest-width contest-error" role="status">
          <span>{error}</span>
          <Button variant="secondary" onClick={() => void refresh(true)}>
            刷新赛况
          </Button>
        </div>
      )}
      {!status ? (
        <div className="contest-loading">
          {!error && (
            <GameLoadingState message="正在读取赛况…" variant="scene" />
          )}
        </div>
      ) : session ? (
        <ContestWorkbench
          key={`${status.week}:${session.deadline}`}
          week={status.week}
          session={session}
          rankHref={
            now >= Date.parse(status.closesAt)
              ? `${rankHref}&period=previous`
              : rankHref
          }
          seconds={seconds}
          settled={status.phase === 'settled'}
          pending={pending}
          error={error}
          brew={(command) => send('brew', command)}
          finish={() => send('finish', { week: status.week })}
        />
      ) : (
        <ContestLobby
          status={status}
          now={now}
          rankHref={rankHref}
          unlocked={
            storyLoading ? null : storyGateOpen(story?.unlocked, 'alchemy')
          }
          pending={pending === 'start'}
          start={() => void send('start', { week: status.week })}
        />
      )}
      <Drawer.Root
        open={rulesOpen}
        onOpenChange={(open) => {
          if (!open) (() => setRulesOpen(false))();
        }}
      >
        <Drawer.Surface title={rulesTitle} size="md">
          <ContestScoringRules />
          {!session && <ContestRewards />}
        </Drawer.Surface>
      </Drawer.Root>
    </div>
  );
}
