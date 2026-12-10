import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Pagination } from '@app/components/design-system/pagination';
import { OptionStrip } from '@app/components/design-system/tabs';
import { CombatV6HistoryList } from '@app/components/feature/combat-v6/CombatV6HistoryList';
import { combatV6HistorySources as sources } from '@app/components/feature/combat-v6/presentation';
import { combatV6Request } from '@app/components/feature/combat-v6/request';
import { GameLoadingState, GameSceneFrame } from '@app/components/game-shell';
import { usePlayerSession } from '@app/lib/resources/player';
import type { CombatV6HistoryPage } from '@daoyou/contracts/combat/replays';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';

export default function BattleHistoryRoute() {
  const characterId = usePlayerSession().data?.activeCultivator?.id;
  const [params, setParams] = useSearchParams();
  const source = params.get('source') ?? '';
  const page = Math.min(
    10000,
    Math.max(1, Math.trunc(Number(params.get('page')) || 1)),
  );
  const selected = Object.prototype.hasOwnProperty.call(sources, source)
    ? source
    : '';
  return (
    <GameSceneFrame variant="lite">
      <OptionStrip
        value={selected}
        onValueChange={(value) => setParams(value ? { source: value } : {})}
        options={[
          { label: '全部', value: '' },
          ...Object.entries(sources).map(([value, label]) => ({
            value,
            label,
          })),
        ]}
      />
      <HistoryPage
        key={`${characterId}:${selected}:${page}`}
        source={selected}
        page={page}
        onPage={(next) =>
          setParams({
            ...(selected ? { source: selected } : {}),
            page: String(next),
          })
        }
      />
    </GameSceneFrame>
  );
}
function HistoryPage({
  source,
  page,
  onPage,
}: {
  source: string;
  page: number;
  onPage: (page: number) => void;
}) {
  const [data, setData] = useState<CombatV6HistoryPage>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    void combatV6Request<CombatV6HistoryPage>(
      `/api/combat-v6/replays?page=${page}${source ? `&source=${source}` : ''}`,
      { signal: abort.signal, cache: 'no-store' },
    )
      .then((result) => {
        if (!abort.signal.aborted) setData(result);
      })
      .catch((e: Error) => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [source, page, attempt]);
  if (error)
    return (
      <ContentState
        kind="error"
        action={
          <Button
            onClick={() => {
              setError('');
              setAttempt((n) => n + 1);
            }}
          >
            重试
          </Button>
        }
      >
        战绩读取失败。{error}
      </ContentState>
    );
  if (!data)
    return <GameLoadingState message="正在翻阅战绩……" variant="inline" />;
  return (
    <>
      {!data.items.length ? (
        <ContentState kind={source ? 'no-results' : 'empty'}>
          {source
            ? '此类玩法尚无战绩，试试其他分类。'
            : '尚无战绩，结束斗法后可在此翻阅。'}
        </ContentState>
      ) : (
        <CombatV6HistoryList items={data.items} />
      )}
      <Pagination.Root aria-label="战绩分页" className="pt-3">
        <Pagination.Previous
          disabled={page === 1}
          onClick={() => onPage(page - 1)}
        />
        <Pagination.Count>
          第 <span className="font-mono">{page}</span> 页
        </Pagination.Count>
        <Pagination.Next
          disabled={!data.hasMore}
          onClick={() => onPage(page + 1)}
        />
      </Pagination.Root>
    </>
  );
}
