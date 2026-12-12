import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Notice } from '@app/components/design-system/notice';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { GameIcon } from '@app/components/ui/GameIcon';

import {
  PARTY_CAPACITY,
  PARTY_RECRUITMENT_LABELS,
  PARTY_RECRUITMENT_MINUTES,
  PartyRecruitmentIntentSchema,
  type CurrentParty,
  type PartyCommand,
  type PartyRecruitmentIntent,
  type PartyView,
} from '@daoyou/contracts/party';
import { FORMATIONS } from '@daoyou/game-content/formations';
import { useState } from 'react';
import { PartyFriendInviteDialog } from './PartyFriendInviteDialog';
import { PartyMemberCard } from './PartyMemberCard';
import { PartyPortrait } from './PartyPortrait';
import { useParty, type PartyRecruitmentFocus } from './useParty';
import { usePartyVitals } from './usePartyVitals';

type RosterView = 'members' | 'applications' | 'recruit';
type RosterPrompt =
  | { type: 'invite' }
  | { type: 'leave' }
  | { type: 'member'; userId: string; action?: 'kick' | 'promote' };

const reviewFeedback = {
  accepted: '已同意入队',
  rejected: '已拒绝申请',
  expired: '这条申请已失效',
  cancelled: '道友已撤回申请',
  pending: '',
};

export function PartyRoster({
  party,
  current,
  focus,
  onInspect,
  onOpenFormation,
}: {
  party: PartyView;
  current: CurrentParty;
  focus?: PartyRecruitmentFocus;
  onInspect: (id: string, path: string) => void;
  onOpenFormation: () => void;
}) {
  const { actorId, busy, error, send } = useParty();
  const [view, setView] = useState<RosterView>('members');
  const [prompt, setPrompt] = useState<RosterPrompt>();
  const [note, setNote] = useState('');
  const { roleMismatch, incoming, recruitment } = current;
  const [intent, setIntent] = useState<PartyRecruitmentIntent>(
    recruitment?.intent ?? focus?.kind ?? 'any',
  );
  const captain =
    !roleMismatch &&
    party.members.some(
      (member) =>
        member.userId === party.leaderId && member.cultivatorId === actorId,
    );
  const full = party.members.length >= PARTY_CAPACITY;
  const formation = party.formation?.formationId
    ? FORMATIONS[party.formation.formationId]
    : undefined;
  const ownSeat =
    formation?.seats[party.formation?.seats.indexOf(actorId) ?? -1];
  const activeView = captain ? view : 'members';
  const vitals = usePartyVitals(
    actorId,
    activeView === 'members' && !roleMismatch ? party : undefined,
  );
  const managed =
    captain && prompt?.type === 'member'
      ? party.members.find(
          (member) =>
            member.userId === prompt.userId && member.userId !== party.leaderId,
        )
      : undefined;
  const action = prompt?.type === 'leave' ? 'leave' : prompt?.type === 'member' ? prompt.action : undefined;
  const dismiss = () => {
    if (!busy) setPrompt(undefined);
  };
  const members = [...party.members].sort(
    (a, b) =>
      Number(b.userId === party.leaderId) - Number(a.userId === party.leaderId),
  );

  async function act(command: PartyCommand) {
    setNote('');
    const result = await send(command);
    if (!result) return;
    setPrompt(undefined);
    if (command.type === 'kick' || command.type === 'promote') {
      setNote(command.type === 'kick' ? '已请离队员' : '已委任新队长');
    } else if (
      command.type === 'recruit' ||
      command.type === 'stop-recruiting'
    ) {
      setView('members');
      setNote(command.type === 'recruit' ? '已发到世界传音' : '已停止招募');
    } else if (result.outcome) setNote(reviewFeedback[result.outcome]);
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="队伍成员">
      {activeView !== 'members' && (
        <header className="border-ink-border flex shrink-0 items-center justify-between gap-2 border-b pb-2">
          <h3 className="text-lg font-semibold">
            {activeView === 'applications' ? '入队申请' : '招募道友'}
          </h3>
          <Button
            variant="secondary"
            className="min-h-11"
            onClick={() => setView('members')}
          >
            返回成员
          </Button>
        </header>
      )}
      <div className="battle-scroll min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-2">
        {roleMismatch && (
          <Notice tone="warning">
            本账号的另一位角色在队中。请切回该角色查看传音或处理队务。
          </Notice>
        )}
        {note && (
          <p className="text-teal text-sm" role="status">
            {note}
          </p>
        )}
        {activeView === 'members' && !roleMismatch && (
          <button
            type="button"
            className="party-formation-hud"
            aria-haspopup={full ? 'dialog' : undefined}
            disabled={!full}
            onClick={onOpenFormation}
          >
            <span className="party-formation-hud-mark" aria-hidden="true">
              <GameIcon value="✦" />
            </span>
            <span className="min-w-0 grow">
              <strong className="block text-base">
                {formation?.name ?? '普通阵'}
              </strong>
              {!full ? (
                <span className="block text-sm">满四人可布阵</span>
              ) : ownSeat ? (
                <span className="block text-sm">我的阵位 · {ownSeat.name}</span>
              ) : null}
            </span>
            {full && (
              <span className="party-formation-hud-link">
                <span>{captain ? '布阵' : '查看阵图'}</span>
              </span>
            )}
          </button>
        )}
        {activeView === 'members' && recruitment && !full && (
          <p className="text-teal text-sm">
            招募中 · {PARTY_RECRUITMENT_LABELS[recruitment.intent]}
          </p>
        )}
        {activeView === 'members' ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {members.map((member) => (
              <li
                key={member.cultivatorId}
                className="border-ink-border bg-paper-2/45 min-w-0 rounded-sm border px-3 py-2"
              >
                <PartyMemberCard
                  member={member}
                  captain={member.userId === party.leaderId}
                  self={member.cultivatorId === actorId}
                  online={vitals?.data?.[member.cultivatorId]?.online}
                  sectName={vitals?.data?.[member.cultivatorId]?.sectName}
                  showVitals={!roleMismatch}
                  vitals={
                    vitals?.error
                      ? null
                      : vitals?.data?.[member.cultivatorId]?.vitals
                  }
                  onInspect={
                    roleMismatch
                      ? undefined
                      : () =>
                          onInspect(
                            member.cultivatorId,
                            `/api/parties/members/${member.cultivatorId}/cultivator`,
                          )
                  }
                  onActions={
                    captain && member.userId !== party.leaderId
                      ? () =>
                          setPrompt({ type: 'member', userId: member.userId })
                      : undefined
                  }
                />
              </li>
            ))}
            {Array.from(
              { length: PARTY_CAPACITY - members.length },
              (_, index) => (
                <li
                  key={index}
                  aria-hidden="true"
                  className="border-ink-border text-ink-secondary/75 flex min-h-11 items-center justify-center rounded-sm border border-dashed text-xs"
                >
                  空席
                </li>
              ),
            )}
          </ul>
        ) : activeView === 'applications' ? (
          <>
            {full && incoming.length > 0 && (
              <p className="text-ink-secondary text-sm">
                队伍已满，空出席位后可同意申请。
              </p>
            )}
            {incoming.length === 0 ? (
              <ContentState kind="empty">暂无待审申请。</ContentState>
            ) : (
              <ul className="divide-ink-border divide-y">
                {incoming.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-3 first:pt-0"
                  >
                    <button
                      type="button"
                      className="focus-visible:outline-crimson hover:text-crimson flex min-w-0 flex-1 items-center gap-2 text-left"
                      aria-label={`查看${entry.applicant.name}的名片`}
                      onClick={() =>
                        onInspect(
                          entry.applicant.cultivatorId,
                          `/api/parties/applications/${entry.id}/cultivator`,
                        )
                      }
                    >
                      <PartyPortrait
                        member={entry.applicant}
                        className="border-ink-border bg-paper-2 size-12 overflow-hidden rounded-full border"
                      />
                      <span className="min-w-0 wrap-anywhere">
                        <strong className="block text-sm">
                          {entry.applicant.name}
                        </strong>
                        <span className="text-ink-secondary block text-xs leading-5">
                          {entry.applicant.realm}
                          {entry.applicant.realmStage}
                          {entry.applicant.title &&
                            ` · ${entry.applicant.title}`}
                        </span>
                        <span className="text-ink-secondary block text-xs">
                          {entry.label}
                        </span>
                      </span>
                    </button>
                    <div className="flex shrink-0">
                      <Button
                        variant="primary"
                        className="min-h-11"
                        disabled={busy || full}
                        onClick={() =>
                          void act({ type: 'approve', applicationId: entry.id })
                        }
                      >
                        同意
                      </Button>
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() =>
                          void act({ type: 'reject', applicationId: entry.id })
                        }
                      >
                        拒绝
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void act({ type: 'recruit', partyId: party.id, intent });
            }}
          >
            <SelectField
              label="玩法倾向"
              hint={`发布后会同步到世界传音，有效期 ${PARTY_RECRUITMENT_MINUTES} 分钟。`}
              value={intent}
              onValueChange={(next) =>
                setIntent(PartyRecruitmentIntentSchema.parse(next))
              }
            >
              {PartyRecruitmentIntentSchema.options.map((option) => (
                <SelectOption key={option} value={option}>
                  {PARTY_RECRUITMENT_LABELS[option]}
                </SelectOption>
              ))}
            </SelectField>
            {full && (
              <p className="text-ink-secondary text-sm">
                队伍已满，空出席位后可发布。
              </p>
            )}
            <div className="flex flex-wrap gap-x-2">
              <Button
                type="submit"
                variant="primary"
                className="min-h-11"
                disabled={busy || full}
              >
                {recruitment ? '重新发布' : '发布招募'}
              </Button>
              {recruitment && (
                <Button
                  variant="secondary"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() =>
                    void act({ type: 'stop-recruiting', partyId: party.id })
                  }
                >
                  停止招募
                </Button>
              )}
            </div>
          </form>
        )}
      </div>
      {activeView === 'members' && !roleMismatch && (
        <footer className="border-ink-border flex shrink-0 flex-wrap items-center gap-x-2 border-t pt-2">
          {captain && (
            <>
              {(!full || recruitment) && (
                <Button
                  className="min-h-11"
                  variant="primary"
                  onClick={() => {
                    setIntent(recruitment?.intent ?? focus?.kind ?? 'any');
                    setView('recruit');
                  }}
                >
                  招募
                </Button>
              )}
              <Button
                className="min-h-11"
                variant={incoming.length ? 'primary' : 'secondary'}
                onClick={() => setView('applications')}
              >
                申请
                {incoming.length > 0 && (
                  <>
                    {' '}
                    <b className="font-mono">{incoming.length}</b>
                  </>
                )}
              </Button>
              {!full && (
                <Button
                  className="min-h-11"
                  variant="secondary"
                  onClick={() => setPrompt({ type: 'invite' })}
                >
                  邀请好友
                </Button>
              )}
            </>
          )}
          <Button
            className="ml-auto min-h-11"
            variant="primary"
            disabled={busy}
            onClick={() => setPrompt({ type: 'leave' })}
          >
            离开队伍
          </Button>
        </footer>
      )}
      {prompt?.type === 'invite' && captain && (
        <PartyFriendInviteDialog party={party} onClose={dismiss} />
      )}
      {((prompt?.type === 'leave' && !roleMismatch) || managed) && (
        <AlertDialog.Root
          busy={busy}
          open={true}
          onOpenChange={(open) => {
            if (!open) dismiss();
          }}
        >
          <AlertDialog.Surface
            title={managed ? managed.name : '离开队伍'}
            footer={
              <DialogActions>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  disabled={busy}
                  onClick={dismiss}
                >
                  取消
                </Button>
                {action && (
                  <Button
                    variant="primary"
                    className="min-h-11"
                    loading={busy}
                    onClick={() => {
                      if (action === 'leave')
                        void act({ type: 'leave', partyId: party.id });
                      else if (managed)
                        void act({
                          type: action,
                          partyId: party.id,
                          userId: managed.userId,
                        });
                    }}
                  >
                    {action === 'promote'
                      ? '确认委任'
                      : action === 'kick'
                        ? '确认请离'
                        : '确认离队'}
                  </Button>
                )}
              </DialogActions>
            }
          >
            {error && action && <Notice tone="warning">{error}</Notice>}
            {action ? (
              <p className="text-sm leading-6">
                {action === 'promote'
                  ? `「${managed?.name}」将接任队长，可以布阵和审批入队申请。`
                  : action === 'kick'
                    ? `「${managed?.name}」将离开队伍。`
                    : captain && party.members.length > 1
                      ? '离队后，队长由其他队员接任。'
                      : '确定离开这支队伍？'}
              </p>
            ) : (
              managed && (
                <div className="flex flex-wrap justify-center gap-x-3">
                  <Button
                    className="min-h-11"
                    onClick={() =>
                      setPrompt({
                        type: 'member',
                        userId: managed.userId,
                        action: 'promote',
                      })
                    }
                  >
                    委任队长
                  </Button>
                  <Button
                    className="min-h-11"
                    variant="primary"
                    onClick={() =>
                      setPrompt({
                        type: 'member',
                        userId: managed.userId,
                        action: 'kick',
                      })
                    }
                  >
                    请离队伍
                  </Button>
                </div>
              )
            )}
          </AlertDialog.Surface>
        </AlertDialog.Root>
      )}
    </section>
  );
}
