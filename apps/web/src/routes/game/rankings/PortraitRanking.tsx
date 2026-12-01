import { AvatarGallery } from '@app/components/feature/avatar/AvatarGallery';
import { AvatarLikeControl } from '@app/components/feature/avatar/AvatarLikeControl';
import { useAvatarLikeRevision } from '@app/components/feature/avatar/avatarLikeState';
import { CharacterCardContent } from '@app/components/feature/character-card/CharacterCardContent';
import { CharacterCardDialog } from '@app/components/feature/character-card/CharacterCardDialog';
import {
  AvatarArtwork,
  CultivatorAvatar,
} from '@app/components/feature/cultivator/CultivatorAvatar';
import { GameLoadingState } from '@app/components/game-shell';
import { InkButton } from '@app/components/ui/InkButton';
import { InkNotice } from '@app/components/ui/InkNotice';
import { apiFetch } from '@app/lib/api/fetch';
import { useAuth } from '@app/lib/auth/useAuth';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import type { ApiSuccess } from '@daoyou/contracts/http';
import type { AvatarSize } from '@daoyou/contracts/player/avatar';
import type {
  PortraitRanking as Board,
  PortraitRankingEntry,
} from '@daoyou/contracts/rankings';
import { useCallback, useEffect, useRef, useState } from 'react';
import './portrait-ranking.css';

const PAGE_SIZE = 20;
const STUDIO = '/game/portrait?from=ranking';

function PortraitSeat({
  entry,
  imageSize,
  compactCount,
  readAt,
  onZoom,
  onCard,
  onStale,
}: {
  entry: PortraitRankingEntry;
  imageSize: AvatarSize | undefined;
  compactCount: boolean;
  readAt: number;
  onZoom: () => void;
  onCard: () => void;
  onStale: (message: string) => void;
}) {
  return (
    <li className="portrait-seat" data-rank={entry.rank}>
      <span className="portrait-seat-position">
        <span className="sr-only">第</span>
        <b className="font-mono">{entry.rank}</b>
        <span className="sr-only">名</span>
      </span>
      <button
        type="button"
        className="portrait-seat-art"
        aria-haspopup="dialog"
        aria-label={`查看第 ${entry.rank} 名，${entry.name}的墨像`}
        onClick={onZoom}
      >
        {imageSize && (
          <CultivatorAvatar
            {...entry}
            size={imageSize}
            lazy={entry.rank > 3}
            decorative
          />
        )}
      </button>
      <div className="portrait-seat-caption">
        <button
          type="button"
          className="portrait-seat-name"
          aria-haspopup="dialog"
          aria-label={`查看${entry.name}的名片`}
          title={entry.name}
          onClick={onCard}
        >
          {entry.name}
        </button>
        <AvatarLikeControl
          avatarId={entry.avatarId}
          cultivatorId={entry.cultivatorId}
          data={entry}
          source="ranking"
          readAt={readAt}
          onStale={onStale}
          className="justify-items-end"
          compactCount={compactCount}
        />
      </div>
    </li>
  );
}

export function PortraitRanking() {
  const viewerId = useAuth().user?.id;
  const identity = useCultivatorIdentity().data?.cultivator;
  const likeRevision = useAvatarLikeRevision();
  const [snapshot, setSnapshot] = useState<{
    viewerId: string;
    data: Board;
    readAt: number;
  }>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<{
    mode: 'zoom' | 'card';
    entry: PortraitRankingEntry;
  }>();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [registerColumns, setRegisterColumns] = useState<1 | 3 | 4 | 5>();
  const listHeading = useRef<HTMLHeadingElement>(null);
  const observeRanking = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width } = entry.contentRect;
      if (width >= 864) setRegisterColumns(5);
      else if (width >= 704) setRegisterColumns(4);
      else if (width >= 552) setRegisterColumns(3);
      else setRegisterColumns(1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!viewerId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const readAt = performance.now();
    let holdTimer: number | undefined;
    async function load(id: string) {
      try {
        const response = await apiFetch('/api/rankings/portraits', {
          signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('颜值榜暂时无法读取。');
        const result: ApiSuccess<Board> = await response.json();
        if (signal.aborted) return;
        const apply = () => {
          if (signal.aborted) return;
          setSnapshot({ viewerId: id, data: result.data, readAt });
          setError('');
        };
        const delay = (likeRevision?.holdRankingUntil ?? 0) - performance.now();
        if (delay > 0) holdTimer = window.setTimeout(apply, delay);
        else apply();
      } catch {
        if (!signal.aborted) setError('颜值榜暂时无法读取。');
      }
    }
    void load(viewerId);
    return () => {
      controller.abort();
      window.clearTimeout(holdTimer);
    };
  }, [viewerId, likeRevision, attempt]);

  const result = snapshot?.viewerId === viewerId ? snapshot : undefined;
  const { entries = [], mine } = result?.data ?? {};
  const pageCount = Math.max(1, Math.ceil((entries.length - 3) / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const galleryColumns = registerColumns === 1 ? undefined : registerColumns;
  const registerImageSize = registerColumns && (galleryColumns ? '384' : '96');
  const retry = () => {
    setError('');
    setAttempt((previous) => previous + 1);
  };
  const seat = (entry: PortraitRankingEntry) => {
    const featured = entry.rank <= 3;
    return (
      <PortraitSeat
        key={entry.avatarId}
        entry={entry}
        imageSize={featured ? '384' : registerImageSize}
        compactCount={featured || galleryColumns !== undefined}
        readAt={result?.readAt ?? 0}
        onZoom={() => setSelection({ mode: 'zoom', entry })}
        onCard={() => setSelection({ mode: 'card', entry })}
        onStale={(message) => {
          setNotice(message);
          retry();
        }}
      />
    );
  };

  return (
    <section
      ref={observeRanking}
      className="portrait-ranking"
      data-gallery-columns={galleryColumns}
      aria-labelledby="portrait-ranking-title"
    >
      <header className="portrait-ranking-heading">
        <h2 id="portrait-ranking-title">颜值榜</h2>
        {entries.length > 0 && <p>以墨像获赞数取前 100 幅。</p>}
      </header>
      {error && (
        <InkNotice tone="warning">
          {error}{' '}
          <InkButton className="min-h-11" onClick={retry}>
            重试
          </InkButton>
        </InkNotice>
      )}
      {notice && (
        <p role="status" className="text-ink-secondary text-sm">
          {notice}
        </p>
      )}
      {!result && !error && (
        <GameLoadingState variant="inline" message="正在展卷……" />
      )}
      {entries.length > 0 ? (
        <ol className="portrait-featured portrait-gallery" aria-label="前三名">
          {entries.slice(0, 3).map(seat)}
        </ol>
      ) : result ? (
        <div className="portrait-ranking-empty">
          <h3>此卷尚无墨像</h3>
          <p>启用墨像后，从道友名片获得第一赞即可参榜。</p>
        </div>
      ) : null}

      {mine && (
        <section className="portrait-ranking-self" aria-label="我的墨像">
          <div className="portrait-ranking-self-summary">
            <h3>我的墨像</h3>
            {mine.bestRank !== null ? (
              <p>
                上榜 <b>{mine.rankedWorks}</b> 幅 · 最高第{' '}
                <b>{mine.bestRank}</b> 名
              </p>
            ) : (
              <p>{mine.hasCollection ? '尚未进入前 100' : '尚无收藏'}</p>
            )}
            {mine.active && (
              <p>
                当前墨像 · <b>{mine.active.likeCount}</b> 赞
                {mine.active.rank !== null && (
                  <>
                    {' '}
                    · 第 <b>{mine.active.rank}</b> 名
                  </>
                )}
              </p>
            )}
          </div>
          {mine.hasCollection ? (
            <InkButton
              className="min-h-11"
              disabled={!identity?.id}
              onClick={() => setGalleryOpen(true)}
            >
              {mine.active ? '头像收藏' : '选用墨像'}
            </InkButton>
          ) : (
            <InkButton className="min-h-11" variant="primary" href={STUDIO}>
              前往写影阁
            </InkButton>
          )}
        </section>
      )}
      {entries.length > 3 && (
        <section
          className="portrait-register"
          aria-labelledby="portrait-register-title"
        >
          <header>
            <h3 id="portrait-register-title" ref={listHeading} tabIndex={-1}>
              墨像名录
            </h3>
            <span>
              第 {(currentPage - 1) * PAGE_SIZE + 4}–
              {Math.min(entries.length, currentPage * PAGE_SIZE + 3)} 名
            </span>
          </header>
          <ol
            className={
              galleryColumns ? 'portrait-gallery' : 'portrait-register-list'
            }
            start={(currentPage - 1) * PAGE_SIZE + 4}
          >
            {entries
              .slice(
                (currentPage - 1) * PAGE_SIZE + 3,
                currentPage * PAGE_SIZE + 3,
              )
              .map(seat)}
          </ol>
          {pageCount > 1 && (
            <nav className="portrait-ranking-pages" aria-label="墨像名录分页">
              <InkButton
                className="min-h-11"
                variant="secondary"
                disabled={currentPage === 1}
                onClick={() => {
                  setPage(currentPage - 1);
                  listHeading.current?.focus();
                }}
              >
                上一页
              </InkButton>
              <span className="font-mono">
                {currentPage} / {pageCount}
              </span>
              <InkButton
                className="min-h-11"
                variant="secondary"
                disabled={currentPage === pageCount}
                onClick={() => {
                  setPage(currentPage + 1);
                  listHeading.current?.focus();
                }}
              >
                下一页
              </InkButton>
            </nav>
          )}
        </section>
      )}
      {selection?.mode === 'card' && (
        <CharacterCardDialog onClose={() => setSelection(undefined)}>
          <CharacterCardContent id={selection.entry.cultivatorId} />
        </CharacterCardDialog>
      )}
      {selection?.mode === 'zoom' && (
        <CharacterCardDialog
          title={`${selection.entry.name}的墨像`}
          closeLabel="返回颜值榜"
          onClose={() => setSelection(undefined)}
        >
          <AvatarArtwork
            id={selection.entry.avatarId}
            size="384"
            alt={`${selection.entry.name}的墨像`}
            className="mx-auto aspect-square w-full max-w-96"
          />
        </CharacterCardDialog>
      )}
      {galleryOpen && identity?.id && (
        <AvatarGallery
          cultivator={{ ...identity, id: identity.id }}
          studioHref={STUDIO}
          onClose={() => setGalleryOpen(false)}
          onEquipped={retry}
          onCollectionChanged={retry}
        />
      )}
    </section>
  );
}
