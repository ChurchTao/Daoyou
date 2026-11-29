import { AvatarLikeControl } from '@app/components/feature/avatar/AvatarLikeControl';
import {
  AvatarArtwork,
  CultivatorAvatar,
  RoundCultivatorAvatar,
} from '@app/components/feature/cultivator/CultivatorAvatar';
import { tierColorMap } from '@app/components/ui/inkBadgeTiers';
import type { CharacterCard } from '@daoyou/contracts/player/card';
import { useId, useState, type KeyboardEvent } from 'react';
import { MeritStamp } from '../merit/MeritStamp';
import { CharacterCardDialog } from './CharacterCardDialog';
import { CardPageContent } from './CharacterCardPages';

const pages = ['基本', '装备', '功法', '炼体', '根基'] as const;
export type CardPage = (typeof pages)[number];

export function CharacterCardView({
  card,
  readAt,
  onAvatarStale,
}: {
  card: CharacterCard;
  readAt: number;
  onAvatarStale?: (message: string) => void;
}) {
  const [page, setPage] = useState<CardPage>('基本');
  const [portraitOpen, setPortraitOpen] = useState(false);
  const id = useId();
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = {
      ArrowDown: (index + 1) % pages.length,
      ArrowUp: (index + pages.length - 1) % pages.length,
      Home: 0,
      End: pages.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPage(pages[next]);
    event.currentTarget.parentElement?.querySelectorAll('button')[next].focus();
  }

  return (
    <article className="text-ink text-sm">
      <header className="character-card-summary">
        <RoundCultivatorAvatar
          avatarId={card.avatarId}
          gender={card.gender}
          name={card.name}
          size="96"
          action={{
            kind: 'zoom',
            label: `查看${card.name}的头像大图`,
            onClick: () => setPortraitOpen(true),
          }}
          className="size-[4.5rem] sm:size-[5.25rem]"
        />
        <div className="character-card-identity">
          <div className="flex items-end gap-1.5 md:gap-2.5">
            <h3>{card.name}</h3>
            {card.sponsorshipTier && (
              <MeritStamp tier={card.sponsorshipTier} besideName />
            )}
          </div>
          {card.title && <p className="character-card-title">{card.title}</p>}
          <p className="character-card-affiliation">
            <span className={tierColorMap[card.realm]}>
              {card.realm}
              {card.realmStage}
            </span>
            <span className="text-ink-secondary">
              {card.sectName ?? '散修'}
            </span>
          </p>
        </div>
        {card.avatarId && card.avatarLikes && (
          <AvatarLikeControl
            key={card.avatarId}
            avatarId={card.avatarId}
            cultivatorId={card.id}
            source="card"
            data={card.avatarLikes}
            readAt={readAt}
            onStale={onAvatarStale}
            layout="stacked"
            className="character-card-likes justify-items-center"
          />
        )}
      </header>
      <div className="character-card-pages">
        <div
          className="character-card-rail"
          aria-label="名片资料"
          role="tablist"
          aria-orientation="vertical"
        >
          {pages.map((p, i) => (
            <button
              key={p}
              type="button"
              id={id + '-tab-' + p}
              role="tab"
              aria-controls={id + '-panel'}
              aria-selected={p === page}
              tabIndex={p === page ? 0 : -1}
              onKeyDown={(e) => moveTab(e, i)}
              onClick={() => setPage(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <div
          key={page}
          role="tabpanel"
          id={id + '-panel'}
          aria-labelledby={id + '-tab-' + page}
          tabIndex={0}
          className="character-card-panel battle-scroll min-w-0 space-y-4 overflow-y-auto overscroll-contain pt-1 pr-3 pb-2"
        >
          <CardPageContent card={card} page={page} />
        </div>
      </div>
      {portraitOpen ? (
        <CharacterCardDialog
          title={`${card.name}的头像`}
          closeLabel="返回名片"
          onClose={() => setPortraitOpen(false)}
        >
          {card.avatarId ? (
            <AvatarArtwork
              id={card.avatarId}
              size="384"
              alt={`${card.name}的墨像`}
              className="mx-auto aspect-square w-full max-w-96"
            />
          ) : (
            <CultivatorAvatar
              {...card}
              className="mx-auto flex aspect-square w-full max-w-96"
            />
          )}
        </CharacterCardDialog>
      ) : null}
    </article>
  );
}
