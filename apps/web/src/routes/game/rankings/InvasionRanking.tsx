import { Drawer } from '@app/components/design-system/drawer';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { CultivatorAvatar } from '@app/components/feature/cultivator/CultivatorAvatar';
import {
  activityDate,
  weeklyBoardStatus,
} from '@app/components/feature/weekly-activity/schedule';
import { useWeeklyRanking } from '@app/components/feature/weekly-activity/useWeeklyRanking';
import {
  WeeklyBoard,
  WeeklyBoardEmpty,
  WeeklyBoardPending,
} from '@app/components/feature/weekly-activity/WeeklyLeaderboard';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import { REALM_VALUES, type RealmType } from '@daoyou/constants/realms';
import type { InvasionRanking as Ranking } from '@daoyou/contracts/invasion';
import { useState } from 'react';
import './invasion-ranking.css';

type TeamScore = Ranking['rows'][number];

function TeamPortrait({
  member,
}: {
  member: TeamScore['participants'][number];
}) {
  return (
    <CultivatorAvatar
      name={member.name}
      gender={member.gender}
      avatarId={member.avatarId}
      size="96"
      lazy
      decorative
      className="invasion-score-portrait"
    />
  );
}

function TeamSeat({
  team,
  own,
  tied,
  onSelect,
}: {
  team: TeamScore;
  own: boolean;
  tied: boolean;
  onSelect: () => void;
}) {
  const champion = team.rank === 1;
  const position = champion
    ? tied
      ? '并列榜首'
      : '榜首'
    : tied
      ? '并列'
      : '名次';
  const credited = new Set(team.members.map((member) => member.cultivatorId));
  const rosterLabel = team.participants
    .map(({ name, title }) => (title ? `${name}「${title}」` : name))
    .join('、');

  return (
    <li>
      <button
        type="button"
        className="invasion-score-seat"
        data-champion={champion || undefined}
        data-podium={team.rank <= 3 || undefined}
        data-own={own || undefined}
        aria-haspopup="dialog"
        aria-label={`第 ${team.rank} 名${tied ? '，并列' : ''}，${rosterLabel}，通关 ${team.wave} 波，查看战绩`}
        onClick={onSelect}
      >
        <span className="invasion-score-place">
          <small>{position}</small>
          <b className="font-mono">{team.rank}</b>
          {own && <span>我的战绩</span>}
        </span>
        <span className="invasion-score-roster">
          {team.participants.map((member) => (
            <span key={member.cultivatorId} className="invasion-score-member">
              <TeamPortrait member={member} />
              <span className="invasion-score-name">
                <strong>{member.name}</strong>
                {member.title && <small>{member.title}</small>}
                {!credited.has(member.cultivatorId) && <small>同场参战</small>}
              </span>
            </span>
          ))}
        </span>
        <span className="invasion-score-result">
          <small>通关波次</small>
          <span>
            <b className="font-mono">{team.wave}</b> 波
          </span>
          <span className="invasion-score-view" aria-hidden="true">
            查看战绩 ›
          </span>
        </span>
      </button>
    </li>
  );
}

export function InvasionRanking() {
  const active = useCultivatorIdentity().data?.cultivator;
  const {
    data: ranking,
    previous,
    error,
    retry,
    changePeriod,
  } = useWeeklyRanking<Ranking>(
    '/api/ancient-demon-invasion/ranking',
    '除魔榜',
  );
  const [filter, setFilter] = useState<RealmType>();
  const [selection, setSelection] = useState<{
    week: string;
    row: TeamScore;
  }>();
  const boardControls = {
    name: '除魔榜',
    previous,
    onPeriodChange(value: string) {
      setSelection(undefined);
      changePeriod(value);
    },
  };

  if (!ranking || error)
    return (
      <>
        <WeeklyBoard {...boardControls}>
          <WeeklyBoardPending
            name={boardControls.name}
            error={error}
            onRetry={retry}
          />
        </WeeklyBoard>
      </>
    );

  const { period } = ranking;
  const detail = selection?.week === period.week ? selection?.row : undefined;
  const state = weeklyBoardStatus(period.state, period.closesAt);
  const myTeam = ranking.rows.find(({ members }) =>
    members.some((m) => m.cultivatorId === active?.id),
  );
  const preferred = REALM_VALUES.find(
    (value) =>
      value === active?.realm &&
      ranking.rows.some((row) => row.realm === value),
  );
  const realm =
    filter ??
    myTeam?.realm ??
    preferred ??
    ranking.rows[0]?.realm ??
    REALM_VALUES[0];
  const rows = ranking.rows.filter((row) => row.realm === realm);
  const counts = new Map<number, number>();
  for (const { rank } of rows) counts.set(rank, (counts.get(rank) ?? 0) + 1);

  return (
    <>
      <WeeklyBoard
        {...boardControls}
        heading={{
          date: activityDate(period.week),
          place: '坠魔谷外围',
          period: state.label,
        }}
      >
        <div className="invasion-score-toolbar">
          <SelectField
            label="挑战境界"
            value={realm}
            containerClassName="min-w-28"
            onValueChange={(v) => setFilter(v as RealmType)}
          >
            {REALM_VALUES.map((value) => (
              <SelectOption key={value}>{value}</SelectOption>
            ))}
          </SelectField>
          <div>
            <p>{state.note}</p>
            {period.state !== 'unavailable' && (
              <p className="invasion-score-mine">
                我的战绩 ·{' '}
                {myTeam?.realm === realm ? (
                  <>
                    第 <b className="font-mono">{myTeam.rank}</b> 名 ·{' '}
                    <b className="font-mono">{myTeam.wave}</b> 波
                  </>
                ) : (
                  '此境未上榜'
                )}
              </p>
            )}
          </div>
        </div>
        {rows.length ? (
          <ol className="invasion-score-list" aria-label={`${realm}组队伍名次`}>
            {rows.map((row) => (
              <TeamSeat
                key={row.id}
                team={row}
                own={myTeam?.id === row.id}
                tied={(counts.get(row.rank) ?? 0) > 1}
                onSelect={() => setSelection({ week: period.week, row })}
              />
            ))}
          </ol>
        ) : (
          <WeeklyBoardEmpty
            title="此境尚无队伍留名"
            emblem="icon:invasion-guard"
          />
        )}
      </WeeklyBoard>
      <Drawer.Root
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) (() => setSelection(undefined))();
        }}
      >
        <Drawer.Surface title="队伍战绩" size="sm">
          {detail && (
            <div className="space-y-4">
              <dl className="border-ink-border bg-paper-2 grid grid-cols-2 gap-3 border-y p-3">
                <div>
                  <dt className="text-ink-secondary text-sm">
                    {detail.realm}组
                  </dt>
                  <dd className="font-semibold">
                    第 <b className="font-mono">{detail.rank}</b> 名
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-secondary text-sm">有效通关</dt>
                  <dd className="text-teal font-semibold">
                    第 <b className="font-mono">{detail.wave}</b> 波
                  </dd>
                </div>
              </dl>
              <div>
                <h3 className="font-semibold">该波参战名单</h3>
                <ul className="divide-ink-border divide-y">
                  {detail.participants.map((m) => {
                    const credited = detail.members.some(
                      ({ cultivatorId }) => cultivatorId === m.cultivatorId,
                    );
                    return (
                      <li
                        key={m.cultivatorId}
                        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-2"
                      >
                        <TeamPortrait member={m} />
                        <div className="min-w-0 break-words">
                          <strong>{m.name}</strong>
                          <p className="text-ink-secondary text-xs">
                            {m.realm}
                            {m.realmStage}
                            {m.title && ` · ${m.title}`}
                          </p>
                        </div>
                        {credited && (
                          <small className="text-teal">计入本条成绩</small>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}
        </Drawer.Surface>
      </Drawer.Root>
    </>
  );
}
