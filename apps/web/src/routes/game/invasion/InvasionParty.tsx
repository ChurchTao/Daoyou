import { Button } from '@app/components/design-system/button';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { useParty } from '@app/components/feature/party/useParty';
import { useState, type ReactNode } from 'react';

import type {
  InvasionCommand,
  InvasionStatus,
} from '@daoyou/contracts/invasion';
import { invasionWaveName } from '@daoyou/game-rules/invasion';
import { InvasionPreparation } from './InvasionPreparation';

type Team = NonNullable<InvasionStatus['team']>;

export function InvasionParty({
  team,
  busy,
  open,
  playerId,
  currentWave,
  lostWave,
  send,
}: {
  team: Team;
  busy: boolean;
  open: boolean;
  playerId?: string;
  currentWave: number;
  lostWave?: number;
  send: (input: InvasionCommand) => Promise<boolean>;
}) {
  const { openParty } = useParty();
  const [infoDialog] = useState(() => AlertDialog.createHandle<ReactNode>());
  const total = team.members.length;
  const ready = !!playerId && team.ready.includes(playerId);
  const waiting = team.members.filter(
    (m) =>
      m.cultivatorId !== team.captainId && !team.ready.includes(m.cultivatorId),
  ).length;
  const reason = total < 2 ? '至少需要两人结队。' : team.startBlockedReason;
  const start = () => {
    if (!waiting) {
      void send({ type: 'start' });
      return;
    }
    infoDialog.openWithPayload(
      <AlertDialog.Surface
        title={'提前开阵？'}
        footer={
          <DialogActions>
            <AlertDialog.Close render={<Button variant="secondary" />}>
              {'取消'}
            </AlertDialog.Close>
            <DialogSubmit
              action={async () => {
                await send({ type: 'start' });
              }}
              onComplete={() => infoDialog.close()}
            >
              {'直接开阵'}
            </DialogSubmit>
          </DialogActions>
        }
      >
        {`还有 ${waiting} 名队员未备妥。`}
      </AlertDialog.Surface>,
    );
  };
  return (
    <>
      <section className="invasion-operations" aria-label="镇魔营地备战">
        <header className="invasion-wave-banner">
          <div>
            <p className="invasion-eyebrow">
              {lostWave
                ? `第 ${lostWave} 波失守 · 回营整备`
                : '镇魔营地 · 集结'}
            </p>
            <h2>
              第 <b className="font-mono">{team.wave}</b> 波 ·{' '}
              {invasionWaveName(team.wave)}
            </h2>
            <p>
              {team.realm}难度 ·{' '}
              {team.firstClear ? '可推进个人进度' : '本波为助战'}
              {team.formationName ? ` · ${team.formationName}` : ''}
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => openParty({ kind: 'invasion' })}
          >
            查看队伍
          </Button>
        </header>
        <div className="invasion-operation-footer">
          <p>
            {reason ??
              (total - 1 === waiting
                ? '等待队员备妥'
                : `队员已备妥 ${total - 1 - waiting}/${total - 1}`)}
          </p>
          {team.leader ? (
            <Button
              variant="primary"
              disabled={!open || !!reason}
              loading={busy}
              onClick={start}
            >
              {lostWave === team.wave ? '再战' : '开启'}第 {team.wave} 波
            </Button>
          ) : (
            <Button
              variant={ready ? 'secondary' : 'primary'}
              disabled={!open || busy || !!reason}
              onClick={() => void send({ type: 'ready', ready: !ready })}
            >
              {ready ? '取消备妥' : '我已备妥'}
            </Button>
          )}
        </div>
        <InvasionPreparation
          team={team}
          playerId={playerId}
          currentWave={currentWave}
          enabled={open && !busy}
          send={send}
        />
      </section>
      <AlertDialog.Root handle={infoDialog}>
        {({ payload }) => payload}
      </AlertDialog.Root>
    </>
  );
}
