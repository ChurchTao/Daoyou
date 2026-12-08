import { Button } from '@app/components/design-system/button';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import { Progress } from '@app/components/design-system/progress';
import { RewardItemGrid } from '@app/components/feature/items/RewardItemGrid';

import type {
  InvasionCommand,
  InvasionPreviousWave,
  InvasionStatus,
} from '@daoyou/contracts/invasion';
import {
  INVASION_REST_MS,
  invasionWaveName,
} from '@daoyou/game-rules/invasion';
import { InvasionPreparation } from './InvasionPreparation';
import { invasionClock } from './request';

type Team = NonNullable<InvasionStatus['team']>;
type Send = (input: InvasionCommand) => Promise<boolean>;
const rewardNumber = new Intl.NumberFormat('zh-CN');

function PreviousWaveReward({ result }: { result: InvasionPreviousWave }) {
  const reward = result.status === 'settled' ? result.reward : null;
  return (
    <section
      className="invasion-receipt"
      aria-label="上一波收益"
      aria-live="polite"
    >
      <div className="invasion-section-heading">
        <span>
          第 <b className="font-mono">{result.wave}</b> 波 ·{' '}
          {result.status === 'assist' ? '助战成功' : '已通关'}
        </span>
      </div>
      {reward ? (
        <div className="invasion-wave-rewards">
          <dl>
            <div>
              <dt>修为</dt>
              <dd>+{rewardNumber.format(reward.cultivationExp)}</dd>
            </div>
            <div>
              <dt>灵石</dt>
              <dd>+{rewardNumber.format(reward.spiritStones)}</dd>
            </div>
            <div>
              <dt>感悟</dt>
              <dd>+{rewardNumber.format(reward.insight)}</dd>
            </div>
          </dl>
          {reward.drops.length > 0 ? (
            <div className="min-w-0" aria-label="道具奖励" role="group">
              <RewardItemGrid grants={reward.drops} />
            </div>
          ) : (
            <p className="invasion-note">本波无道具掉落</p>
          )}
        </div>
      ) : (
        <p className="invasion-note">
          {result.status === 'pending'
            ? '正在结算本波收益……'
            : result.status === 'assist'
              ? '本波为助战，无个人收益。'
              : result.status === 'milestone'
                ? '首次击退本组大王后结算奖励。'
                : '本波收益明细未记录。'}
        </p>
      )}
    </section>
  );
}

export function InvasionRest({
  team,
  playerId,
  currentWave,
  now,
  closesAt,
  busy,
  send,
}: {
  team: Team;
  playerId?: string;
  currentWave: number;
  now: number;
  closesAt: number;
  busy: boolean;
  send: Send;
}) {
  const remaining = Math.max(
    0,
    Math.min(INVASION_REST_MS, (team.restEndsAt ?? now) - now),
  );
  const enabled = remaining > 0 && now < closesAt && !busy;

  return (
    <section className="invasion-operations" aria-label="波间休憩">
      <header className="invasion-wave-banner">
        <div>
          <p className="invasion-eyebrow">{invasionWaveName(team.wave)}将至</p>
          <h2>
            第 <b className="font-mono">{team.wave}</b> 波
          </h2>
          <p>
            {team.realm}难度 ·{' '}
            {team.firstClear ? '可推进个人进度' : '本波为助战'}
          </p>
        </div>
        <div className="invasion-wave-countdown">
          <small>距开阵</small>
          <strong className="font-mono">
            {invasionClock(remaining, true)}
          </strong>
          <Progress
            aria-label="休憩剩余时间"
            className="text-crimson w-28 max-w-full"
            max={INVASION_REST_MS}
            value={remaining}
          />
        </div>
      </header>
      <InvasionPreparation
        team={team}
        playerId={playerId}
        currentWave={currentWave}
        enabled={enabled}
        send={send}
      />
      <footer className="invasion-operation-footer">
        <p>{now >= closesAt ? '本期已收阵。' : '休憩结束后自动开阵。'}</p>
        {team.leader && (
          <div className="invasion-action-row">
            <Button
              variant="secondary"
              disabled={!enabled}
              onClick={() => void send({ type: 'withdraw' })}
            >
              全队返回集结
            </Button>
            <Button
              variant="primary"
              disabled={!enabled}
              onClick={() =>
                void send({ type: 'next', runId: team.id, wave: team.wave })
              }
            >
              开启下一波
            </Button>
          </div>
        )}
      </footer>
      {team.previousWave && (
        <Disclosure className="invasion-secondary">
          <DisclosureSummary>上一波收益</DisclosureSummary>
          <PreviousWaveReward result={team.previousWave} />
        </Disclosure>
      )}
    </section>
  );
}
