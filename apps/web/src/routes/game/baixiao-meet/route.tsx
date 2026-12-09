import { Button } from '@app/components/design-system/button';
import { Drawer } from '@app/components/design-system/drawer';
import { Toast } from '@app/components/design-system/toast';
import {
  BaixiaoFeedbackToast,
  BaixiaoHandPanel,
  BaixiaoQuestionOptions,
} from '@app/components/feature/baixiao/BaixiaoTurn';
import {
  baixiaoCountdown,
  baixiaoTime,
} from '@app/components/feature/baixiao/time';
import { activityState } from '@app/components/feature/weekly-activity/schedule';
import {
  WeeklyActivityHeader,
  WeeklyActivityLobby,
} from '@app/components/feature/weekly-activity/WeeklyActivity';
import { GameLoadingState } from '@app/components/game-shell';

import { loadCapWidget } from '@app/components/ui/captcha/capLoader';
import { GameImage } from '@app/components/ui/GameImage';
import { InkLoadingBar } from '@app/components/ui/InkLoadingBar';
import { resolveApiUrl } from '@app/lib/api/url';
import type {
  BaixiaoSessionView,
  BaixiaoStatus,
} from '@daoyou/contracts/baixiao/meet';
import {
  BAIXIAO_FOCUS_PENALTY_MS,
  BAIXIAO_MISS_LIMIT,
  BAIXIAO_NODE_ID,
  BAIXIAO_QUESTION_COUNT,
  BAIXIAO_QUESTION_MS,
  BAIXIAO_SESSION_MS,
} from '@daoyou/game-domain/baixiao/meet';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import './baixiao.css';
import { BaixiaoResult } from './BaixiaoResult';
import type { mountBaixiaoScene } from './BaixiaoScene';
import { QuestionMetadata, QuestionReview } from './QuestionReview';
import { useBaixiao } from './useBaixiao';

const mapHref = `/game/map-v2?nodeId=${BAIXIAO_NODE_ID}`;
const rankingHref = '/game/rankings?tab=baixiao';
const hallArt = '/assets/weekly/baixiao-jinjing-hall.webp';
const focusPenaltySeconds = BAIXIAO_FOCUS_PENALTY_MS / 1000;
const sessionMinutes = BAIXIAO_SESSION_MS / 60_000;

function Landscape({ turn }: { turn: number }) {
  const art = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountBaixiaoScene> | null>(null);
  useEffect(() => {
    let mounted = true;
    if (!art.current) return undefined;
    const element = art.current;
    void import('./BaixiaoScene')
      .then(({ mountBaixiaoScene }) => {
        if (mounted) scene.current = mountBaixiaoScene(element);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    if (turn >= 0) scene.current?.turn();
  }, [turn]);
  return <div className="baixiao-landscape" aria-hidden="true" ref={art} />;
}

function Lobby({
  status,
  now,
  busy,
  start,
}: {
  status: BaixiaoStatus;
  now: number;
  busy: boolean;
  start: () => void;
}) {
  const phase =
    status.phase === 'open' && now >= status.closesAt ? 'closed' : status.phase;
  const state = activityState(phase, status.opensAt, status.closesAt);
  const ongoing = Boolean(status.session && !status.session.finished);
  const canStart = phase === 'open' && !status.otherCharacter && !ongoing;
  const deviceNote = ongoing
    ? '请回到手机或平板继续作答，本场仍在计时。'
    : '请使用手机或平板入场答题，浏览本页不占参赛次数。';
  return (
    <WeeklyActivityLobby
      art={hallArt}
      place="大晋 · 晋京"
      title={ongoing ? '本场作答中' : state.title}
      note={status.otherCharacter ? '本账号已用另一位角色参赛。' : state.note}
      schedule="北京时间每周一 00:00 换期"
      facts={[
        `个人赛时 ${sessionMinutes} 分钟`,
        '共 25 关',
        '不限境界 · 免费参赛',
      ]}
      admission={
        !status.deviceCanPlay && (ongoing || canStart)
          ? deviceNote
          : canStart &&
            `每账号每期一场，入场即开始计时。作答时失焦罚时 ${focusPenaltySeconds} 秒，累计 10 次失误即淘汰。`
      }
      action={
        status.deviceCanPlay &&
        canStart && (
          <Button
            variant="primary"
            loading={busy}
            loadingLabel="正在入场…"
            onClick={start}
          >
            入场答题
          </Button>
        )
      }
      rankHref={rankingHref}
      rankName="才子榜"
    />
  );
}

function Rules({ open, close }: { open: boolean; close: () => void }) {
  return (
    <Drawer.Root
      open={open}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Drawer.Surface title="游玩规则" size="md">
        <div className="weekly-activity-rules">
          <section>
            <h3>入场与作答</h3>
            <p>
              正式答题限手机和平板。每账号每期免费参赛一次，入场后开始计时，锁定本期参赛角色。全场{' '}
              {sessionMinutes} 分钟，每题最多 {BAIXIAO_QUESTION_MS / 1000} 秒。
            </p>
            <p>答错或超时各记一次失误，罚时 20 秒。累计 10 次失误即淘汰。</p>
            <p>
              作答时每次失焦计入 {focusPenaltySeconds}{' '}
              秒罚时。返回后仍可作答原题， 本题和全场倒计时照常进行。
            </p>
            <p>
              每卷 25
              题，按题类和难度随机抽取。换期前开局可用完本场时间，成绩计入开局当周。
            </p>
            <p>
              答错或超时后可以查看答案和解析。回顾时本题停表，本场继续计时，回顾耗时不计入成绩。
            </p>
          </section>
          <section>
            <h3>对策卡</h3>
            <p>
              开场获得免答卡 1 张、天机卡与挑战卡各 2 张。每连对 4
              题，从三种卡中等概率补一张。
            </p>
            <p>
              免答卡直接判对。天机卡有 50%
              概率判对。这两种卡都按出卡前的用时计分。
            </p>
            <p>
              挑战卡邀考官交手。胜计 25 秒。战败、平局或逃离计 45 秒，另罚 20
              秒。
            </p>
          </section>
          <section>
            <h3>通关与排名</h3>
            <p>
              限时内完成 25 题且失误少于 10
              次即可通关。榜单按作答计时与罚时之和排名，比较至十分之一秒。同用时答对多者在前，仍相同则并列。
            </p>
          </section>
        </div>
      </Drawer.Surface>
    </Drawer.Root>
  );
}

function Timer({
  session,
  now,
  verifying,
}: {
  session: BaixiaoSessionView;
  now: number;
  verifying: boolean;
}) {
  const { question, review, endsAt, position, score, finished } = session;
  const remaining = finished
    ? 0
    : Math.max(0, Math.ceil((endsAt - now) / 1000));
  const questionMs = question ? Math.max(0, question.deadline - now) : 0;
  const seconds = Math.ceil(questionMs / 1000);
  const endsWithSession = question?.deadline === endsAt;
  const questionUrgent = !!question && seconds <= 5 && !endsWithSession;
  const sessionUrgent = !finished && remaining <= 5 && !questionUrgent;
  const topic = verifying ? '赛中验证' : review ? '错题回顾' : '候题';
  const displayPosition = verifying ? position : (review?.position ?? position);
  return (
    <header className="baixiao-hud">
      <div className="baixiao-progress">
        <span>
          第{' '}
          <b className="font-mono">
            {Math.min(displayPosition + 1, BAIXIAO_QUESTION_COUNT)} /{' '}
            {BAIXIAO_QUESTION_COUNT}
          </b>{' '}
          关
        </span>
        <span
          data-warning={score.mistakes >= BAIXIAO_MISS_LIMIT - 2 || undefined}
        >
          失误{' '}
          <b className="font-mono">
            {score.mistakes} / {BAIXIAO_MISS_LIMIT}
          </b>
        </span>
      </div>
      <div
        className="baixiao-question-time"
        data-level={
          !question
            ? undefined
            : seconds <= 5
              ? 'urgent'
              : seconds <= 10
                ? 'warning'
                : undefined
        }
      >
        <div
          className="baixiao-clock"
          role="timer"
          aria-label={question ? `本题剩余 ${seconds} 秒` : topic}
          data-pulse={questionUrgent || undefined}
          style={
            {
              '--baixiao-time': `${Math.min(100, (questionMs / BAIXIAO_QUESTION_MS) * 100)}%`,
            } as CSSProperties
          }
        >
          <span className="font-mono" aria-hidden="true">
            {question ? seconds : '—'}
          </span>
        </div>
        <span>
          {!question ? topic : questionUrgent ? '本题将超时' : '本题剩余（秒）'}
        </span>
      </div>
      <div
        className="baixiao-session-time"
        data-warning={(!finished && remaining <= 60) || undefined}
        data-pulse={sessionUrgent || undefined}
      >
        <span>
          {finished
            ? '本场已结束'
            : endsWithSession || remaining <= 10
              ? '本场即将结束'
              : '本场剩余'}
        </span>
        <b
          className="font-mono"
          role="timer"
          aria-label={
            finished
              ? '本场已结束'
              : `本场还剩 ${Math.floor(remaining / 60)} 分 ${remaining % 60} 秒`
          }
        >
          {baixiaoCountdown(remaining)}
        </b>
      </div>
    </header>
  );
}

function SeatLoading({ message, note }: { message: string; note?: string }) {
  return (
    <div className="baixiao-between px-4 py-6">
      <div className="grid max-w-sm justify-items-center gap-3" role="status">
        <p className="font-heading text-ink text-xl">{message}</p>
        <InkLoadingBar immediate />
        {note && (
          <p className="text-ink-secondary text-sm leading-relaxed">{note}</p>
        )}
      </div>
    </div>
  );
}

function SeatVerification({
  week,
  position,
  endsAt,
  meet,
}: {
  week: string;
  position: number;
  endsAt: number;
  meet: ReturnType<typeof useBaixiao>;
}) {
  const [state, setState] = useState<
    'checking' | 'passed' | 'retry' | 'blocked'
  >('checking');
  const attempt = useRef<AbortController | null>(null);
  const { foreground, resumeFromVerification } = meet;
  const canContinue =
    foreground && !meet.busy && !meet.error && meet.now < endsAt;

  useEffect(() => {
    return () => {
      attempt.current?.abort();
      attempt.current = null;
    };
  }, []);

  useEffect(() => {
    if (!canContinue) return;
    if (state === 'passed') {
      resumeFromVerification(week, position);
      return;
    }
    if (state !== 'checking' || attempt.current) return;

    const controller = new AbortController();
    attempt.current = controller;
    const { signal } = controller;
    void loadCapWidget()
      .then(({ default: Cap }) => {
        signal.throwIfAborted();
        const cap = new Cap({
          apiEndpoint: resolveApiUrl(
            `/api/baixiao-meet/verification/${week}/${position}/`,
          ),
        });
        signal.addEventListener('abort', () => cap.widget.remove(), {
          once: true,
        });
        return cap.solve();
      })
      .then((result) => {
        if (!signal.aborted) setState(result?.success ? 'passed' : 'retry');
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        const blocked =
          error instanceof Error &&
          (('code' in error && error.code === 'instr_blocked') ||
            error.message === 'instr_automated_browser' ||
            error.message === 'instr_automated_interaction' ||
            error.message === 'behavior_automated' ||
            error.message === 'behavior_agent');
        setState(blocked ? 'blocked' : 'retry');
      });
  }, [canContinue, position, resumeFromVerification, state, week]);

  if (
    foreground &&
    !meet.error &&
    meet.now < endsAt &&
    (state === 'checking' || state === 'passed')
  ) {
    return state === 'checking' ? (
      <SeatLoading
        message="道友稍候，考官正在核验"
        note="通过后自动进入下一题，出题时才开始单题计时。"
      />
    ) : (
      <SeatLoading
        message="核验通过，考官正在发题"
        note="下一题发出时开始计时。"
      />
    );
  }

  return (
    <div className="baixiao-between gap-3 px-4">
      {state === 'blocked' ? (
        <p className="text-crimson text-sm" role="status">
          这个浏览器没能通过核验。请换用手机或平板的浏览器继续答题。
        </p>
      ) : state === 'retry' ? (
        <p className="text-crimson text-sm" role="status">
          刚才的核验没能完成。
        </p>
      ) : (
        <p className="text-ink-secondary text-sm" role="status">
          {meet.now >= endsAt
            ? '本场时间已到。'
            : meet.error
              ? '重连后继续。'
              : '回到作答页，就能接着答。'}
        </p>
      )}
      {state === 'retry' && !meet.error && (
        <Button
          disabled={!canContinue}
          onClick={() => {
            // The previous verification may have succeeded before its response was lost.
            resumeFromVerification(week, position);
            attempt.current?.abort();
            attempt.current = null;
            setState('checking');
          }}
        >
          再试一次
        </Button>
      )}
    </div>
  );
}

function BaixiaoConnectionError({
  meet,
}: {
  meet: ReturnType<typeof useBaixiao>;
}) {
  if (!meet.error) return null;

  return (
    <div className="border-ink/15 flex flex-wrap items-center gap-x-3 border-b py-2">
      <p role="alert" className="text-crimson min-w-0 flex-1 text-sm leading-6">
        {meet.error}
      </p>
      <Button variant="primary" className="min-h-11" onClick={meet.recover}>
        重连
      </Button>
    </div>
  );
}

function QuestionSeat({
  meet,
  session,
  viewResult,
}: {
  meet: ReturnType<typeof useBaixiao>;
  session: BaixiaoSessionView;
  viewResult: () => void;
}) {
  const { question, review, latest } = session;
  const [verifyAfterReview, setVerifyAfterReview] = useState<number | null>(
    null,
  );
  const verify =
    session.verificationRequired &&
    (!review || verifyAfterReview === session.position);
  const scroll = useRef<HTMLDivElement>(null);
  const position = question?.position;
  const reviewPosition = review?.position;
  useEffect(() => {
    if (position !== undefined || reviewPosition !== undefined)
      scroll.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [position, reviewPosition]);
  const blocked =
    !question || meet.busy || meet.locked || !meet.foreground || !!meet.error;
  const pendingOption =
    meet.intent?.action === 'answer' ? meet.intent.option : undefined;
  const pendingCard =
    meet.intent?.action === 'card' ? meet.intent.card : undefined;
  return (
    <section className="baixiao-hall" aria-label="百晓盛会">
      <div className="baixiao-backdrop" aria-hidden="true">
        <GameImage src={hallArt} alt="" />
      </div>
      <Landscape turn={latest?.position ?? -1} />
      <div className="baixiao-seat">
        <Timer session={session} now={meet.now} verifying={verify} />
        <BaixiaoConnectionError meet={meet} />
        <section
          className="baixiao-paper"
          aria-label="作答区"
          aria-busy={meet.busy || undefined}
          ref={scroll}
        >
          {question ? (
            <div className="baixiao-question" key={position}>
              <QuestionMetadata question={question} />
              <BaixiaoQuestionOptions
                question={question}
                disabled={blocked}
                onAnswer={meet.answer}
                pendingOption={pendingOption}
              />
            </div>
          ) : verify && meet.status ? (
            <SeatVerification
              key={`${meet.status.week}:${session.position}`}
              week={meet.status.week}
              position={session.position}
              endsAt={session.endsAt}
              meet={meet}
            />
          ) : review ? (
            <QuestionReview
              key={review.position}
              review={review}
              totalMs={session.score.totalMs}
            />
          ) : meet.foreground && !meet.error ? (
            <SeatLoading message="正在展开题签…" />
          ) : (
            <div className="baixiao-between">
              {!meet.error && <p role="status">返回作答窗口后继续。</p>}
            </div>
          )}
        </section>
        {!verify &&
          (review ? (
            <footer className="baixiao-review-footer">
              {!session.finished && <p>回顾时本场继续计时</p>}
              <Button
                variant="primary"
                loading={!session.finished && meet.busy}
                loadingLabel="正在取题…"
                disabled={
                  !session.finished && (!meet.foreground || !!meet.error)
                }
                onClick={() => {
                  if (session.finished) viewResult();
                  else if (session.verificationRequired)
                    setVerifyAfterReview(session.position);
                  else meet.nextAfterReview();
                }}
              >
                {session.finished ? '查看本场成绩' : '下一关'}
              </Button>
            </footer>
          ) : (
            <BaixiaoHandPanel
              hand={session.hand}
              streak={session.streak}
              position={position}
              disabled={blocked}
              pendingCard={pendingCard}
              latest={latest}
              onCard={meet.useCard}
            />
          ))}
      </div>
    </section>
  );
}

function BaixiaoScreen({ meet }: { meet: ReturnType<typeof useBaixiao> }) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const [viewedResult, setViewedResult] = useState<number | null>(null);
  const session = meet.status?.session;
  if (session?.challengeId && !session.finished)
    return (
      <Navigate
        to={`/game/baixiao-meet/battle/${session.challengeId}`}
        replace
      />
    );
  if (
    meet.status?.deviceCanPlay &&
    session &&
    (!session.finished || (session.review && viewedResult !== session.endsAt))
  )
    return (
      <QuestionSeat
        meet={meet}
        session={session}
        viewResult={() => setViewedResult(session.endsAt)}
      />
    );
  return (
    <div className="baixiao-activity">
      <WeeklyActivityHeader
        title="百晓盛会"
        place="晋京"
        mapHref={mapHref}
        onRules={() => setRulesOpen(true)}
        rulesLabel="游玩规则"
        disabled={meet.busy}
      />
      <BaixiaoConnectionError meet={meet} />
      {!meet.status && !meet.error && (
        <GameLoadingState variant="scene" message="正在读取赛况…" />
      )}
      {meet.status &&
        (session?.finished ? (
          <BaixiaoResult
            session={session}
            phase={meet.status.phase}
            mapHref={mapHref}
            rankingHref={
              meet.now >= meet.status.closesAt
                ? `${rankingHref}&period=previous`
                : rankingHref
            }
            onNewWeek={
              meet.now >= meet.status.closesAt ? meet.recover : undefined
            }
          />
        ) : (
          <Lobby
            status={meet.status}
            now={meet.now}
            busy={meet.busy}
            start={meet.start}
          />
        ))}
      <Rules open={rulesOpen} close={() => setRulesOpen(false)} />
    </div>
  );
}

function FocusPenaltyToast({
  count,
  totalMs,
  foreground,
}: {
  count: number;
  totalMs: number;
  foreground: boolean;
}) {
  const reported = useRef(count);
  const toast = useRef<string | null>(null);
  const { add: addToast, close: closeToast } = Toast.useToastManager();
  useEffect(() => {
    if (!foreground || count <= reported.current) return;
    const delta = count - reported.current;
    reported.current = count;
    if (toast.current) closeToast(toast.current);
    toast.current = addToast({
      type: 'warning',
      timeout: 3000,
      title: `作答窗口失焦，加 ${delta * focusPenaltySeconds} 秒罚时 · 累计用时 ${baixiaoTime(totalMs)}`,
    });
  }, [count, closeToast, foreground, addToast, totalMs]);
  useEffect(
    () => () => {
      if (toast.current) closeToast(toast.current);
    },
    [closeToast],
  );
  return null;
}

export default function BaixiaoMeetRoute() {
  const meet = useBaixiao();
  const session = meet.status?.session;
  return (
    <>
      <BaixiaoScreen meet={meet} />
      {meet.status?.deviceCanPlay && session && !session.finished && (
        <FocusPenaltyToast
          key={session.endsAt}
          count={session.score.focusPenalties ?? 0}
          totalMs={session.score.totalMs}
          foreground={meet.foreground}
        />
      )}
      {!session?.finished && session?.latest?.verdict === 'correct' && (
        <BaixiaoFeedbackToast
          key={`${session.endsAt}:${session.latest.position}`}
          answer={session.latest}
          totalMs={session.score.totalMs}
          foreground={meet.foreground}
        />
      )}
    </>
  );
}
