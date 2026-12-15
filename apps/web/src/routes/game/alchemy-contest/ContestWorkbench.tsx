import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  Dialog,
  DialogActions,
  DialogDismiss,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';

import type { ContestBrewCommand } from '@daoyou/contracts/alchemy/contest';
import {
  CONTEST_ATTEMPTS,
  CONTEST_HEAT,
} from '@daoyou/game-domain/alchemy/contest';
import { useEffect, useRef, useState } from 'react';
import { ContestFurnace } from './ContestFurnace';
import { ContestFurnaceSlots, ContestMaterialRack } from './ContestMaterials';
import { ContestReceipt } from './ContestReceipt';
import { ContestResult } from './ContestResult';
import { ContestTicket } from './ContestTicket';
import {
  contestFurnacePositions,
  draftFor,
  heatNames,
  heatNotes,
  heatOptions,
  readDraft,
  type ContestSession,
} from './presentation';

type Overlay = { kind: 'rack' | 'finish' } | { kind: 'receipt'; index: number };

export function ContestWorkbench({
  week,
  session,
  seconds,
  settled,
  pending,
  error,
  rankHref,
  brew,
  finish,
}: {
  week: string;
  session: ContestSession;
  seconds: number;
  settled: boolean;
  error: string;
  pending: 'start' | 'brew' | 'finish' | null;
  rankHref: string;
  brew: (input: ContestBrewCommand) => Promise<unknown>;
  finish: () => Promise<unknown>;
}) {
  const storageKey = `daoyou:alchemy-contest:${week}:${session.deadline}`;
  const [saved, setDraft] = useState(() => readDraft(storageKey, session));
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const retry = useRef<{ recipe: string; id: string } | null>(null);
  const timeoutSubmitted = useRef(false);
  const furnaceHeading = useRef<HTMLHeadingElement>(null);
  const rackPane = useRef<HTMLElement>(null);
  const turn = session.attempts.length;
  const last = session.attempts.at(-1);
  const remainingTurns = CONTEST_ATTEMPTS - turn;
  const finishing = pending === 'finish';
  const firing = pending === 'brew';
  const ended =
    !firing && (session.finished || seconds <= 0 || remainingTurns === 0);
  const reviewingNew = !ended && !pending && saved.turn < turn;
  const receiptIndex = reviewingNew
    ? turn - 1
    : overlay?.kind === 'receipt'
      ? overlay.index
      : -1;
  const receipt = session.attempts[receiptIndex];
  const confirming = overlay?.kind === 'finish' && !ended && !receipt;
  const draft = saved.turn === turn ? saved : draftFor(session, saved.heat);
  const total = draft.doses.reduce((sum, { dose }) => sum + dose, 0);
  const blocked =
    draft.doses.length < 2
      ? '至少投 2 味材料'
      : total < 3
        ? '至少投 3 份材料'
        : '';

  useEffect(() => {
    if (saved.turn !== turn || ended) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      /* In-memory draft stays usable. */
    }
  }, [saved, turn, storageKey, ended]);

  useEffect(() => {
    if (
      seconds > 0 ||
      pending ||
      !session.standing ||
      session.completionReward ||
      timeoutSubmitted.current
    )
      return;
    timeoutSubmitted.current = true;
    void finish();
  }, [finish, pending, seconds, session.completionReward, session.standing]);

  function maxDose(materialId: string) {
    const existing =
      draft.doses.find((dose) => dose.materialId === materialId)?.dose ?? 0;
    if (!existing && draft.doses.length >= 4) return 0;
    return Math.min(
      2,
      session.remaining[materialId] ?? 0,
      5 - total + existing,
    );
  }

  function setDose(materialId: string, dose: number) {
    if (
      pending ||
      ended ||
      dose < 0 ||
      dose > maxDose(materialId) ||
      !Number.isInteger(dose)
    )
      return;
    const existing = draft.doses.some((item) => item.materialId === materialId);
    setDraft({
      ...draft,
      doses: existing
        ? draft.doses.flatMap((item) =>
            item.materialId !== materialId
              ? [item]
              : dose
                ? [{ materialId, dose }]
                : [],
          )
        : [...draft.doses, { materialId, dose }],
    });
  }

  function openRack() {
    if (window.matchMedia('(min-width: 768px)').matches)
      rackPane.current?.querySelector('button')?.focus();
    else setOverlay({ kind: 'rack' });
  }

  function submit() {
    if (blocked || pending || ended) return;
    const command = {
      week,
      expectedAttempts: turn,
      heat: draft.heat,
      doses: draft.doses,
    };
    const recipe = JSON.stringify(command);
    if (retry.current?.recipe !== recipe)
      retry.current = { recipe, id: crypto.randomUUID() };
    setOverlay(null);
    void brew({ ...command, requestId: retry.current.id });
  }

  function closeModal(copy = false) {
    if (finishing) return;
    if (reviewingNew && last) {
      setDraft(draftFor(session, last.heat, copy ? last.doses : []));
      requestAnimationFrame(() => furnaceHeading.current?.focus());
    }
    setOverlay(null);
  }

  const rack = (
    <ContestMaterialRack
      session={session}
      draft={draft}
      locked={!!pending}
      maxDose={maxDose}
      setDose={setDose}
    />
  );

  return (
    <div className="contest-workbench">
      {ended ? (
        <ContestResult
          session={session}
          rankHref={rankHref}
          settled={settled}
          showReceipt={(index) => setOverlay({ kind: 'receipt', index })}
        />
      ) : (
        <>
          <ContestTicket
            session={session}
            seconds={seconds}
            busy={!!pending}
            firing={firing}
            showReceipt={(index) => setOverlay({ kind: 'receipt', index })}
            confirmFinish={() => setOverlay({ kind: 'finish' })}
          />
          <VerticalScroll label="炼丹操作" className="contest-scroll">
            <div className="contest-stage">
              <section className="contest-stage-art" aria-label="玄火丹炉">
                <header className="contest-hearth-header">
                  <h3 ref={furnaceHeading} tabIndex={-1}>
                    玄火丹炉
                  </h3>
                  <Button
                    variant="secondary"
                    className="contest-rack-toggle"
                    disabled={firing}
                    onClick={openRack}
                  >
                    选材料
                  </Button>
                </header>
                <ContestFurnace
                  heat={draft.heat}
                  occupied={draft.doses.length}
                  firing={firing}
                  count={turn}
                >
                  <ContestFurnaceSlots
                    session={session}
                    draft={draft}
                    maxDose={maxDose}
                    setDose={setDose}
                    locked={!!pending}
                    openRack={openRack}
                    positions={contestFurnacePositions}
                  />
                </ContestFurnace>
                {firing && (
                  <GameLoadingState
                    variant="inline"
                    immediate
                    message="正在凝丹…"
                    className="contest-firing-status"
                  />
                )}
              </section>
              <aside
                ref={rackPane}
                className="contest-shelf"
                aria-label="参赛材料"
              >
                <h3>参赛材料</h3>
                {rack}
              </aside>
            </div>
          </VerticalScroll>
        </>
      )}

      {!ended && (
        <footer className="contest-dock">
          <div className="contest-draft">
            <span>
              待入炉 <b className="font-mono">{draft.doses.length}</b> 味 ·{' '}
              <b className="font-mono">{total}</b> 份
            </span>
            <span>
              炉气 <b className="font-mono">{session.qi}</b>
            </span>
          </div>
          <div className="contest-heat" role="group" aria-label="火候">
            {heatOptions.map((heat) => (
              <button
                key={heat}
                type="button"
                aria-pressed={draft.heat === heat}
                disabled={!!pending || CONTEST_HEAT[heat] > session.qi}
                onClick={() => setDraft({ ...draft, heat })}
              >
                <span>
                  {heatNames[heat]}{' '}
                  <b className="font-mono">{CONTEST_HEAT[heat]}</b> 气
                </span>
                <small>{heatNotes[heat]}</small>
              </button>
            ))}
          </div>
          <div className="contest-submit">
            {!firing && (
              <div>
                {blocked ? (
                  <p>{blocked}</p>
                ) : (
                  <>
                    <p>
                      扣 <b className="font-mono">{total}</b> 份 ·{' '}
                      <b className="font-mono">{CONTEST_HEAT[draft.heat]}</b> 气
                      · <b className="font-mono">1</b> 炉
                    </p>
                    <small>未达标或未成丹，消耗照扣</small>
                  </>
                )}
              </div>
            )}
            <Button
              variant="primary"
              className="contest-main-action"
              disabled={!!blocked}
              loading={firing}
              loadingLabel="凝丹中…"
              onClick={submit}
            >
              投料开炉
            </Button>
          </div>
        </footer>
      )}

      <Drawer.Root
        open={overlay?.kind === 'rack' && !ended && !receipt}
        onOpenChange={(open) => {
          if (!open) (() => setOverlay(null))();
        }}
      >
        <Drawer.Surface layout="workspace" title="参赛材料" size="md">
          {rack}
        </Drawer.Surface>
      </Drawer.Root>

      {receipt && (
        <Dialog.Root
          open
          disablePointerDismissal={reviewingNew}
          onOpenChange={(open) => {
            if (!open) closeModal();
          }}
        >
          <Dialog.Surface
            title={`第 ${receiptIndex + 1} 炉 · 验丹`}
            footer={
              reviewingNew ? (
                <DialogActions>
                  <DialogDismiss>另配一炉</DialogDismiss>
                  <Button variant="primary" onClick={() => closeModal(true)}>
                    沿用配方
                  </Button>
                </DialogActions>
              ) : undefined
            }
          >
            <ContestReceipt attempt={receipt} session={session} />
          </Dialog.Surface>
        </Dialog.Root>
      )}
      <AlertDialog.Root
        open={confirming}
        busy={finishing}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <AlertDialog.Surface
          title="提前结算"
          footer={
            <DialogActions>
              <AlertDialog.Close render={<Button variant="secondary" />}>
                继续炼丹
              </AlertDialog.Close>
              <Button
                variant="primary"
                loading={finishing}
                loadingLabel="正在结算…"
                onClick={async () => {
                  if (await finish()) setOverlay(null);
                }}
              >
                确认结算
              </Button>
            </DialogActions>
          }
        >
          <div className="contest-finish-copy">
            <p>
              {session.standing ? (
                <>
                  当前总分 <b className="font-mono">{session.standing.score}</b>{' '}
                  分。
                </>
              ) : (
                '目前还没有丹药达标。'
              )}
            </p>
            <p>
              结算后，剩余 <b className="font-mono">{remainingTurns}</b>{' '}
              炉无法再用。
            </p>
            {error && (
              <p role="alert" className="text-crimson">
                {error}
              </p>
            )}
          </div>
        </AlertDialog.Surface>
      </AlertDialog.Root>
    </div>
  );
}
