import { useParty } from '@app/components/feature/party/useParty';
import { useInkUI } from '@app/components/providers/useInkUI';
import { InkButton } from '@app/components/ui';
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
  const { openDialog } = useInkUI();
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
    openDialog({
      title: '提前开阵？',
      content: `还有 ${waiting} 名队员未备妥。`,
      confirmLabel: '直接开阵',
      cancelLabel: '再等等',
      onConfirm: async () => {
        await send({ type: 'start' });
      },
    });
  };
  return (
    <section className="invasion-operations" aria-label="镇魔营地备战">
      <header className="invasion-wave-banner">
        <div>
          <p className="invasion-eyebrow">
            {lostWave ? `第 ${lostWave} 波失守 · 回营整备` : '镇魔营地 · 集结'}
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
        <InkButton
          variant="secondary"
          onClick={() => openParty({ kind: 'invasion' })}
        >
          查看队伍
        </InkButton>
      </header>
      <div className="invasion-operation-footer">
        <p>
          {reason ??
            (total - 1 === waiting
              ? '等待队员备妥'
              : `队员已备妥 ${total - 1 - waiting}/${total - 1}`)}
        </p>
        {team.leader ? (
          <InkButton
            variant="primary"
            disabled={!open || !!reason}
            pending={busy}
            onClick={start}
          >
            {lostWave === team.wave ? '再战' : '开启'}第 {team.wave} 波
          </InkButton>
        ) : (
          <InkButton
            variant={ready ? 'secondary' : 'primary'}
            disabled={!open || busy || !!reason}
            onClick={() => void send({ type: 'ready', ready: !ready })}
          >
            {ready ? '取消备妥' : '我已备妥'}
          </InkButton>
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
  );
}
