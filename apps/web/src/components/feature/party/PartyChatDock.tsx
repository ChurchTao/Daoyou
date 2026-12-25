import { FloatingDock } from '@app/components/game-shell/FloatingDock';
import { GameIcon } from '@app/components/ui/GameIcon';
import { useLocation, useSearchParams } from 'react-router';
import { PartyWorkspace } from './PartyWorkspace';
import { useParty, type PartyRecruitmentFocus } from './useParty';

export function PartyChatDock() {
  const { value, unread, drawer, openParty, closeParty } = useParty();
  const { key, pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const id = params.get('partyJoin');
  const hunt = params.get('hunt');
  const focus: PartyRecruitmentFocus | undefined =
    pathname === '/game/ancient-demon-invasion'
      ? { kind: 'invasion' }
      : pathname === '/game/hunt-team' || (pathname === '/game/map-v2' && hunt)
        ? { kind: 'hunt' }
        : pathname === '/game/arena'
          ? { kind: 'arena' }
          : undefined;
  const home = pathname === '/game' || pathname === '/game/';
  const visible =
    !!focus || !!id || (!!value?.party && !value.roleMismatch) || home;
  const localDrawer = drawer?.routeKey === key ? drawer : undefined;
  const open = !!id || !!localDrawer;
  const inBattle = pathname.startsWith('/game/combat-v6/');
  const approvals = value?.incoming.length ?? 0;
  const inviteQuery = new URLSearchParams();
  for (const name of ['kind', 'eventId', 'week', 'recruitmentId']) {
    const value = params.get(name);
    if (value) inviteQuery.set(name, value);
  }
  const invite = id
    ? `/${encodeURIComponent(id)}/preview?${inviteQuery}`
    : undefined;

  function close() {
    closeParty();
    if (id) {
      const next = new URLSearchParams(params);
      for (const name of [
        'partyJoin',
        'kind',
        'eventId',
        'week',
        'recruitmentId',
      ])
        next.delete(name);
      setParams(next, { replace: true });
    }
  }

  if (!visible && !open) return null;

  return (
    <>
      {visible && (
        <FloatingDock
          id="party"
          initialEdge="right"
          initialRatio={0.69}
          label={[
            '队伍',
            ...(unread ? [`${unread > 99 ? '99+' : unread} 条传音`] : []),
            ...(approvals ? [`${approvals} 条待审申请`] : []),
          ].join('，')}
          title="队伍"
          icon={<GameIcon value="👥" className="text-lg grayscale" />}
          hasNotification={approvals > 0}
          notificationCount={unread}
          expanded={open}
          onOpen={() => openParty(focus)}
        />
      )}
      {open && (
        <PartyWorkspace
          key={key}
          home={home}
          initialTab={inBattle ? 'chat' : 'party'}
          invite={invite}
          focus={localDrawer?.focus ?? focus}
          inHuntOverlay={pathname === '/game/map-v2' && !!hunt}
          onClose={close}
        />
      )}
    </>
  );
}
