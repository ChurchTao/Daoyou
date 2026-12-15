import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Notice } from '@app/components/design-system/notice';
import { Disclosure, DisclosureSummary } from '@app/components/design-system/disclosure';
import { Drawer } from '@app/components/design-system/drawer';
import { Toast } from '@app/components/design-system/toast';
import { Button, ButtonLink } from '@app/components/design-system/button';
import { GameQuickDocks } from '@app/components/game-shell/GameQuickDocks';
import { useParty } from '@app/components/feature/party/useParty';
import {
  WeeklyActivityHeader,
  WeeklyActivityLobby,
} from '@app/components/feature/weekly-activity/WeeklyActivity';
import { activityDate } from '@app/components/feature/weekly-activity/schedule';
import { GameLoadingState } from '@app/components/game-shell';
import { realtimeClient } from '@app/lib/realtime/realtimeClient';
import { usePlayerSession } from '@app/lib/resources/player';
import type {
  InvasionCommand,
  InvasionStatus,
} from '@daoyou/contracts/invasion';
import { invasionWaveName } from '@daoyou/game-rules/invasion';
import { INVASION_NODE_ID } from '@daoyou/game-domain/invasion';
import { dungeonRewardItemName } from '@daoyou/game-rules/rewards/dungeon';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { InvasionParty } from './InvasionParty';
import { InvasionRest } from './InvasionRest';
import type { mountInvasionScene } from './InvasionScene';
import './invasion.css';
import { requestInvasion } from './request';

const art = '/assets/weekly/invasion-rift-camp.webp';
const mapHref = `/game/map-v2?nodeId=${INVASION_NODE_ID}`;
const rankHref = '/game/rankings?tab=invasion';

function Landscape({ phase }: { phase: string }) {
  const holder = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountInvasionScene>>(null);
  const currentPhase = useRef(phase);
  useEffect(() => {
    currentPhase.current = phase;
    scene.current?.setPhase(phase);
  }, [phase]);
  useEffect(() => {
    let mounted = true;
    const element = holder.current!;
    void import('./InvasionScene')
      .then(({ mountInvasionScene }) => {
        if (mounted) {
          scene.current = mountInvasionScene(element, art);
          scene.current.setPhase(currentPhase.current);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);
  return <div ref={holder} className="invasion-landscape" aria-hidden="true" />;
}

function Receipt({ status }: { status: InvasionStatus }) {
  if (!status.completedWave) return null;
  const { reward } = status;
  return (
    <section className="invasion-receipt" aria-label="本期战果">
      <div className="invasion-section-heading">
        <h3>本期战果</h3>
        <span>
          已过 <strong className="font-mono">{status.completedWave}</strong> 波
        </span>
      </div>
      {reward && (
        <>
          <dl>
            <div>
              <dt>修为</dt>
              <dd>+{reward.cultivationExp}</dd>
            </div>
            <div>
              <dt>灵石</dt>
              <dd>+{reward.spiritStones}</dd>
            </div>
            <div>
              <dt>感悟</dt>
              <dd>+{reward.insight}</dd>
            </div>
          </dl>
          {reward.drops.length > 0 && (
            <p>战利品 · {reward.drops.map(dungeonRewardItemName).join('、')}</p>
          )}
        </>
      )}
      {status.rewardsPending && <p role="status">正在清点战利品……</p>}
    </section>
  );
}

function Entry({
  status,
  open,
  error,
}: {
  status: InvasionStatus;
  open: boolean;
  error: string;
}) {
  const { openParty, value } = useParty();
  return (
    <WeeklyActivityLobby
      art={<Landscape phase={open ? 'assembling' : 'finished'} />}
      place="坠魔谷外围"
      title={open ? '镇魔营地' : '正在换期'}
      note={
        status.otherCharacter
          ? '请切回本账号本期参战的角色。'
          : open
            ? `${activityDate(status.closesAt)} 00:00 收阵`
            : '正在读取新一期进度。'
      }
      schedule="北京时间每周一 00:00 换期"
      facts={['2–4 人结队', '先锋、头目、大王轮换']}
      rankHref={rankHref}
      rankName="除魔榜"
    >
      {error && <Notice tone="danger">{error}</Notice>}
      {open && !status.otherCharacter && (
        <div className="space-y-2">
          <p className="text-ink-secondary text-sm">
            {value?.roleMismatch
              ? '请切回在队角色，再到营地参战。'
              : '至少两人才能出战，结队后由队长开阵。'}
          </p>
          <Button
            variant="primary"
            onClick={() => openParty({ kind: 'invasion' })}
          >
            {value?.roleMismatch ? '查看队伍' : '组队迎战'}
          </Button>
        </div>
      )}
      <Receipt status={status} />
    </WeeklyActivityLobby>
  );
}

export default function InvasionRoute() {
  const id = usePlayerSession().data?.activeCultivator?.id;
  return <Camp key={id ?? 'waiting'} playerId={id} />;
}

function Camp({ playerId }: { playerId?: string }) {
  const [params] = useSearchParams();
  const returned = useLocation().state;
  const { add: addToast } = Toast.useToastManager();
  const { value: partyState } = useParty();
  const [status, setStatus] = useState<InvasionStatus>();
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState(false);
  const [error, setError] = useState('');
  const [vitalsRevision, setVitalsRevision] = useState(0);
  const clockOffset = useRef(0);
  const latest = useRef(0);
  const sending = useRef(false);
  const restPartyId =
    status?.team?.phase === 'rest' &&
    !status.team.regrouping &&
    !partyState?.roleMismatch
      ? partyState?.party?.id
      : undefined;
  const cadence =
    !status ||
    status.rewardsPending ||
    (status.team && status.team.phase !== 'assembling')
      ? 1200
      : status.team
        ? 3500
        : 12000;

  function update(value: InvasionStatus) {
    clockOffset.current = value.serverNow - Date.now();
    setNow(value.serverNow);
    setStatus(value);
  }

  useEffect(() => {
    if (!playerId) return;
    const abort = new AbortController();
    let timer: number;
    const poll = () => {
      const sequence = latest.current;
      void requestInvasion<InvasionStatus>('', undefined, abort.signal)
        .then((value) => {
          if (
            latest.current === sequence &&
            !abort.signal.aborted &&
            !sending.current
          ) {
            update(value);
            setError('');
          }
        })
        .catch((cause: unknown) => {
          if (
            latest.current === sequence &&
            !abort.signal.aborted &&
            !sending.current
          )
            setError(
              cause instanceof Error ? cause.message : '暂时无法读取营地',
            );
        })
        .finally(() => {
          if (!abort.signal.aborted) timer = window.setTimeout(poll, cadence);
        });
    };
    poll();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [playerId, cadence, vitalsRevision]);

  useEffect(() => {
    if (!restPartyId) return;
    return realtimeClient.subscribe('party.vitals.changed', ({ payload }) => {
      if (
        payload.partyId === restPartyId &&
        !document.hidden &&
        !sending.current
      )
        setVitalsRevision((revision) => revision + 1);
    });
  }, [restPartyId]);

  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(Date.now() + clockOffset.current),
      250,
    );
    return () => window.clearInterval(timer);
  }, []);

  async function send(command: InvasionCommand) {
    if (sending.current || !status) return false;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      ++latest.current;
      const next = await requestInvasion<InvasionStatus>(
        `?week=${status.week}`,
        command,
      );
      ++latest.current;
      update(next);
      return true;
    } catch (cause) {
      addToast({
        title: cause instanceof Error ? cause.message : '操作未完成',
        type: 'warning',
      });
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const team = status?.team;
  if (
    team?.phase === 'battle' &&
    team.battleId &&
    team.battleId !== params.get('from')
  )
    return (
      <Navigate replace to={`/game/combat-v6/invasion/${team.battleId}`} />
    );
  const open = !!status && now < status.closesAt;
  const staging = team?.phase === 'assembling';
  const operation = !!team && !staging && team.phase !== 'finished';
  const allowsRest =
    team?.phase === 'rest' &&
    !team.regrouping &&
    (team.restEndsAt ?? 0) > now &&
    open &&
    !busy;

  return (
    <div className="invasion-view">
      {status && team?.phase !== 'battle' ? (
        <GameQuickDocks
          beast={{
            blockedReason: operation
              ? allowsRest
                ? '波间可为袋内灵兽一键休养。'
                : '离开除魔阵势后可调整灵兽。'
              : busy ? '正在处理营地指令……' : undefined,
            restActivity: allowsRest
              ? { kind: 'invasion', runId: team.id }
              : undefined,
          }}
          foodBlockedReason={
            busy || (operation && !allowsRest)
              ? '当前正在开阵或整队，暂不可服药。'
              : undefined
          }
          onFoodUsed={() => setVitalsRevision((revision) => revision + 1)}
        />
      ) : null}
      <WeeklyActivityHeader
        title="古魔入侵"
        place="天南舆图"
        mapHref={mapHref}
        rulesLabel="玩法规则"
        onRules={() => setRules(true)}
      />
      {!status ? (
        <main className="invasion-camp">
          <Landscape phase="assembling" />
          <VerticalScroll
            label="营地状态"
            className="h-full"
            contentClassName="invasion-initial min-h-full"
          >
            {error ? (
              <Notice tone="danger">{error}</Notice>
            ) : (
              <GameLoadingState message="正在探查营地……" variant="inline" />
            )}
          </VerticalScroll>
        </main>
      ) : !team || team.phase === 'finished' || (staging && !open) ? (
        <Entry status={status} open={open} error={error} />
      ) : (
        <main
          className="invasion-camp"
          data-stage={staging ? 'assembly' : 'operation'}
        >
          <Landscape phase={team.phase} />
          <VerticalScroll
            label="营地内容"
            className="h-full"
            contentClassName="invasion-body"
          >
            {error && <Notice tone="danger">{error}</Notice>}
            {staging ? (
              <InvasionParty
                key={team.id}
                team={team}
                busy={busy}
                open={open}
                playerId={playerId}
                currentWave={status.completedWave}
                lostWave={params.has('from') && returned?.partyId === team.id &&
                  returned?.revision === partyState?.party?.revision && returned?.leaderId === partyState?.party?.leaderId &&
                  returned.closesAt > now && returned.closesAt <= status.closesAt ? returned.lostWave : undefined}
                send={send}
              />
            ) : team.phase === 'rest' && !team.regrouping ? (
              <InvasionRest
                team={team}
                playerId={playerId}
                currentWave={status.completedWave}
                busy={busy}
                now={now}
                closesAt={status.closesAt}
                send={send}
              />
            ) : (
              <section className="invasion-transition">
                <p className="invasion-eyebrow">
                  第 <b className="font-mono">{team.wave}</b> 波 · {invasionWaveName(team.wave)}
                </p>
                {team.regrouping ? (
                  <>
                    <h2>重新集结</h2>
                    <p>队伍已有变化。返回集结后，已通过的波次照常保留。</p>
                    <Button
                      variant="primary"
                      disabled={!open || busy}
                      onClick={() => void send({ type: 'withdraw' })}
                    >
                      返回集结
                    </Button>
                  </>
                ) : (
                  <GameLoadingState
                    message={
                      team.phase === 'battle' ? '正在清点战果……' : '正在开阵……'
                    }
                    variant="inline"
                  />
                )}
              </section>
            )}
            {staging && (
              <div className="invasion-secondary">
                <ButtonLink href={rankHref} variant="secondary">
                  查看除魔榜
                </ButtonLink>
                {status.completedWave > 0 && (
                  <Disclosure>
                    <DisclosureSummary>本期战果</DisclosureSummary>
                    <Receipt status={status} />
                  </Disclosure>
                )}
              </div>
            )}
          </VerticalScroll>
        </main>
      )}
      <Drawer.Root
        open={rules}
        onOpenChange={(open) => {
          if (!open) (() => setRules(false))();
        }}
      >
        <Drawer.Surface title="玩法规则" size="sm">
          <div className="weekly-activity-rules">
            <section>
              <h3>出战</h3>
              <p>
                周内随时可出战，北京时间周一 00:00 收阵。2–4
                人结队，从队长的下一波开打，难度取参战成员的最高境界。
              </p>
            </section>
            <section>
              <h3>连战</h3>
              <p>
                先锋、头目、大王依次来袭。第 25 回合起敌方伤害每回合叠加 15%，第
                30 回合结束时仍未清场则本波失守。
              </p>
              <p>
                封系古魔的单封和群封基础命中率均为 95%。群封最多选中 3
                个目标（含灵兽），冷却 3
                回合。禁术使目标无法施展神通。明心可抵消一次命中自身的封印。
              </p>
            </section>
            <section>
              <h3>波间休憩</h3>
              <p>
                每波使用人物和灵兽当前的气血、法力。休憩结束自动开阵，队长也可提前开阵。集结和休憩时均可服用丹药或灵果、休养灵兽、选用一张增益卡。
              </p>
            </section>
          </div>
        </Drawer.Surface>
      </Drawer.Root>
    </div>
  );
}
