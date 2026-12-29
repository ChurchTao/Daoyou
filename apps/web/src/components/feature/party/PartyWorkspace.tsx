import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { Tabs } from '@app/components/design-system/tabs';
import { PublicCharacterCardDialog } from '@app/components/feature/character-card/PublicCharacterCardDialog';
import { GameLoadingState } from '@app/components/game-shell';
import { cn } from '@app/lib/cn';
import { PARTY_CAPACITY, type PartyView } from '@daoyou/contracts/party';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AssistantQuickSwitch } from '../assistants/AssistantQuickSwitch';
import { PartyChat } from './PartyChat';
import { PartyFormation } from './PartyFormation';
import { PartyRecruitmentBoard } from './PartyRecruitmentBoard';
import { PartyRoster, type RosterView } from './PartyRoster';
import { useParty, type PartyRecruitmentFocus } from './useParty';

function PartyConversation({ party }: { party: PartyView }) {
  const { actorId, draft, setDraft, setChatVisible } = useParty();
  useEffect(() => {
    setChatVisible(true);
    return () => setChatVisible(false);
  }, [setChatVisible]);
  return (
    <PartyChat
      team={party}
      actorId={actorId}
      draft={draft?.text ?? ''}
      reply={draft?.reply ?? null}
      setDraft={(update) =>
        setDraft((old) => ({
          ...old,
          text: typeof update === 'function' ? update(old.text) : update,
        }))
      }
      setReply={(update) =>
        setDraft((old) => ({
          ...old,
          reply: typeof update === 'function' ? update(old.reply) : update,
        }))
      }
    />
  );
}

export function PartyWorkspace({
  home,
  initialTab,
  invite,
  focus,
  inHuntOverlay,
  onClose,
}: {
  home: boolean;
  initialTab: 'party' | 'chat';
  invite?: string;
  focus?: PartyRecruitmentFocus;
  inHuntOverlay: boolean;
  onClose: () => void;
}) {
  const { actorId, value, error, unread, refresh, busy } = useParty();
  // Workspace mounts on demand. Base UI skips the enter phase if mounted open.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const [selected, setTab] = useState<'party' | 'chat' | 'assistants'>(
    initialTab,
  );
  const [roster, setRoster] = useState<{ partyId: string; view: RosterView }>();
  const [applications, showApplications] = useState(false);
  const [card, setCard] = useState<{ id: string; path: string } | null>(null);
  const [formationView, setFormationView] = useState<{
    partyId: string;
    open: boolean;
  }>();
  const panel = useRef<HTMLDivElement>(null);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const origin = useRef<{
    button: HTMLButtonElement | null;
    top: number;
    roster?: string;
  } | null>(null);
  const party = value?.party;
  const hasParty = !!party && !value.roleMismatch;
  const canAssist =
    home &&
    !invite &&
    !focus &&
    value?.party === null &&
    !value.roleMismatch &&
    !applications;
  const tab =
    (selected === 'assistants' && !canAssist) ||
    (selected === 'chat' && !hasParty)
      ? 'party'
      : selected;
  if (value && tab !== selected) setTab(tab);
  const chat = tab === 'chat';
  const navigationLabel = hasParty ? '队伍与传音' : '队伍与助阵';
  const hasFormationView =
    hasParty &&
    party.members.length === PARTY_CAPACITY &&
    formationView?.partyId === party.id;
  const showingFormation = hasFormationView && formationView.open;
  const captain =
    party?.members.some(
      (member) =>
        member.cultivatorId === actorId && member.userId === party.leaderId,
    ) ?? false;

  const showingApplications = !!value && !party && applications;
  const view =
    hasParty && captain && roster?.partyId === party.id
      ? roster.view
      : 'members';
  const inDetail =
    showingFormation || showingApplications || view !== 'members';

  function rememberList() {
    origin.current = {
      button: trigger.current,
      roster: trigger.current?.dataset.roster,
      top:
        panel.current?.querySelector('[data-scroll-viewport]')?.scrollTop ?? 0,
    };
  }

  function returnToList() {
    if (showingFormation) {
      setFormationView((view) => (view ? { ...view, open: false } : view));
    } else if (view !== 'members') {
      setRoster(undefined);
    } else {
      showApplications(false);
    }
  }

  useLayoutEffect(() => {
    const list = panel.current;
    if (!list || !origin.current) return;
    if (inDetail) {
      if (!showingFormation) {
        list.querySelector('[data-scroll-viewport]')?.scrollTo(0, 0);
        list.focus({ preventScroll: true });
      }
      return;
    }
    const { button, top, roster } = origin.current;
    // The roster actions mount in the drawer footer after its ref attaches.
    if (roster && !footer && hasParty && !chat) return;
    const target = roster
      ? footer?.querySelector<HTMLElement>(`[data-roster="${roster}"]`)
      : button;
    origin.current = null;
    const scroll = list.querySelector('[data-scroll-viewport]');
    if (scroll && target?.isConnected) scroll.scrollTop = top;
    (target?.isConnected ? target : list).focus({ preventScroll: true });
  }, [inDetail, showingFormation, footer, hasParty, chat]);

  const closeLabel =
    focus?.kind === 'hunt'
      ? '返回讨伐'
      : focus?.kind === 'invasion'
        ? '返回营地'
        : focus?.kind === 'arena'
          ? '返回擂台'
          : undefined;

  return (
    <Drawer.Root
      busy={busy}
      open={open}
      onOpenChange={(next, details) => {
        if (!next && inDetail) {
          details.cancel();
          returnToList();
          return;
        }
        setOpen(next);
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClose();
      }}
    >
      <Tabs.Root
        className="contents"
        value={tab}
        onValueChange={(next) => {
          setCard(null);
          setTab(next === 'chat' || next === 'assistants' ? next : 'party');
        }}
      >
        <Drawer.Surface
          title={
            showingFormation
              ? captain
                ? '布阵'
                : '阵图'
              : view === 'applications'
                ? '入队申请'
                : view === 'recruit'
                  ? '招募道友'
                  : hasParty || canAssist
                    ? navigationLabel
                    : !value || party
                      ? '队伍'
                      : applications
                        ? '我的申请'
                        : invite
                          ? '入队邀请'
                          : '队伍'
          }
          closeLabel={inDetail ? '返回' : closeLabel}
          size={showingFormation ? 'lg' : chat ? 'sm' : 'md'}
          layout="workspace"
          bodyLayout="contained"
          backdrop={inHuntOverlay ? 'transparent' : undefined}
          footer={
            hasParty && !chat && !inDetail ? (
              <div
                ref={setFooter}
                className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1"
              />
            ) : undefined
          }
          header={
            (hasParty || canAssist) && !inDetail
              ? {
                  kind: 'navigation',
                  label: navigationLabel,
                  options: [
                    { value: 'party', label: '队伍' },
                    canAssist
                      ? { value: 'assistants', label: '助阵' }
                      : {
                          value: 'chat',
                          label: unread
                            ? `传音（${unread > 99 ? '99+' : unread}）`
                            : '传音',
                        },
                  ],
                }
              : undefined
          }
        >
          <Tabs.Panel
            value={tab}
            className="flex min-h-0 flex-1 flex-col gap-3"
            ref={panel}
            tabIndex={-1}
            onClickCapture={(event) => {
              if (!inDetail && event.target instanceof Element) {
                trigger.current = event.target.closest('button');
              }
            }}
          >
            {error && tab !== 'assistants' && (
              <ContentState
                kind="error"
                action={
                  !value && (
                    <Button variant="secondary" onClick={refresh}>
                      重试
                    </Button>
                  )
                }
              >
                {error}
              </ContentState>
            )}
            {!value ? (
              !error && (
                <GameLoadingState variant="inline" message="正在读取队伍……" />
              )
            ) : tab === 'assistants' ? (
              <AssistantQuickSwitch />
            ) : chat && party ? (
              <PartyConversation key={party.id} party={party} />
            ) : party ? (
              <>
                <div
                  className={cn(
                    'min-h-0 flex-1 flex-col',
                    showingFormation ? 'hidden' : 'flex',
                  )}
                >
                  <PartyRoster
                    key={party.id}
                    party={party}
                    footer={footer}
                    view={view}
                    setView={(next) => {
                      if (next !== 'members') rememberList();
                      setRoster({ partyId: party.id, view: next });
                    }}
                    current={value}
                    focus={focus}
                    onInspect={(id, path) => setCard({ id, path })}
                    onOpenFormation={() => {
                      rememberList();
                      setFormationView({ partyId: party.id, open: true });
                    }}
                  />
                </div>
                {hasFormationView && (
                  <div
                    className={cn(
                      'min-h-0 flex-1 flex-col',
                      showingFormation ? 'flex' : 'hidden',
                    )}
                  >
                    <PartyFormation
                      key={JSON.stringify([
                        party.id,
                        party.revision,
                        party.formation,
                      ])}
                      party={party}
                      editable={captain}
                      visible={showingFormation}
                    />
                  </div>
                )}
              </>
            ) : (
              <PartyRecruitmentBoard
                focus={focus}
                invite={invite}
                applications={applications}
                onToggleApplications={() => {
                  if (applications) returnToList();
                  else {
                    rememberList();
                    showApplications(true);
                  }
                }}
              />
            )}
            {hasParty && !chat && card ? (
              <PublicCharacterCardDialog
                onClose={() => setCard(null)}
                key={card.path}
                id={card.id}
                path={card.path}
              />
            ) : null}
          </Tabs.Panel>
        </Drawer.Surface>
      </Tabs.Root>
    </Drawer.Root>
  );
}
