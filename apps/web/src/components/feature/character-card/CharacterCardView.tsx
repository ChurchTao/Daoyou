import { Badge } from '@app/components/design-system/badge';
import { tierColorMap } from '@app/components/design-system/badge-colors';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Tabs } from '@app/components/design-system/tabs';
import { AvatarLikeControl } from '@app/components/feature/avatar/AvatarLikeControl';
import {
  AvatarArtwork,
  CultivatorAvatar,
  RoundCultivatorAvatar,
} from '@app/components/feature/cultivator/CultivatorAvatar';
import type { CharacterCard } from '@daoyou/contracts/player/card';
import { useState } from 'react';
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
            <Badge className={tierColorMap[card.realm]}>
              {card.realm}
              {card.realmStage}
            </Badge>
            <Badge>{card.sectName ?? '散修'}</Badge>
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
      <Tabs.Root
        orientation="vertical"
        value={page}
        onValueChange={(value) => setPage(value as CardPage)}
        className="character-card-pages"
      >
        <Tabs.List className="character-card-rail" aria-label="名片资料">
          {pages.map((entry) => (
            <Tabs.Tab key={entry} value={entry}>
              {entry}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {pages.map((entry) => (
          <Tabs.Panel
            key={entry}
            value={entry}
            className="character-card-panel min-h-0 min-w-0"
          >
            <VerticalScroll
              label={entry}
              className="h-full"
              contentClassName="space-y-4 pt-1 pr-3 pb-2"
            >
              <CardPageContent card={card} page={entry} />
            </VerticalScroll>
          </Tabs.Panel>
        ))}
      </Tabs.Root>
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
