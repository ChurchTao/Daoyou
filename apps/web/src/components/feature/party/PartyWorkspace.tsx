import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { PublicCharacterCardDialog } from '@app/components/feature/character-card/PublicCharacterCardDialog';
import { GameLoadingState } from '@app/components/game-shell';
import { cn } from '@app/lib/cn';
import { PARTY_CAPACITY, type PartyView } from '@daoyou/contracts/party';
import { useEffect, useRef, useState } from 'react';
import { PartyChat } from './PartyChat';
import { PartyFormation } from './PartyFormation';
import { PartyRecruitmentBoard } from './PartyRecruitmentBoard';
import { PartyRoster } from './PartyRoster';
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
  initialTab,
  invite,
  focus,
  inHuntOverlay,
  onClose,
}: {
  initialTab: 'party' | 'chat';
  invite?: string;
  focus?: PartyRecruitmentFocus;
  inHuntOverlay: boolean;
  onClose: () => void;
}) {
  const { actorId, value, error, unread, refresh } = useParty();
  const [tab, setTab] = useState(initialTab);
  const [applications, showApplications] = useState(false);
  const [card, setCard] = useState<{ id: string; path: string } | null>(null);
  const [formationView, setFormationView] = useState<{
    partyId: string;
    open: boolean;
  }>();
  const formationTrigger = useRef<HTMLElement>(null);
  const party = value?.party;
  const hasTabs = !!party && !value.roleMismatch;
  const chat = hasTabs && tab === 'chat';
  const hasFormationView =
    hasTabs &&
    party.members.length === PARTY_CAPACITY &&
    formationView?.partyId === party.id;
  const showingFormation = hasFormationView && formationView.open;
  const captain =
    party?.members.some(
      (member) =>
        member.cultivatorId === actorId && member.userId === party.leaderId,
    ) ?? false;

  function returnToRoster() {
    setFormationView((view) => (view ? { ...view, open: false } : view));
    requestAnimationFrame(() =>
      formationTrigger.current?.focus({ preventScroll: true }),
    );
  }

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
      open={true}
      onOpenChange={(open) => {
        if (!open) (showingFormation ? returnToRoster : onClose)();
      }}
    >
      <Tabs.Root
        className="contents"
        value={tab}
        onValueChange={(next) => {
          setCard(null);
          setTab(next === 'chat' ? 'chat' : 'party');
        }}
      >
        <Drawer.Surface
          title={
            showingFormation
              ? captain
                ? '布阵'
                : '阵图'
              : !value || party
                ? '队伍'
                : applications
                  ? '我的申请'
                  : invite
                    ? '入队邀请'
                    : '队伍'
          }
          closeLabel={showingFormation ? '返回队伍' : closeLabel}
          size={showingFormation ? 'lg' : 'md'}
          className={cn(
            'party-drawer min-h-[min(26rem,calc(var(--overlay-viewport-height,100dvh)*0.86))]',
            showingFormation
              ? 'max-md:h-[calc(var(--overlay-viewport-height,100dvh)*0.94)] max-md:max-h-[calc(var(--overlay-viewport-height,100dvh)*0.94)]'
              : 'max-h-[calc(var(--overlay-viewport-height,100dvh)*0.86)]',
          )}
          bodyClassName="flex flex-col overflow-hidden pt-2"
          backdropClassName={inHuntOverlay ? 'bg-transparent' : undefined}
          headerContent={
            hasTabs && !showingFormation ? (
              <TabStrip
                label="队伍与传音"
                className="[&_button]:min-h-11 [&_button]:pb-0"
                options={[
                  { value: 'party', label: '队伍' },
                  {
                    value: 'chat',
                    label: unread
                      ? `传音（${unread > 99 ? '99+' : unread}）`
                      : '传音',
                  },
                ]}
              />
            ) : undefined
          }
        >
          <Tabs.Panel
            value={tab}
            className="flex min-h-0 flex-1 flex-col gap-3"
            data-party-tab={chat ? 'chat' : 'party'}
          >
            {error && (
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
                    current={value}
                    focus={focus}
                    onInspect={(id, path) => setCard({ id, path })}
                    onOpenFormation={() => {
                      formationTrigger.current =
                        document.activeElement instanceof HTMLElement
                          ? document.activeElement
                          : null;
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
                onToggleApplications={() => showApplications(!applications)}
              />
            )}
            {hasTabs && !chat && card ? (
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
