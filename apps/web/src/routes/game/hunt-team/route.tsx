import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  Disclosure,
  DisclosureSummary,
} from '@app/components/design-system/disclosure';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { huntTargetLabel } from '@app/components/feature/hunts/huntTeamView';
import { useHuntActions } from '@app/components/feature/hunts/useHuntActions';
import { useHuntBattleNavigation } from '@app/components/feature/hunts/useHuntBattleNavigation';
import { useHunts } from '@app/components/feature/hunts/useHunts';
import { useParty } from '@app/components/feature/party/useParty';
import {
  GameSceneFrame,
  GameSceneLoading,
  GameSceneNote,
} from '@app/components/game-shell';
import { GameIcon } from '@app/components/ui/GameIcon';

import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import type { HuntMine } from '@daoyou/contracts/hunts';
import { HUNT_BOSSES } from '@daoyou/game-content/hunts';
import type { HuntEvent, HuntTeam } from '@daoyou/game-domain/hunts';
import { huntMapHref } from '@daoyou/game-rules/hunts';
import { useState } from 'react';

function HuntRealmRange({
  team,
  pending,
  onSave,
}: {
  team: HuntTeam;
  pending: boolean;
  onSave: (minRealm: RealmType, maxRealm: RealmType) => void;
}) {
  const [minRealm, setMinRealm] = useState<RealmType>(team.minRealm);
  const [maxRealm, setMaxRealm] = useState<RealmType>(team.maxRealm);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(minRealm, maxRealm);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="最低境界"
          value={minRealm}
          onValueChange={(value) => setMinRealm(value as RealmType)}
        >
          {REALM_VALUES.map((realm) => (
            <SelectOption key={realm}>{realm}</SelectOption>
          ))}
        </SelectField>
        <SelectField
          label="最高境界"
          value={maxRealm}
          onValueChange={(value) => setMaxRealm(value as RealmType)}
        >
          {REALM_VALUES.map((realm) => (
            <SelectOption key={realm}>{realm}</SelectOption>
          ))}
        </SelectField>
      </div>
      <Button
        type="submit"
        loading={pending}
        disabled={
          REALM_VALUES.indexOf(minRealm) > REALM_VALUES.indexOf(maxRealm) ||
          (minRealm === team.minRealm && maxRealm === team.maxRealm)
        }
      >
        保存境界范围
      </Button>
    </form>
  );
}

export default function HuntTeamPage() {
  const { data, error, actorId, refresh } = useHunts<HuntMine>('/api/hunts/me');
  const feed = useHunts<{ events: HuntEvent[] }>('/api/hunts', 15000);
  const { openParty } = useParty();
  const { act, pending, actionError } = useHuntActions(actorId, refresh);
  const team = data?.team;
  useHuntBattleNavigation(team, actorId, refresh);

  return (
    <GameSceneFrame variant="workflow">
      {actionError ? (
        <GameSceneNote tone="danger">{actionError}</GameSceneNote>
      ) : error || feed.error ? (
        <ContentState kind="error">{error || feed.error}</ContentState>
      ) : null}
      {team?.battleId && team.status === 'in_battle' && (
        <ButtonLink
          variant="primary"
          className="min-h-11"
          href={`/game/combat-v6/hunt/${team.battleId}`}
        >
          返回战斗
        </ButtonLink>
      )}
      {!feed.data ? (
        !feed.error && <GameSceneLoading message="正在探听妖兽行踪……" />
      ) : !feed.data.events.length ? (
        <ContentState kind="empty">暂无可讨伐的目标。</ContentState>
      ) : (
        <ul className="divide-ink-border divide-y" aria-label="当前讨伐目标">
          {feed.data.events.map((event) => (
            <li key={event.id} className="flex items-center gap-3 py-2">
              <GameIcon
                value={HUNT_BOSSES[event.bossId].icon}
                className="text-4xl"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{huntTargetLabel(event)}</p>
                <p className="text-ink-secondary text-sm">
                  {event.locationName}
                </p>
              </div>
              <ButtonLink
                variant="primary"
                className="min-h-11"
                href={huntMapHref(event)}
              >
                前往查看
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-start gap-x-3 text-sm">
        <Button
          variant="secondary"
          className="min-h-11"
          onClick={() => openParty({ kind: 'hunt' })}
        >
          查看队伍
        </Button>
        {team?.leaderId === actorId && team.status === 'assembling' && (
          <Disclosure className="min-w-0 flex-1">
            <DisclosureSummary>
              出战境界 · {team.minRealm}至{team.maxRealm}
            </DisclosureSummary>
            <HuntRealmRange
              key={`${team.id}:${team.minRealm}:${team.maxRealm}`}
              team={team}
              pending={pending}
              onSave={(minRealm, maxRealm) =>
                void act('/api/hunts/teams', {
                  minRealm,
                  maxRealm,
                  eventId: team.event?.id,
                })
              }
            />
          </Disclosure>
        )}
      </div>
    </GameSceneFrame>
  );
}
