import { Drawer } from '@app/components/design-system/drawer';
import { BaixiaoScorecard } from '@app/components/feature/baixiao/BaixiaoScorecard';
import { baixiaoTime } from '@app/components/feature/baixiao/time';
import {
  activityDate,
  weeklyBoardStatus,
} from '@app/components/feature/weekly-activity/schedule';
import { useWeeklyRanking } from '@app/components/feature/weekly-activity/useWeeklyRanking';
import {
  WeeklyBoard,
  WeeklyBoardPending,
  WeeklyLeaderboard,
} from '@app/components/feature/weekly-activity/WeeklyLeaderboard';
import { usePlayerSession } from '@app/lib/resources/player';
import type {
  BaixiaoRankingRow,
  BaixiaoRanking as Ranking,
} from '@daoyou/contracts/baixiao/meet';
import { useState } from 'react';

export function BaixiaoRanking() {
  const player = usePlayerSession();
  const {
    data: ranking,
    previous,
    error,
    retry,
    changePeriod,
  } = useWeeklyRanking<Ranking>('/api/baixiao-meet/ranking', '才子榜');
  const [selection, setSelection] = useState<{
    week: string;
    row: BaixiaoRankingRow;
  } | null>(null);
  const boardControls = {
    name: '才子榜',
    previous,
    onPeriodChange(value: string) {
      setSelection(null);
      changePeriod(value);
    },
  };

  if (!ranking || error)
    return (
      <WeeklyBoard {...boardControls}>
        <WeeklyBoardPending
          name={boardControls.name}
          error={error}
          onRetry={retry}
        />
      </WeeklyBoard>
    );

  const { period } = ranking;
  const state = weeklyBoardStatus(period.state, period.closesAt);
  const selected = selection?.week === period.week ? selection?.row : null;
  return (
    <WeeklyBoard
      {...boardControls}
      heading={{
        date: activityDate(period.week),
        place: '大晋 · 晋京',
        period: state.label,
      }}
    >
      <WeeklyLeaderboard
        status={state.note}
        emptyTitle="该期无人上榜"
        emptyNote="该期尚无通关成绩。"
        emblem="icon:baixiao-pass"
        entries={ranking.rows.map((entry) => ({
          ...entry,
          id: entry.cultivatorId,
          score: baixiaoTime(entry.score.totalMs),
          self: player.data?.activeCultivator?.id === entry.cultivatorId,
        }))}
        mine={{
          rank: ranking.mine?.rank ?? null,
          score: ranking.mine
            ? baixiaoTime(ranking.mine.score.totalMs)
            : undefined,
        }}
        onSelect={(id) => {
          const row = ranking.rows.find((entry) => entry.cultivatorId === id);
          if (row) setSelection({ week: period.week, row });
        }}
      />
      {selected && (
        <Drawer.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) (() => setSelection(null))();
          }}
        >
          <Drawer.Surface
            title="成绩明细"
            header={{
              kind: 'identity',
              name: selected.name,
              detail: (
                <>
                  成绩明细 · 第 <b className="font-mono">{selected.rank}</b> 名
                  {selected.title && <> · {selected.title}</>}
                </>
              ),
            }}
            size="md"
          >
            <BaixiaoScorecard score={selected.score} />
            <p className="text-ink-secondary mt-5 text-sm">
              总用时按十分之一秒比较。同用时答对多者在前，答对数也相同则并列。
            </p>
          </Drawer.Surface>
        </Drawer.Root>
      )}
    </WeeklyBoard>
  );
}
