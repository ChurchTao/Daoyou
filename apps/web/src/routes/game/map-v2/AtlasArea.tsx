import { Badge } from '@app/components/design-system/badge';
import { ContentState } from '@app/components/design-system/content-state';
import { Drawer } from '@app/components/design-system/drawer';
import { LocalMapCanvas } from '@app/components/feature/map/LocalMapCanvas';
import {
  LocalMapText,
  LocalMapToolbar,
} from '@app/components/feature/map/LocalMapChrome';
import type {
  LocalMapController,
  LocalMapMarker,
} from '@app/components/feature/map/LocalMapRuntime';
import { buildMapLocationActions } from '@app/components/feature/map/mapActions';
import {
  MapDirectoryLocation,
  MapLocationDrawer,
} from '@app/components/feature/map/MapLocationDrawer';
import { storyPassageActor } from '@app/components/feature/story/storyPassageActor';
import {
  StoryPassageAction,
  StoryPassageDetail,
} from '@app/components/feature/story/StoryPassageDetail';
import { GameTaskIndicator } from '@app/components/game-shell/GameTaskIndicator';
import { useGameSettings } from '@app/lib/game-setting';
import { usePlayerSession } from '@app/lib/resources/player';
import { useStory } from '@app/lib/story/useStory';
import {
  getMapAreaContent,
  getMapPassage,
} from '@daoyou/game-content/world/map';
import type { StoryView } from '@daoyou/game-domain/story';
import { storySceneOpen } from '@daoyou/game-domain/story/gates';
import type {
  MapAreaPlace,
  MapNode,
  MapPassage,
  WorldMapLocation,
} from '@daoyou/game-domain/world/map';
import { sameMapPlace } from '@daoyou/game-domain/world/map';
import {
  getAtlasAreaLocations,
  getAtlasRegion,
  getAtlasShortName,
} from '@daoyou/game-rules/world/atlas';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { atlasAreaHref } from './areaNavigation';
import { AtlasNodePanel } from './AtlasNodePanel';

const directoryLabel = '地点名录';

export function AtlasArea({
  area,
  params,
  node,
}: {
  area: MapNode;
  params: URLSearchParams;
  node?: WorldMapLocation;
}) {
  const navigate = useNavigate();
  const { story } = useStory();
  const player = usePlayerSession();
  const { mapMode } = useGameSettings();
  const [requestedDirectory, setDirectoryOpen] = useState(false);
  const controller = useRef<LocalMapController | null>(null);
  const directoryEntry = useRef<{ id: string; top: number } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const returnFocus = useRef<HTMLButtonElement>(null);
  const content = getMapAreaContent(area.id);
  const artwork = content?.artwork;
  const placeId = params.get('place') ?? params.get('site');
  const selectedPlace = content?.places.find(({ id }) => id === placeId);
  const selectedId = node?.id ?? selectedPlace?.id ?? null;
  const directoryOpen = requestedDirectory && selectedId === null;
  const activeLocation = story?.location;
  const storyPlaceId =
    activeLocation?.kind === 'area' && activeLocation.areaId === area.id
      ? activeLocation.placeId
      : undefined;
  const storyOnly = !storySceneOpen(story?.unlocked, 'map');
  const passage = story?.passage && getMapPassage(story.passage.id);
  const directions = story?.passage?.hint;
  const source =
    !node &&
    directions &&
    activeLocation?.kind === 'area' &&
    activeLocation.areaId === area.id &&
    activeLocation.placeId === params.get('from')
      ? content?.places.find(({ id }) => id === activeLocation.placeId)
      : undefined;
  const storyAtPlace =
    story &&
    selectedPlace &&
    activeLocation &&
    sameMapPlace(activeLocation, {
      kind: 'area',
      areaId: area.id,
      placeId: selectedPlace.id,
    })
      ? story
      : undefined;
  const region = getAtlasRegion(area);

  const gameplay = source || storyOnly ? [] : getAtlasAreaLocations(area.id);
  const hasLocalPlay =
    !source &&
    !storyOnly &&
    (area.market_config?.enabled || area.wild_encounter_id);
  const entries = [
    ...(content?.places ?? []).map((place) => ({
      id: place.id,
      label: place.name,
      note: place.description,
      kind: 'place' as const,
    })),
    ...(hasLocalPlay ? [area, ...gameplay] : gameplay).map((location) => ({
      id: location.id,
      label:
        location.id === area.id && area.market_config?.enabled
          ? '当地坊市'
          : getAtlasShortName(location),
      note: location.description,
      kind: 'node' as const,
    })),
  ];

  const markers = entries.flatMap<LocalMapMarker>((entry) => {
    const anchor = artwork?.anchors[entry.id];
    if (!anchor) return [];
    return [
      {
        id: entry.id,
        label:
          entry.id === source?.id ? `${entry.label} · 当前位置` : entry.label,
        x: anchor[0],
        y: anchor[1],
        current: entry.id === storyPlaceId,
        locked: false,
        selectable: true,
      },
    ];
  });
  const view = {
    markers,
    selectedId,
    blocked: directoryOpen || selectedId !== null,
  };

  useEffect(() => {
    if (selectedId !== null) return;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      if (target.isConnected) target.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedId]);

  const areaId = area.id;
  const areaHref = atlasAreaHref(params, { area: areaId, from: source?.id });
  const placeHref = (id: string) =>
    atlasAreaHref(params, { area: areaId, place: id });
  const backAction = source
    ? {
        label: `回到${source.name}`,
        onBack: () => navigate(placeHref(source.id)),
      }
    : storyOnly && story
      ? {
          label: '回主线地点',
          onBack: () => navigate(story.href, { replace: true }),
        }
      : {
          label: `返回${region?.name ?? '世界舆图'}`,
          onBack: () =>
            navigate(
              atlasAreaHref(params, { region: region?.id, nodeId: areaId }),
            ),
        };
  const closeLocation = () => navigate(areaHref, { replace: true });
  const selectLocation = (id: string, trigger?: HTMLButtonElement) => {
    const entry = entries.find((item) => item.id === id);
    if (!entry) return;
    if (directoryOpen) {
      directoryEntry.current = {
        id,
        top: list.current?.parentElement?.scrollTop ?? 0,
      };
    } else returnFocus.current = trigger ?? null;
    navigate(
      atlasAreaHref(
        params,
        entry.kind === 'place'
          ? { area: areaId, site: id, from: source?.id }
          : { area: areaId, nodeId: id },
      ),
    );
  };
  const launch = (href: string) =>
    navigate(href, { state: { mapReturnTo: `/game/map-v2?${params}` } });
  const missingPlace = placeId && !selectedPlace && !node;
  const storyPlace = content?.places.find(({ id }) => id === storyPlaceId);
  const status = missingPlace ? (
    <div className="bg-paper/95 mx-auto mb-2 w-fit">
      <ContentState kind="no-results">
        未找到该地点，请从地点名录选择。
      </ContentState>
    </div>
  ) : storyPlace ? (
    <GameTaskIndicator />
  ) : null;

  const directory = entries.length ? (
    <ul
      ref={list}
      aria-label={directoryLabel}
      className="divide-ink/10 divide-y divide-dashed"
    >
      {entries.map((entry) => (
        <li key={entry.id}>
          <button
            type="button"
            data-entry={entry.id}
            aria-current={entry.id === storyPlaceId ? 'location' : undefined}
            aria-pressed={entry.id === selectedId}
            className="hover:bg-ink/5 focus-visible:outline-crimson flex min-h-12 w-full items-center gap-3 px-2 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
            onClick={(event) => selectLocation(entry.id, event.currentTarget)}
          >
            <span
              aria-hidden="true"
              className="bg-crimson size-2 shrink-0 rounded-full"
            />
            <span className="min-w-0 flex-1">
              <strong className="text-sm">{entry.label}</strong>
              {entry.id === source?.id ? (
                <Badge tone="accent" className="ml-1">
                  当前位置
                </Badge>
              ) : entry.id === storyPlaceId ? (
                <Badge tone="accent" className="ml-1">
                  主线地点
                </Badge>
              ) : null}
              <span className="text-ink-secondary mt-0.5 block text-xs leading-5">
                {entry.note}
              </span>
            </span>
            <span aria-hidden="true" className="text-ink-secondary">
              →
            </span>
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <ContentState kind="empty">此地尚无可到访的地点。</ContentState>
  );
  const canvasArtwork = mapMode === 'atlas' ? artwork : undefined;
  const mapTitle = source ? (artwork?.title ?? area.name) : area.name;
  return (
    <div className="bg-paper absolute inset-0 overflow-hidden">
      {canvasArtwork ? (
        <LocalMapCanvas
          title={mapTitle}
          backAction={backAction}
          image={`/assets/maps/${canvasArtwork.file}`}
          alt={canvasArtwork.alt}
          aspectRatio={3 / 2}
          mapLabel="区域舆图"
          directoryLabel={directoryLabel}
          entryMarkerId={storyPlaceId}
          showOverviewOnMobile={Boolean(source)}
          status={status}
          view={view}
          controller={controller}
          fallback={directory}
          onSelect={selectLocation}
          onClear={closeLocation}
          onOpenDirectory={() => setDirectoryOpen(true)}
          onError={() => setDirectoryOpen(false)}
        />
      ) : (
        <>
          <LocalMapToolbar
            title={mapTitle}
            backAction={backAction}
            mapMode={artwork ? mapMode : undefined}
          />
          <LocalMapText footer={!view.blocked ? status : null}>
            {directory}
          </LocalMapText>
        </>
      )}
      {canvasArtwork ? (
        <Drawer.Root
          open={directoryOpen}
          onOpenChange={(open) => {
            if (!open) setDirectoryOpen(false);
          }}
        >
          <Drawer.Surface
            title={directoryLabel}
            initialFocus={() => {
              const origin = directoryEntry.current;
              const scroll = list.current?.parentElement;
              if (!origin || !scroll) return true;
              directoryEntry.current = null;
              scroll.scrollTop = origin.top;
              return (
                scroll.querySelector<HTMLButtonElement>(
                  `[data-entry="${CSS.escape(origin.id)}"]`,
                ) ?? true
              );
            }}
            layout="workspace"
            size="sm"
            backdrop="map"
          >
            {directory}
          </Drawer.Surface>
        </Drawer.Root>
      ) : null}
      {node ? (
        <Drawer.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) closeLocation();
          }}
        >
          <Drawer.Surface
            title={node.name}
            closeLabel={requestedDirectory ? '返回' : '收起'}
            size="sm"
            backdrop="map"
          >
            <AtlasNodePanel
              location={node}
              actions={buildMapLocationActions(
                node,
                player.data?.activeCultivator?.sectId ?? null,
                launch,
              )}
            />
          </Drawer.Surface>
        </Drawer.Root>
      ) : source && selectedPlace ? (
        <Drawer.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) closeLocation();
          }}
        >
          <Drawer.Surface
            key={selectedPlace.id}
            title={selectedPlace.name}
            closeLabel={requestedDirectory ? '返回' : '收起'}
            description={selectedPlace.description}
            size="sm"
            backdrop="map"
          >
            {story &&
            passage?.to.kind === 'area' &&
            passage.to.areaId === area.id &&
            passage.to.placeId === selectedPlace.id ? (
              <StoryPassageAction story={story} passage={passage} />
            ) : (
              <p className="text-ink-secondary text-sm leading-7">
                {selectedPlace.id === source.id
                  ? '你正在这里看图。'
                  : '从出发地的通路无法直达这里。'}
              </p>
            )}
          </Drawer.Surface>
        </Drawer.Root>
      ) : selectedPlace ? (
        <MapDirectoryLocation active={requestedDirectory}>
          <AtlasPlaceOccupants
            key={selectedPlace.id}
            place={selectedPlace}
            onClose={closeLocation}
            story={storyAtPlace}
            journey={
              storyAtPlace?.passage && passage
                ? { story: storyAtPlace, passage }
                : undefined
            }
          />
        </MapDirectoryLocation>
      ) : null}
    </div>
  );
}

function AtlasPlaceOccupants({
  place,
  onClose,
  story,
  journey,
}: {
  place: MapAreaPlace;
  onClose(): void;
  story?: StoryView;
  journey?: { story: StoryView; passage: MapPassage };
}) {
  const navigate = useNavigate();
  const facilities = place.scene?.facilities ?? [];
  const npcs = (place.scene?.npcs ?? []).filter(
    (npc) =>
      !npc.storyOnly ||
      (story?.entry?.kind === 'npc' && story.entry.id === npc.id),
  );
  const passageActor = journey?.story.passage?.hint
    ? storyPassageActor(journey.passage)
    : undefined;
  const activeEntry = story?.playHref ? story.entry : undefined;
  const activeActorId = activeEntry && `${activeEntry.kind}:${activeEntry.id}`;
  const isActive = (kind: 'npc' | 'facility', id: string) =>
    activeEntry?.kind === kind && activeEntry.id === id;
  const actors = [
    ...npcs.map((npc) => ({
      id: `npc:${npc.id}`,
      name: npc.name,
      portrait: npc.portrait,
      sigil: '人',
      identity: isActive('npc', npc.id)
        ? (story?.actionLabel ?? npc.action)
        : npc.action,
      responsibility: '',
      status: isActive('npc', npc.id) ? { label: '主线' } : undefined,
    })),
    ...facilities.map((facility) => ({
      id: `facility:${facility.id}`,
      name: facility.name,
      sigil: 'icon:map-landmark',
      identity: isActive('facility', facility.id)
        ? (story?.actionLabel ?? facility.purpose)
        : facility.purpose,
      responsibility: '',
      appearance: 'facility' as const,
      status: isActive('facility', facility.id) ? { label: '主线' } : undefined,
    })),
    ...(passageActor ? [passageActor] : []),
  ];
  return (
    <MapLocationDrawer
      title={place.name}
      description={place.scene?.description ?? place.description}
      footer={
        journey && !passageActor ? (
          <StoryPassageDetail {...journey} />
        ) : undefined
      }
      onClose={onClose}
      actors={actors}
      onActivate={(id) => {
        if (!story?.playHref || activeActorId !== id) return false;
        void navigate(story.playHref);
        return true;
      }}
      renderConversation={(id) => {
        if (journey && id === passageActor?.id)
          return <StoryPassageDetail {...journey} />;
        const npc = npcs.find((item) => `npc:${item.id}` === id);
        const facility = facilities.find(
          (item) => `facility:${item.id}` === id,
        );
        if (!npc && !facility) return null;
        return (
          <section className="space-y-4">
            <h3 className="text-base font-semibold">
              {npc?.name ?? facility?.name}
            </h3>
            {npc ? (
              <blockquote className="border-ink/20 border-l-2 pl-4 text-sm leading-7">
                {npc.reply}
              </blockquote>
            ) : (
              <p className="text-ink-secondary text-sm leading-7">
                {facility?.details}
              </p>
            )}
          </section>
        );
      }}
    />
  );
}
